import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {api} from './api';
import ExcelMoved,{daysOf} from './ExcelMoved';

/* Serial No. 2, Excel to MIS HR day-wise (owner, 22 Dec 2026). Stand-in answers; the counts are made up. */
vi.mock('./api',async()=>({...await vi.importActual<typeof import('./api')>('./api'),api:vi.fn()}));
const data={asOf:'24-12-2026 10:00',read:true,from:'2026-12-22',today:'2026-12-24',sites:['Majri OB','Sasti OB'],excel:300,
  cells:[{day:'2026-12-22',site:'Majri OB',group:'Drivers',category:'Volvo Driver',n:4},{day:'2026-12-22',site:'Sasti OB',group:'Helpers',category:'Helper',n:1},{day:'2026-12-24',site:'Majri OB',group:'Helpers',category:'Helper',n:5}],
  totals:[{site:'Majri OB',category:'Volvo Driver',n:40},{site:'Majri OB',category:'Helper',n:60},{site:'Sasti OB',category:'Helper',n:200}]};
beforeEach(()=>{vi.mocked(api).mockReset();vi.mocked(api).mockResolvedValue(data as never);});
const cells=(row:HTMLElement)=>[...row.querySelectorAll('td')].map(cell=>cell.textContent);

it('lists every day from the first, newest first',()=>{
  expect(daysOf('2026-12-22','2026-12-24')).toEqual(['2026-12-24','2026-12-23','2026-12-22']);
});

it('is closed until clicked; then day × site with the day total, Count or %, a site day × category, a figure the employees',async()=>{
  const open=vi.fn();
  render(<div className="dash"><ExcelMoved grant="g" open={open}/></div>);
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:/Excel to MIS HR, day-wise/}));
  const report=await screen.findByRole('region',{name:'Excel to MIS HR, day-wise'});
  await within(report).findByText('24-12-2026');
  const rows=[...report.querySelectorAll('tbody tr')] as HTMLElement[];
  expect(rows.map(cells)).toEqual([['24-12-2026','5','0','5'],['23-12-2026','0','0','0'],['22-12-2026','4','1','5']]);
  expect(cells(report.querySelector('tfoot tr') as HTMLElement)).toEqual(['Total','9','1','10']);
  expect(report.querySelector('td.em-day')).toBeTruthy();
  fireEvent.click(within(report).getByRole('button',{name:'22-12-2026 day total'}));
  expect(open).toHaveBeenCalledWith({k:'excelMoved',day:'2026-12-22'});
  // A 0 opens its list too, and the date opens the whole day (owner, 23 Dec 2026).
  fireEvent.click(within(report).getByRole('button',{name:'23-12-2026 Sasti OB'}));
  expect(open).toHaveBeenLastCalledWith({k:'excelMoved',day:'2026-12-23',place:'Sasti OB'});
  fireEvent.click(within(report).getByRole('button',{name:'24-12-2026: every employee moved that day'}));
  expect(open).toHaveBeenLastCalledWith({k:'excelMoved',day:'2026-12-24'});
  fireEvent.click(within(report).getByRole('button',{name:'%'}));
  expect(cells(rows[2])).toEqual(['22-12-2026','4.0%','0.5%','1.7%']);
  fireEvent.click(within(report).getByRole('button',{name:'Count'}));
  fireEvent.click(within(report).getByRole('button',{name:'Majri OB'}));
  expect([...report.querySelectorAll('thead th')].map(cell=>cell.textContent)).toEqual(['Date','Helper','Volvo Driver','Day total']);
  fireEvent.click(within(report).getByRole('button',{name:'22-12-2026 Volvo Driver'}));
  expect(open).toHaveBeenCalledWith({k:'excelMoved',place:'Majri OB',day:'2026-12-22',category:'Volvo Driver'});
  fireEvent.click(within(report).getByRole('button',{name:'All sites'}));
  expect(within(report).getByRole('button',{name:'Sasti OB'})).toBeTruthy();
});

it('says so when the Audit Trail was not read, never noughts',async()=>{
  vi.mocked(api).mockResolvedValue({...data,read:false,cells:[],totals:[]} as never);
  render(<div className="dash"><ExcelMoved grant="g" open={()=>{}}/></div>);
  fireEvent.click(screen.getByRole('button',{name:/Excel to MIS HR, day-wise/}));
  expect(await screen.findByText(/could not be read from the Audit Trail/)).toBeTruthy();
  expect(document.querySelector('tbody')).toBeNull();
});
