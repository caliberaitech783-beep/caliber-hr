import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {useRef} from 'react';
import SmartPrintEverywhere from './SmartPrintEverywhere';
import {
  applySettings, buildReport, comparable, defaultSettings, readTable, reportCsv, reportPdf, tableTitle, wrapText,
  type SpColumn, type SpRow,
} from './smartPrintModel';

const columns: SpColumn[] = [{key:'id',label:'Employee ID'},{key:'name',label:'Name'},{key:'site',label:'Site'},{key:'pay',label:'Monthly Gross'},{key:'joined',label:'Joined'}];
const rows: SpRow[] = [
  {id:'CMLL1',name:'Asha',site:'Majri OB',pay:'16,500',joined:'01-11-2026'},
  {id:'CMLL2',name:'Bharat',site:'Sasti OB',pay:'1409',joined:'2026-10-15'},
  {id:'CMLL3',name:'Chandan',site:'Majri OB',pay:'1,375',joined:''},
];

beforeEach(()=>{document.body.innerHTML='';localStorage.clear();sessionStorage.setItem('hrPulseSession',JSON.stringify({profile:{login:'anoop',name:'Anoop'}}));});
afterEach(()=>{cleanup();vi.restoreAllMocks();sessionStorage.clear();});

it('filters by search, values, numbers and dates, and sorts numbers as numbers',()=>{
  expect(comparable('₹ 16,500')).toBe(16500);
  expect(comparable('01-11-2026')).toBe(comparable('2026-11-01'));
  const base=defaultSettings(columns);
  expect(applySettings(rows,columns,{...base,search:'majri'}).map(row=>row.name)).toEqual(['Asha','Chandan']);
  expect(applySettings(rows,columns,{...base,filters:[{key:'site',op:'is',values:['Sasti OB']}]}).map(row=>row.name)).toEqual(['Bharat']);
  expect(applySettings(rows,columns,{...base,filters:[{key:'pay',op:'atLeast',text:'1400'}]}).map(row=>row.name)).toEqual(['Asha','Bharat']);
  expect(applySettings(rows,columns,{...base,filters:[{key:'joined',op:'atLeast',text:'20-10-2026'}]}).map(row=>row.name)).toEqual(['Asha']);
  expect(applySettings(rows,columns,{...base,filters:[{key:'joined',op:'empty'}]}).map(row=>row.name)).toEqual(['Chandan']);
  expect(applySettings(rows,columns,{...base,sort:{key:'pay',dir:'asc'}}).map(row=>row.pay)).toEqual(['1,375','1409','16,500']);
});

it('makes the report from the chosen columns in their order, with a Serial No, as PDF and CSV',async()=>{
  const settings={...defaultSettings(columns),columns:['name','id'],filters:[{key:'site',op:'is' as const,values:['Majri OB']}]};
  const report=buildReport({title:'Employee Master',columns,rows,settings,printedBy:'Anoop',printedAt:'01-12-2026, 10:00'});
  expect(report.columns.map(column=>column.label)).toEqual(['Serial No','Name','Employee ID']);
  expect(report.rows).toEqual([['1','Asha','CMLL1'],['2','Chandan','CMLL3']]);
  expect(report.filters).toBe('Site is one of Majri OB');
  const pdf=reportPdf(report);
  const text=new TextDecoder('latin1').decode(await pdf.blob.arrayBuffer());
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  expect(text).toContain('(Chandan) Tj');
  expect(text).toContain('Page 1 of 1');
  expect(pdf.pages).toBe(1);
  // Many lines go on to more pages, the headings on each.
  const long=reportPdf({...report,rows:Array.from({length:300},(_,index)=>[String(index+1),`Person ${index}`,`CMLL${index}`])});
  expect(long.pages).toBeGreaterThan(3);
  // Pulse's violet headings unless a page gives its own colour (Employee Master's purple, 16 Dec 2026).
  expect(text).toContain('0.416 0.176 0.722 rg');
  const purple=new TextDecoder('latin1').decode(await reportPdf(buildReport({title:'Employee Master',columns,rows,settings,accent:'#522E90'})).blob.arrayBuffer());
  expect(purple).toContain('0.322 0.180 0.565 rg');
  expect(purple).not.toContain('0.416 0.176 0.722 rg');
  const csv=await reportCsv({...report,rows:[['1','=HYPERLINK("x")','CMLL1']]}).text();
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  expect(wrapText('A very long name that will not fit',40,8).length).toBeGreaterThan(1);
});

