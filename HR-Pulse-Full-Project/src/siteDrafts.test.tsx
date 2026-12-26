import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import EmployeeLocation from './EmployeeLocation';
import {pack,unpack} from './siteDrafts';
import {browserEntries} from './trial-workflow-preview/siteDraft';
import * as drafts from './joiningDrafts';

afterEach(()=>{cleanup();vi.restoreAllMocks();sessionStorage.clear();localStorage.clear();});

it('round trips a file inside a checklist without changing its bytes',async()=>{
 const saved=await pack({photos:[new File(['abc'],'scan.png',{type:'image/png'})]});
 const opened=unpack(JSON.parse(JSON.stringify(saved))) as {photos:File[]};
 expect(opened.photos[0].name).toBe('scan.png');
 expect(await pack(opened.photos[0])).toMatchObject({__draftFile:'YWJj',type:'image/png'});
});

it('offers older browser trials for review only at their own site',()=>{
 const legacy={formNo:'TF/001',site:'Jayant OC',name:'Sample',values:{'Mobile no.':'1234567890'},checks:{}};
 localStorage.setItem('hrPulse.trialForm.drafts',JSON.stringify([legacy]));
 expect(browserEntries('Sasti OB')).toEqual([]);
 expect(browserEntries('Jayant OB East')[0]).toMatchObject({legacy,values:{f_mobile:'1234567890'}});
});

it('a colleague opens a joining draft and saves against its existing version',async()=>{
 const grant='a'.repeat(43);
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant}));
 vi.spyOn(drafts,'listJoiningDrafts').mockResolvedValue([]);
 vi.spyOn(drafts,'removeJoiningDraft').mockResolvedValue(undefined);
 const row={id:crypto.randomUUID(),version:4,name:'Example',location:'Jayant OB East',createdBy:'A',updatedBy:'A',updatedAt:new Date().toISOString()};
 const payload={id:row.id,owner:'A',group:'OB / COAL',step:1,category:'',defaults:{site:row.location,region:'NCL',joiningCategory:'NCL',company:'Caliber Mining And Logistics Ltd',department:'',subdepartment:'',designation:''},fields:{'Full Name':[{value:'Example'}]}};
 const request=vi.spyOn(globalThis,'fetch').mockImplementation(async(url,init)=>{
  if(String(url).includes('site-drafts/joining')){
   if(init?.method==='POST')return Response.json({...row,version:5});
   return Response.json(String(url).includes('?id=')?{...row,payload}:{drafts:[row],submitted:[],edit:true});
  }
  if(String(url).includes('trial-scope'))return Response.json({admin:true,sites:[]});
  return Response.json({rows:[],managers:[]});
 });
 render(<EmployeeLocation grant={grant} draftOwner="B" employeeGroup="OB / COAL"/>);
 fireEvent.click(screen.getByRole('button',{name:'Draft'}));
 expect(await screen.findByText(/Created by A/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Continue'}));
 const name=await screen.findByLabelText(/^Full Name \*/);
 expect(name).toHaveValue('Example');
 fireEvent.change(name,{target:{value:'Edited'}});
 fireEvent.click(screen.getByRole('button',{name:'Save draft now'}));
 await waitFor(()=>expect(screen.getByText(/Shared with site HR/)).toBeVisible(),{timeout:5000});
 const post=request.mock.calls.find(([url,init])=>String(url).endsWith('site-drafts/joining')&&init?.method==='POST');
 expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({id:row.id,version:4,payload:{fields:{'Full Name':[{value:'Edited'}]}}});
},20000);
