import {useRef} from 'react';
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import SmartPrintEverywhere from './SmartPrintEverywhere';
import {readForm, wantsFormPrint} from './FormPrint';
import {matrixRows} from '../UserAccess';
import {CATALOG, FIXED, KEYS, STARTING_ROLES, effective} from '../../server/user-access-catalog.mjs';

/* Print/Export on forms and edit tables (owner, 21 Dec 2026). */
afterEach(()=>{vi.restoreAllMocks();localStorage.clear();});
const dom=(html: string)=>{const box=document.createElement('div');box.innerHTML=html;document.body.append(box);return box.firstElementChild!;};

it('reads what a form holds: sections, chosen words, dates, ticks together, never an OTP or a password',()=>{
  const form=dom(`<form><h3>Person</h3><label>Name *<input value="Asha Rao"></label><label>Joined<input type="date" value="2026-12-21"></label>
    <label>Site<select><option value="">Choose…</option><option value="1" selected>Majri OB</option></select></label><label>Shift<select><option value="">Choose…</option></select></label>
    <h3>Papers</h3><fieldset><legend>Documents seen</legend><label><input type="checkbox" checked>Aadhaar</label><label><input type="checkbox" checked>PAN</label><label><input type="checkbox">Bank</label></fieldset>
    <label><input type="checkbox">Local</label><label>OTP<input value="123456"></label><label>PIN<input type="password" value="9"></label><label>Hidden<input type="hidden" value="x"></label></form>`);
  const {columns,rows}=readForm(form);
  expect(columns.map(column=>column.label)).toEqual(['Section','Detail','Entry']);
  expect(rows.map(row=>[row.section,row.field,row.value])).toEqual([['Person','Name','Asha Rao'],['Person','Joined','21-12-2026'],['Person','Site','Majri OB'],['Person','Shift',''],
    ['','Documents seen','Aadhaar, PAN'],['Papers','Local','No']]);
  form.parentElement!.remove();
});
it('leaves out filters, searches, sign-in and forms with their own print',()=>{
  const two='<label>A<input></label><label>B<input></label>';
  for(const [html,wanted] of [[`<form>${two}</form>`,true],[`<form class="attendance-filters">${two}</form>`,false],[`<form class="attendance-filters machine-form">${two}</form>`,true],[`<form role="search">${two}</form>`,false],
    [`<form data-smart-print="manual">${two}</form>`,false],['<form><label>Reason<input></label></form>',false],[`<form>${two}<input type="password"></form>`,false]] as const){
    const form=dom(html);expect(wantsFormPrint(form),html).toBe(wanted);form.parentElement!.remove();
  }
});
function Page({onSave}: {onSave: ()=>void}){
  const root=useRef<HTMLDivElement>(null);
  return <><SmartPrintEverywhere root={root} pageName="Mess Master"/><div ref={root}>
    <div role="dialog" aria-label="Edit"><h2>Edit plan</h2><form onSubmit={event=>{event.preventDefault();onSave();}}><label>Plan<input defaultValue="Veg"/></label><label>Rate<input defaultValue="100"/></label></form>
      <h3>Edit rates</h3><table aria-label="Edit rates" data-smart-print="print"><thead><tr><th>Site</th><th>Rate</th></tr></thead><tbody><tr><td>Majri OB</td><td><input defaultValue="150"/></td></tr><tr><td>Sasti OB</td><td><input defaultValue="120"/></td></tr></tbody></table></div>
  </div></>;
}
it('puts Print/Export on a form in a pop-up and on an edit table, prints what is typed, and never saves or hides',async()=>{
  const save=vi.fn();render(<Page onSave={save}/>);
  const bar=await screen.findByRole('toolbar',{name:'Edit plan actions'});
  fireEvent.change(screen.getByLabelText('Plan'),{target:{value:'Special'}});
  fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
  await act(async()=>{fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));});
  const window_=await screen.findByRole('dialog',{name:'Smart Print: Edit plan'});
  await waitFor(()=>expect(window_.textContent).toContain('Special'));
  fireEvent.click(within(window_).getByRole('button',{name:'Close'}));
  expect(save).not.toHaveBeenCalled();
  const table=screen.getByRole<HTMLTableElement>('table',{name:'Edit rates'}),bars=screen.getAllByRole('toolbar');
  expect(bars).toHaveLength(2);
  expect(screen.queryByRole('searchbox')).toBeNull();
  fireEvent.click(within(bars.find(item=>item!==bar)!).getByRole('button',{name:/Actions/}));
  await act(async()=>{fireEvent.click(screen.getByRole('menuitem',{name:'Filter'}));});
  const filter=await screen.findByRole('dialog',{name:/Smart Print/});
  fireEvent.change(within(filter).getAllByRole('searchbox')[0]??within(filter).getByPlaceholderText(/search/i),{target:{value:'majri'}});
  await waitFor(()=>expect(filter.textContent).toContain('1 of 2 lines'));
  // The paper has one line; the screen keeps both, because both will be saved.
  expect([...table.tBodies[0].rows].every(row=>row.style.display!=='none')).toBe(true);
});
it('prints every menu and sub menu of the access rights, with what differs from the role',()=>{
  const base=effective(STARTING_ROLES[0].access,{}),key=KEYS.find(item=>!FIXED[item]&&base[item])!;
  const work={...base,[key]:{lv:base[key].lv===2?1:2,del:false,exp:true,imp:false}};
  const rows=matrixRows(work as typeof base,base);
  expect(rows).toHaveLength(CATALOG.reduce((sum,menu)=>sum+(menu.subs.length||1),0));
  expect(rows.filter(row=>row.changed==='Yes')).toHaveLength(1);
});
it('opens the menu upwards when there is no room below it',async()=>{
  render(<Page onSave={()=>{}}/>);
  const button=within(await screen.findByRole('toolbar',{name:'Edit plan actions'})).getByRole('button',{name:/Print\/Export/});
  vi.spyOn(button,'getBoundingClientRect').mockReturnValue({top:window.innerHeight-50,bottom:window.innerHeight-14,left:300,right:420,width:120,height:36,x:300,y:0,toJSON:()=>({})});
  vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(140);
  fireEvent.click(button);
  expect(screen.getByRole('menu').style.top).toBe(`${window.innerHeight-50-6-140}px`);
});