it('reads a table as shown: grouped headings, inputs and selects, without the View / Edit column',()=>{
  document.body.innerHTML=`<section><h2>Roster</h2><table>
    <thead><tr><th rowspan="2">Name</th><th colspan="2">12 Nov</th><th rowspan="2">Details</th></tr><tr><th>In</th><th>Out</th></tr></thead>
    <tbody><tr><td>Asha <small>CMLL1</small></td><td><input value="08:00"></td><td><select><option>17:00</option></select></td><td><button>View</button><button>Edit</button></td></tr></tbody>
  </table></section>`;
  const table=document.querySelector('table')!;
  const read=readTable(table);
  expect(read.columns.map(column=>column.label)).toEqual(['Name','12 Nov · In','12 Nov · Out']);
  expect(read.rows).toEqual([{c0:'Asha CMLL1',c1:'08:00',c2:'17:00'}]);
  expect(read.hidden).toBe(1);
  expect(tableTitle(table)).toBe('Roster');
});

function Page({lines}: {lines: string[][]}) {
  const root=useRef<HTMLDivElement>(null);
  return <div ref={root}><SmartPrintEverywhere root={root} pageName="Shift Master"/>
    <section className="data-card"><h2>Shifts</h2><div className="table-scroll"><table>
      <thead><tr><th>Code</th><th>Site</th><th>Action</th></tr></thead>
      <tbody>{lines.map(line=><tr key={line[0]}><td>{line[0]}</td><td>{line[1]}</td><td><button>Edit</button></td></tr>)}</tbody>
    </table></div></section>
    <div role="dialog"><table><tbody><tr><td>a</td><td>b</td></tr></tbody></table></div>
  </div>;
}

it('puts Pulse\'s action buttons above every list and filters the lines on the screen',async()=>{
  const view=render(<Page lines={[['A','Majri OB'],['B','Sasti OB'],['C','Majri OB']]}/>);
  const toolbar=await screen.findByRole('toolbar',{name:'Shifts actions'});
  expect(screen.getAllByRole('toolbar')).toHaveLength(1); // not the table in the dialog
  expect(within(toolbar).getByRole('status')).toHaveTextContent(/^3 records$/);
  // Toolbar sits just above the table's scroll box.
  expect(document.querySelector('.smart-print-anchor')?.nextElementSibling).toHaveClass('table-scroll');

  fireEvent.click(within(toolbar).getByRole('button',{name:'Actions'}));
  const actions=screen.getByRole('menu',{name:'Shifts actions'});
  expect(within(actions).getAllByRole('menuitem').map(item=>item.textContent)).toEqual(['Columns','Filter','Data','Report','Reset table']);
  fireEvent.click(within(actions).getByRole('menuitem',{name:'Filter'}));
  const dialog=await screen.findByRole('dialog',{name:'Smart Print: Shifts'});
  // The Edit column is not offered; Code and Site are.
  expect(within(dialog).getAllByRole('checkbox',{name:/Code|Site|Action/}).map(box=>box.closest('label')?.textContent)).toEqual(['Code','Site']);
  fireEvent.click(within(dialog).getByRole('button',{name:'Add filter'}));
  fireEvent.change(within(dialog).getByRole('combobox',{name:'Column'}),{target:{value:'c1'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Choose values…'}));
  fireEvent.click(screen.getByRole('checkbox',{name:/Sasti OB/}));
  fireEvent.click(screen.getByRole('button',{name:'Done'}));
  expect(within(dialog).getByText('Site is one of Sasti OB')).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button',{name:'Close Smart Print'}));

  await waitFor(()=>expect(within(toolbar).getByRole('status')).toHaveTextContent('1 of 3 records'));
  const lines=[...document.querySelectorAll('section tbody tr')] as HTMLElement[];
  expect(lines.map(line=>line.style.display)).toEqual(['none','','none']);
  expect(within(toolbar).getByRole('button',{name:/Actions/})).toHaveTextContent('1');

  // A new line on the screen is filtered too; Reset table shows everything again.
  view.rerender(<Page lines={[['A','Majri OB'],['B','Sasti OB'],['C','Majri OB'],['D','Sasti OB']]}/>);
  await waitFor(()=>expect(within(toolbar).getByRole('status')).toHaveTextContent('2 of 4 records'));
  fireEvent.click(within(toolbar).getByRole('button',{name:/Actions/}));
  await act(async()=>{fireEvent.click(screen.getByRole('menuitem',{name:'Reset table'}));});
  await waitFor(()=>expect(within(toolbar).getByRole('status')).toHaveTextContent(/^4 records$/));
  expect([...document.querySelectorAll('section tbody tr')].every(line=>(line as HTMLElement).style.display==='')).toBe(true);

  // Print/Export as on Pulse.
  fireEvent.click(within(toolbar).getByRole('button',{name:'Print/Export'}));
  expect(within(screen.getByRole('menu',{name:'Shifts export options'})).getAllByRole('menuitem').map(item=>item.textContent)).toEqual(['Download as PDF','Download as Excel','Smart Print']);
  view.unmount();
  expect(document.querySelector('.smart-print-anchor')).toBeNull();
});
