import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ManualBiometric from './ManualBiometric';
import {DEFAULT_POLICY} from '../server/attendance-policy.mjs';

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
// 2,001 punches: the import goes in two batches (2,000 + 1).
const lines=['garbage',...Array.from({length:2001},(_,i)=>`  ${1000+(i%50)}\t2026-11-${String(2+Math.floor(i/1000)).padStart(2,'0')} ${String(Math.floor((i%1000)/60)%24).padStart(2,'0')}:${String(i%60).padStart(2,'0')}:07\t1\t${i%2}\t0\t0`)];
const datFile=()=>new File([lines.join('\r\n')],'3_attlog.dat',{type:'application/octet-stream'});
const row=(day:string)=>({id:'emp-1',code:'CMLL1000',name:'Sunita Devi',siteId:'s1',site:'Majri OC',siteType:'Site',department:'HR',shift:'',designation:'HR Executive',exempt:false,shiftStart:'',shiftEnd:'',linked:true,machinesUsed:['Machine 3 · 1000'],
 days:[{date:day,status:'P',note:'',in:'07:58',out:'20:04',workedMinutes:726,late:false,early:false,missPunch:false,gatePassMinutes:0,gatePassDeduction:0,exempt:false,punches:['07:58:07 Machine 3','20:04:07 Machine 3']}],
 summary:{full:1,half:0,absent:0,missPunch:0,late:0,early:0,lateEarly:0,halfDutyCuts:0,duties:1,gatePassDeduction:0,H:0,L:0,OD:0,WO:0,IN:0}});

function server(){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  const q=new URL(url,'https://x').searchParams;
  if(url.includes('/lookups'))return Response.json([{id:'s1',kind:'sites',code:'MJ',name:'Majri OC'}]);
  if(url.includes('attendance/dat/machines'))return Response.json({site:'Majri OC',machines:[{key:'s1:1',machineNo:1,name:'Workshop',punches:12,firstPunch:'',lastPunch:'2026-11-01 18:00'}]});
  if(url.includes('attendance/dat/check'))return Response.json({site:'Majri OC',matchBy:'Employee ID',machine:{key:'s1:3',machineNo:3,name:'',exists:false},alreadyHeld:40,
   people:(body!.ids as string[]).map(id=>id==='1001'?{biometricId:id,employeeCode:'',name:'',designation:'',department:'',matches:0}:{biometricId:id,employeeCode:'CMLL'+id,name:'P '+id,designation:'',department:'',matches:1})});
  if(url.includes('attendance/dat/import?')||url.endsWith('attendance/dat/import')){const rows=(body!.rows as unknown[]).length;return Response.json({importId:'7',received:rows,added:rows-20});}
  if(url.includes('attendance/dat/register'))return Response.json({from:q.get('from'),to:q.get('to'),policy:DEFAULT_POLICY,site:'Majri OC',machines:[{serial:'s1:3',name:'Main gate',location:'Machine 3',online:false,lastContact:null,lastPunch:'',punches:2}],rows:[row(q.get('from')!)]});
  if(url.includes('attendance/dat/imports'))return Response.json({site:'Majri OC',imports:[{id:'7',fileName:'3_attlog.dat',machineNo:3,machineName:'Main gate',fileLines:2002,skipped:1,received:2001,added:1961,from:'2026-11-02',to:'2026-11-04',importedBy:'stupal',importedAt:'2026-11-28T18:00:00Z',finished:true}]});
  return Response.json({});
 }));
 return calls;
}

it('checks a .DAT file before saving anything, imports it in batches and shows the attendance',async()=>{
 const calls=server();
 render(<ManualBiometric grant={grant}/>);
 expect(screen.getByText('Select a site first.')).toBeTruthy();
 fireEvent.change(await screen.findByRole('combobox'),{target:{value:'Majri OC'}});
 expect(await screen.findByText(/Machines of Majri OC/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('.DAT file'),{target:{files:[datFile()]}});
 const read=await screen.findByRole('generic',{name:'File read'}).catch(()=>screen.getByLabelText('File read'));
 expect(within(read).getByText('2,001')).toBeTruthy();
 expect(within(read).getByText(/02-11-2026 → 04-11-2026/)).toBeTruthy();
 expect(within(read).getByText(/1 · show/)).toBeTruthy();
 expect((screen.getByLabelText('Machine no. (Device ID)') as HTMLInputElement).value).toBe('3');
 expect(calls.some(c=>c.url.includes('dat/import'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:/Check file/}));
 const check=await screen.findByLabelText('Check result');
 expect(within(check).getByText(/new for Majri OC/)).toBeTruthy();
 expect(within(check).getByText(/^40 punches/)).toBeTruthy();
 expect(within(check).getByText('49 of 50')).toBeTruthy();
 expect(calls.find(c=>c.url.includes('dat/check'))!.body).toMatchObject({site:'Majri OC',machineNo:3,from:'2026-11-02',to:'2026-11-04'});
 expect(calls.some(c=>c.url.includes('dat/import'))).toBe(false);
 fireEvent.click(within(check).getByRole('button',{name:'Import 2,001 punches'}));
 const done=await screen.findByText(/Imported 3_attlog.dat/);
 const imports=calls.filter(c=>c.url.includes('dat/import'));
 expect(imports.map(c=>[(c.body!.rows as unknown[]).length,c.body!.importId,c.body!.final])).toEqual([[2000,null,false],[1,'7',true]]);
 expect(imports[0].body).toMatchObject({fileName:'3_attlog.dat',fileLines:2002,skipped:1,machineNo:3});
 expect(done.closest('div')!.textContent).toMatch(/1,961 new punches saved; 40 were already in HR Pulse/);
 fireEvent.click(screen.getByRole('button',{name:/View attendance 02-11-2026 → 04-11-2026/}));
 await waitFor(()=>expect(calls.filter(c=>c.url.includes('dat/register')).length).toBe(3));
 const table=await screen.findByRole('table',{name:'Attendance roster'});
 await waitFor(()=>expect(within(table).getByText('Sunita Devi')).toBeTruthy());
 expect(screen.getByText(/Manual Biometric: attendance from the .DAT files imported for Majri OC/)).toBeTruthy();
 fireEvent.click(screen.getByRole('tab',{name:'Imported files'}));
 const files=await screen.findByRole('table',{name:'Imported .DAT files'});
 expect(within(files).getByText('3_attlog.dat')).toBeTruthy();
 expect(within(files).getByText('1,961')).toBeTruthy();
});

it('warns when the file name names another machine than the one chosen',async()=>{
 server();
 render(<ManualBiometric grant={grant}/>);
 fireEvent.change(await screen.findByRole('combobox'),{target:{value:'Majri OC'}});
 fireEvent.change(screen.getByLabelText('Machine no. (Device ID)'),{target:{value:'1'}});
 fireEvent.change(screen.getByLabelText('.DAT file'),{target:{files:[datFile()]}});
 expect(await screen.findByText(/file name says machine no. 3, but machine no. 1 is chosen/)).toBeTruthy();
});
