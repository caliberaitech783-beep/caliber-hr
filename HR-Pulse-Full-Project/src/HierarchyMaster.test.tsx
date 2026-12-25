import {it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import HierarchyMaster from './HierarchyMaster';
afterEach(()=>vi.unstubAllGlobals());
it('shows the username of a filled step in place of "To be confirmed", and keeps a suggested name',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({canWrite:true,rows:[{code:'WCL-DHOPTALA',name:'Dhoptala OB',group:'WCL',enabled:true,version:1,steps:[
  {stage:1,label:'HR Manager',suggested:'To be confirmed',approvers:['adapalakshmanarao']},
  {stage:1,label:'Project Manager',suggested:'To be confirmed',approvers:[]},
  {stage:2,label:'HR Manager — either one',suggested:'Virat Singh (employee 18114) — WCL sites',approvers:['viratsingh']}]}]})));
 render(<HierarchyMaster grant={'a'.repeat(43)}/>);
 const table=await screen.findByRole('table',{name:'Approval steps'});
 const captions=[...table.querySelectorAll('td small:not(.hierarchy-fixed)')].map(node=>node.textContent);
 expect(captions).toEqual(['adapalakshmanarao','To be confirmed','Virat Singh (employee 18114) — WCL sites']);
});
it('shows the assigned trainer name and never keeps a name for a different username',async()=>{
 const fetcher=vi.fn(async(url:string)=>Response.json(url.endsWith('/trial-trainer')
  ?{actor:'parsuramyadav',name:'Parsuram Yadav'}
  :{canWrite:true,rows:[{code:'NCL-JAYANT',name:'Jayant OB East',group:'NCL',enabled:true,version:1,steps:[{stage:1,label:'Driver Trainer',suggested:'To be confirmed',approvers:['parsuramyadav']}]}]}));
 vi.stubGlobal('fetch',fetcher);render(<HierarchyMaster grant={'a'.repeat(43)}/>);
 await screen.findByText('Parsuram Yadav');
 expect(screen.queryByText('To be confirmed')).toBeNull();
 const input=screen.getByLabelText('Driver Trainer usernames 1');
 fireEvent.change(input,{target:{value:'anothertrainer'}});
 expect(screen.queryByText('Parsuram Yadav')).toBeNull();
 expect(screen.getByText('anothertrainer')).toBeTruthy();
 fireEvent.change(input,{target:{value:''}});
 expect(screen.getByText('No Driver Trainer assigned')).toBeTruthy();
});
it('blocks incomplete enabling and displays persisted status instead of unsaved checkbox state',async()=>{
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({canWrite:true,rows:[{code:'NCL-DUDE',name:'East',group:'NCL',enabled:false,version:0,steps:[{stage:1,label:'HR Manager',suggested:'Manager',approvers:[]}]}]})));
 vi.stubGlobal('fetch',fetcher);render(<HierarchyMaster grant={'a'.repeat(43)}/>);
 await screen.findByText('Saved hierarchy is not enabled');
 fireEvent.click(screen.getByRole('checkbox'));
 expect(screen.getByText('Saved hierarchy is not enabled')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Save hierarchy'}));
 expect(screen.getByRole('alert').textContent).toContain('highlighted');
 expect(screen.getByLabelText('HR Manager usernames 1').getAttribute('aria-invalid')).toBe('true');
 expect(fetcher).toHaveBeenCalledTimes(1);
});

it('searches by name and saves multiple manager usernames together',async()=>{
 const data={canWrite:true,people:[{actor:'second',name:'Second Manager'}],rows:[{code:'CMLL-HO',name:'Office',group:'HO',enabled:true,version:1,steps:[{stage:1,label:'HR Manager',suggested:'First',approvers:['first']}]}]};
 let saved:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_:string,options:RequestInit)=>{
  if(options.method==='POST')saved=JSON.parse(String(options.body)).steps[0].approvers;
  return Response.json(data);
 }));
 render(<HierarchyMaster grant={'a'.repeat(43)}/>);
 fireEvent.click(await screen.findByText('Choose managers (1)'));
 fireEvent.change(screen.getByLabelText('Find a manager'),{target:{value:'Manager'}});
 fireEvent.click(screen.getByLabelText('Second Manager · second'));
 expect((screen.getByLabelText('HR Manager usernames 1') as HTMLInputElement).value).toBe('first, second');
 fireEvent.click(screen.getByText('Save hierarchy'));
 await screen.findByText('Hierarchy enabled for new joining submissions.');
 expect(saved).toEqual(['first','second']);
});
