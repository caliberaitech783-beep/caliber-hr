import '@testing-library/jest-dom/vitest';
import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import LeaveMaster from './LeaveMaster';
import {api,type Module} from './api';
vi.mock('./api',async original=>({...await original<typeof import('./api')>(),api:vi.fn()}));
afterEach(()=>vi.resetAllMocks());

// Leave Allocation takes anyone in the Employee Master (owner, 6 Dec 2026: Pulse-II pays leave only from the PL balance
// kept here, and no balance is Absent). The server sends the Employee field with the complete Employee Master
// ("requestEmployees"); the form searches it by Employee ID or name, as the Leave form does.
const fields=[{key:'code',label:'Allocation ID',type:'text'},
 {key:'employeeId',label:'Employee ID',type:'reference',reference:'requestEmployees',required:true},{key:'name',label:'Employee',type:'text'},
 {key:'leaveTypeId',label:'Leave type',type:'reference',reference:'leaveTypes',required:true},
 {key:'periodId',label:'Period',type:'reference',reference:'leavePeriods',required:true},
 {key:'allocated',label:'Allocated days',type:'number',required:true}];
const module:Module={title:'Leave Allocation',menu:'Master Configuration',canWrite:true,fields};
const people=Array.from({length:400},(_,i)=>({id:'line-'+i,kind:'requestEmployees',code:'CMLL'+(18000+i),name:'Staff '+i,site_id:i%2?'site-a':'site-b'}));
const refs=[...people,{id:'site-a',kind:'sites',code:'SITE-A',name:'Site A'},{id:'site-b',kind:'sites',code:'SITE-B',name:'Site B'},{id:'type',kind:'leaveTypes',code:'PL',name:'Paid Leave'},{id:'period',kind:'leavePeriods',code:'LP-2026',name:'LEAVE YEAR 2026'}];

it('Leave Allocation searches the whole Employee Master and saves the balance against the person picked',async()=>{
 const posted:Record<string,unknown>[]=[];
 vi.mocked(api).mockImplementation(async(_grant,path,method,body)=>{
  if(path==='lookups')return refs as never;
  if(path==='records/leaveAllocations'&&method==='POST'){posted.push(body as Record<string,unknown>);return {id:'new',version:1} as never;}
  return {rows:[],total:0,page:1,pageSize:50} as never;
 });
 render(<LeaveMaster grant="test" config={{leaveAllocations:module}} actor="hr" canApprove={false} notice={()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'Leave Allocation'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Allocate'})).toBeDisabled());
 fireEvent.change(screen.getByRole('combobox',{name:'Site / Office'}),{target:{value:'site-a'}});
 expect(screen.getByRole('button',{name:'Allocate'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Allocate'}));
 const form=within(screen.getByRole('dialog')),employee=form.getByRole('combobox',{name:'Employee ID'}),employeeName=form.getByRole('textbox',{name:'Employee'});
 expect(employeeName).toHaveAttribute('readonly');
 fireEvent.focus(employee);
 expect(screen.getAllByRole('option',{name:/^CMLL/})).toHaveLength(30);
 expect(screen.getByText('Showing 30 of 200 matches. Type to narrow your search.')).toBeInTheDocument();
 fireEvent.change(employee,{target:{value:'18327'}});
 fireEvent.click(screen.getByRole('option',{name:'CMLL18327 · Staff 327'}));
 expect(employee).toHaveValue('CMLL18327'); // the ID alone; the name is in the Employee box beside it (owner, 24 Dec 2026)
 expect(employeeName).toHaveValue('Staff 327');
 fireEvent.change(form.getByRole('combobox',{name:/Leave type/}),{target:{value:'type'}});
 fireEvent.change(form.getByRole('combobox',{name:/Period/}),{target:{value:'period'}});
 fireEvent.change(form.getByRole('spinbutton',{name:/Allocated days/}),{target:{value:'15'}});
 fireEvent.click(form.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(posted).toHaveLength(1));
 expect(posted[0]).toMatchObject({employeeId:'line-327',leaveTypeId:'type',periodId:'period',name:'Staff 327'});
 expect(Number(posted[0].allocated)).toBe(15);
 expect(posted[0]).not.toHaveProperty('siteId');
 expect(posted[0]).not.toHaveProperty('companyId');
});
