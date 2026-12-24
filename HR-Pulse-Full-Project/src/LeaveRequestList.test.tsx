import {it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {Records} from './Modules';
afterEach(()=>{vi.unstubAllGlobals();cleanup();});

const siteId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const line=(n:number,status:string,extra:object={})=>({id:`${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`,version:n,code:`LR-${n}`,name:'Leave',status,data:{employeeName:`Person ${n}`,fromDate:'2026-12-01',toDate:'2026-12-03',days:3},...extra});
const counts={draft:2,approved:4,rejected:0,cancelled:1,pending:[{step:'HOD',n:7}]};
const show=()=>render(<Records grant="test" kind="leaveRequests" module={{title:'Leave requests',menu:'Holiday & Leave',fields:[],canWrite:true}} filters={[{key:'siteId',label:'Site / Office',reference:'sites'},{key:'fromDate',label:'From',type:'date'},{key:'toDate',label:'To',type:'date'}]} notice={()=>{}}/>);

it('includes the saved OD purpose next to the destination for Smart Print and Excel',async()=>{
 const rows=[line(1,'APPROVED',{data:{visitLocation:'Main office',purpose:'Vehicle fitness inspection'}})];
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/lookups')?[]:{rows,total:1,page:1,pageSize:50}));
 render(<Records grant="test" kind="outDutyRequests" module={{title:'Out Duty Form',menu:'Leave / OD / Gatepass',fields:[],canWrite:true}} notice={()=>{}}/>);
 const place=await screen.findByText('Main office');
 expect(place.closest('td')?.nextElementSibling?.textContent).toBe('Vehicle fitness inspection');
 expect(screen.getByText('Place / duty').closest('th')?.nextElementSibling?.textContent).toContain('Purpose of out duty');
});

it('shows the stage counts, one line per request and the approval steps on opening a status',async()=>{
 const rows=[line(1,'PENDING',{progress:{state:'PENDING',stage:0,steps:[{label:'HOD'},{label:'Regional HR'}]}})];
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/lookups')?[]:{rows,total:1,page:1,pageSize:50,counts}));
 show();
 expect(await screen.findByText('At HOD')).toBeTruthy();
 expect(screen.getByText('With HOD')).toBeTruthy();
 expect(screen.queryByRole('list')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Pending'}));
 expect(screen.getByRole('list')).toBeTruthy();
});

it('submits the ticked drafts one by one and names the ones that were refused',async()=>{
 const rows=[line(1,'DRAFT'),line(2,'DRAFT'),line(3,'APPROVED')];const sent:string[]=[];
 vi.stubGlobal('fetch',async(url:string)=>{
  if(url.endsWith('/submit')){sent.push(url);return url.includes('22222222')?Response.json({error:'Days overlap another leave'},{status:409}):Response.json({status:'PENDING'});}
  return Response.json(url.endsWith('/lookups')?[]:{rows,total:3,page:1,pageSize:50});
 });
 show();
 fireEvent.click(await screen.findByLabelText('Select all on this page'));
 expect(screen.getByText('2 selected')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Submit selected (2)'}));
 expect(sent).toEqual([]);
 fireEvent.click(screen.getByRole('button',{name:'Confirm'}));
 expect((await screen.findByRole('alert')).textContent).toContain('Person 2: Days overlap another leave');
 expect(sent).toHaveLength(2);
});

it('deletes only the ticked drafts, after DELETE is typed',async()=>{
 const rows=[line(1,'DRAFT'),line(2,'DRAFT')];const bodies:unknown[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/confirm')){bodies.push(JSON.parse(String(init?.body)));return Response.json({deleted:1});}
  return Response.json(url.endsWith('/lookups')?[]:{rows,total:2,page:1,pageSize:50});
 });
 show();
 fireEvent.click(await screen.findByLabelText('Select Person 2'));
 fireEvent.click(screen.getByRole('button',{name:'Delete selected (1)'}));
 expect(screen.getByText('Only the ticked drafts are deleted.',{exact:false})).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Type DELETE to confirm'),{target:{value:'DELETE'}});
 fireEvent.click(screen.getByRole('button',{name:'Delete permanently'}));
 await waitFor(()=>expect(bodies).toEqual([{records:[{id:rows[1].id,version:2}]}]));
});

it('This month fills both dates and clears them on a second press',async()=>{
 const urls:string[]=[];
 vi.stubGlobal('fetch',async(url:string)=>{urls.push(url);return Response.json(url.endsWith('/lookups')?[]:{rows:[],total:0,page:1,pageSize:50});});
 show();
 const button=await screen.findByRole('button',{name:'This month'});
 fireEvent.click(button);
 await waitFor(()=>expect(urls.some(url=>/fromDate=\d{4}-\d{2}-01&toDate=\d{4}-\d{2}-\d{2}/.test(url))).toBe(true));
 expect((screen.getByLabelText('From') as HTMLInputElement).value).toMatch(/-01$/);
 fireEvent.click(button);
 expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('');
});
