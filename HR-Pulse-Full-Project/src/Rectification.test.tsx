import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {utils,write} from 'xlsx';
import Rectification,{finalReportExport} from './Rectification';
import {parseManualRows} from './manualAttendanceSheet';
import {readTable} from './smartPrint/smartPrintModel';

const downloadExcel=vi.hoisted(()=>vi.fn(async()=>{}));
vi.mock('./excelFiles',()=>({excelAccept:'.xlsx,.xls',downloadExcel}));

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const month=new Date(Date.now()+330*60_000).toISOString().slice(0,8),D=month+'01',shown=D.split('-').reverse().join('-');
const day=(extra:object)=>({date:D,bio:'P',tone:'',minutes:480,calc:[],punches:[],manual:'P',kind:'ok',remark:'',editable:false,locked:false,correctedBy:'',final:'P',...extra});
const person=(key:string,name:string,designation:string,extra:object)=>({key,biometricId:key,code:'E'+key,name,designation,department:'',inExcel:true,days:[day(extra)]});
const people=[person('1001','Employee A','Operator clerk',{}),person('1002','Employee B','Supervisor',{bio:'MP',kind:'editable',remark:'Missing punch',editable:true,final:'MP',onePunch:'In',punches:['09:00 AM In']}),
 person('1003','Employee C','Store keeper',{bio:'A',kind:'none',remark:'Marked red, no edit',final:'A'})];

const DIRECTORS=[{name:'Mohit Chadda',username:'mohitchadda'},{name:'Manish Chadda',username:'manishchadda'},{name:'Rahul Chadda',username:'rahulchadda'}];
function server({officeHr=true,list=people,startLocked=false,conflicts=[]}:{officeHr?:boolean;list?:typeof people;startLocked?:boolean;conflicts?:Record<string,unknown>[]}={}){
 const calls:{url:string;method?:string;body?:Record<string,unknown>}[]=[];let uploaded=startLocked,locked=startLocked,corrected=false,pending:Record<string,unknown>|null=null,unlockPending:Record<string,unknown>|null=null;
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
  const locks=locked?[{day:D,by:'hr',at:'2026-11-29T05:00:00Z'}]:[];
  if(url.includes('/lookups'))return Response.json([{id:'s1',kind:'sites',code:'MJ',name:'Majri OB'}]);
  if(url.endsWith('rectification/manual/delete')&&method==='POST'){uploaded=false;return Response.json({deleted:3,employees:2,days:1,files:['manual.xlsx']});}
  if(url.endsWith('rectification/manual')){uploaded=true;return Response.json({employees:3,days:3,duplicates:[]});}
  if(url.endsWith('rectification/otp')){pending={id:'00000000-0000-0000-0000-000000000001',from:D,to:D,count:(body!.changes as unknown[]).length,employees:1,directors:['Mohit Chadda'],requestedBy:'Damini',expires:'2026-11-29T10:45:00Z'};
   return Response.json({id:pending.id,expires:pending.expires,count:pending.count,employees:1,sentTo:['Mohit Chadda']});}
  if(url.endsWith('otp/verify')){if(body!.otp!=='123456')return Response.json({error:'Wrong OTP (4 attempts left).'},{status:400});corrected=true;pending=null;return Response.json({applied:1,locked:0});}
  if(url.endsWith('unlock/otp')){unlockPending={id:'00000000-0000-0000-0000-000000000002',from:D,to:D,days:[D],reason:body!.reason,directors:['Manish Chadda'],requestedBy:'Damini',expires:'2026-11-29T10:45:00Z'};
   return Response.json({id:unlockPending.id,expires:unlockPending.expires,days:[D],sentTo:['Manish Chadda']});}
  if(url.endsWith('unlock/verify')){if(body!.otp!=='654321')return Response.json({error:'Wrong OTP (4 attempts left).'},{status:400});locked=false;unlockPending=null;return Response.json({unlocked:[D]});}
  if(url.endsWith('rectification/lock')){locked=true;return Response.json({locked:[D],employees:3});}
  if(url.includes('dat/rectification?'))return Response.json({site:'Majri OB',from:D,to:D,dates:[D],locks,manualMissing:[],manual:uploaded?{fileName:'manual.xlsx',uploadedBy:'hr',uploadedAt:'2026-11-29T04:00:00Z'}:null,
   approval:{canRequest:officeHr,officeHr:['damini'],directors:DIRECTORS,pending,unlockPending},validation:{safeToLock:!conflicts.length,conflicts},
   people:uploaded?list.map(p=>({...p,days:p.days.map(d=>({...d,locked,...(corrected&&p.key==='1002'?{kind:'corrected',remark:'Out not pressed',final:'P*'}:{})}))})):[]});
  if(url.includes('dat/final?'))return Response.json({site:'Majri OB',from:D,to:D,dates:[D],manualMissing:[],locks,people:[
   {key:'1002',code:'E1002',name:'Employee B',designation:'Supervisor',department:'',days:[{date:D,code:'P*',bio:'MP',manual:'P',minutes:0,remark:'Out not pressed'}],totals:{present:1,leave:0,od:0,ph:0,wo:0,absent:0,check:0}},
   {key:'1003',code:'E1003',name:'Employee C',designation:'Store keeper',department:'',days:[{date:D,code:'MP',bio:'MP',manual:'A',minutes:0,remark:''}],totals:{present:0,leave:0,od:0,ph:0,wo:0,absent:1,check:0}}]});
  return Response.json({});
 }));
 return calls;
}
const excel=()=>{const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([['MAJRI SITE'],['SL. No','FORM A NO','EMPLOYEE ID',"EMPLOYEE'S NAME",'DESIGNATION',shown,'Present Day'],[1,1,'E1002','Employee B','Supervisor','P',1],[2,2,'E1003','Employee C','Store keeper','P',1]]),'MUSTER');
 return new File([write(book,{type:'array',bookType:'xlsx'})],'manual.xlsx');};
const rectExcel=()=>{const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([
 ['Employee ID','Name','Designation','Date','Bio Att','Rectified','Rectification Reason','Manual Att','Remark'],
 ['E1002','Employee B','Supervisor',shown,'MP','P','Out punch missed','P','Missing punch'],
 ['E9999','Unknown','Clerk',shown,'MP','P','Wrong employee','P','Missing punch']]),'Data');
 return new File([write(book,{type:'array',bookType:'xlsx'})],'rectifications.xlsx');};

it('lists every line that stops the lock, with the machine and why, and downloads it',async()=>{
 const conflicts=Array.from({length:7},(_,i)=>({employeeId:'CMLL113'+i,name:'Employee '+i,date:D,biometricIds:['113'+i],machines:['Majri gate'],wrongSite:i>0,
  reason:i?"Punched on a machine of Sasti OC: check the machine's site in Biometric machines, or the employee's site":"Punched on this site's machine but calculated A: check Manual Biometric › Unknown IDs for machine ID 1130"}));
 server({conflicts});downloadExcel.mockClear();
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 const table=await screen.findByRole('table',{name:'Lines that stop the lock'});
 expect(within(table).getAllByRole('row')).toHaveLength(8);
 expect(within(table).getByText('CMLL1136')).toBeTruthy();
 expect(within(table).getByText(/Unknown IDs for machine ID 1130/)).toBeTruthy();
 expect(within(table).getAllByText(/machine of Sasti OC/)).toHaveLength(6);
 expect((screen.getByRole('button',{name:'Lock attendance'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getAllByRole('button',{name:'Download Excel'}).at(-1)!);
 await waitFor(()=>expect(downloadExcel).toHaveBeenCalled());
 const [name,columns,rows]=downloadExcel.mock.calls.at(-1) as unknown as [string,string[],Record<string,unknown>[]];
 expect(name).toMatch(/^lock-stopped-majri-ob-/);
 expect(columns).toEqual(['Sr No','Employee ID','Name','Date','Machine user ID','Machine','Reason']);
 expect(rows).toHaveLength(7);
 expect(rows[0]).toEqual(expect.objectContaining({'Sr No':1,'Employee ID':'CMLL1130','Machine user ID':'1130',Machine:'Majri gate'}));
});

it('deletes a wrong manual attendance upload while keeping biometric attendance',async()=>{
 const calls=server();vi.stubGlobal('prompt',vi.fn(()=> 'DELETE MANUAL'));
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 fireEvent.click(await screen.findByRole('button',{name:'Delete uploaded file'}));
 expect(window.prompt).toHaveBeenCalledWith(expect.stringContaining('Biometric punches and approved rectifications are kept'));
 expect(await screen.findByText(/Manual attendance deleted: 2 employees across 1 day\. Biometric attendance was kept/)).toBeTruthy();
 expect(calls.find(c=>c.url.endsWith('rectification/manual/delete')&&c.method==='POST')?.body).toEqual(expect.objectContaining({site:'Majri OB',from:D,to:expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)}));
 expect(await screen.findByText(/Upload the manual attendance Excel of Majri OB/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Delete uploaded file'})).toBeNull();
});

it("uploads the manual Excel, shows the mismatches, changes the missing punch only with the Directors' OTP, then locks",async()=>{
 const calls=server(),{rerender}=render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 expect(await screen.findByText(/Upload the manual attendance Excel of Majri OB/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 const table=await screen.findByRole('table',{name:'Bio vs manual attendance'});
 expect(calls.find(c=>c.url.endsWith('rectification/manual'))!.body!.people).toEqual([
  {id:'E1002',aForm:'1',name:'Employee B',designation:'Supervisor',marks:{[D]:'P'}},{id:'E1003',aForm:'2',name:'Employee C',designation:'Store keeper',marks:{[D]:'P'}}]);
 // Mismatches only at first: the day that is the same in both is under "Same in both".
 expect(within(table).queryByText('Employee A')).toBeNull();
 expect(within(table).getByText('Missing punch')).toBeTruthy();
 expect(within(table).getByText('MP').className).toBe('dat-code dat-mp-one');
 expect(screen.getByRole('option',{name:'Single punch (MP, editable) (1)'})).toBeTruthy();
 expect(screen.getByRole('option',{name:'Multiple punches (MP, editable) (0)'})).toBeTruthy();
 expect(within(table).queryByText('Marked red, no edit')).toBeNull();
 // Edit is locked: no Edit button on any line (the headings only sort), the day is marked for the Directors' OTP.
 expect(within(table.querySelector('tbody')!).queryAllByRole('button')).toEqual([]);
 expect(within(table).getByText("Directors' OTP")).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Export Excel'}));
 expect(downloadExcel).toHaveBeenCalledWith(expect.stringMatching(/^rectification-majri-ob-.*\.xlsx$/),
  ['Employee ID','Name','Designation','Date','Bio Att','Rectified','Rectification Reason','Manual Att','Remark'],[
   {'Employee ID':'E1002',Name:'Employee B',Designation:'Supervisor',Date:shown,'Bio Att':'MP',Rectified:'','Rectification Reason':'','Manual Att':'P',Remark:'Missing punch'}]);
 await waitFor(()=>expect(screen.getByRole('button',{name:'Export Excel'})).toBeEnabled());
 const otpTable=screen.getByRole('table',{name:"Changes for Directors' OTP"});
 fireEvent.change(screen.getByLabelText('Rectification Excel file'),{target:{files:[rectExcel()]}});
 // Import with filter: the Excel's lines open in the preview first; nothing is selected until Import.
 const preview=await screen.findByRole('dialog',{name:'Import with filter: Rectification · Majri OB'});
 expect(within(preview).getByText(/1 line cannot be imported/)).toBeTruthy();
 expect(within(otpTable).getByLabelText(`Select Employee B ${shown}`)).not.toBeChecked();
 fireEvent.change(within(preview).getByRole('searchbox'),{target:{value:'nobody'}});
 expect(within(preview).getByRole('button',{name:'Import 0 lines'})).toBeDisabled();
 fireEvent.change(within(preview).getByRole('searchbox'),{target:{value:'employee b'}});
 fireEvent.click(within(preview).getByRole('button',{name:'Import 1 line'}));
 expect(await screen.findByText(/1 valid case selected for Directors' OTP; 1 invalid row not selected/)).toBeTruthy();
 expect(screen.queryByRole('dialog',{name:/Import with filter/})).toBeNull();
 expect(screen.getByText(/E9999 — case is no longer editable/)).toBeTruthy();
 await waitFor(()=>expect(within(otpTable).getByLabelText(`Select Employee B ${shown}`)).toBeChecked());
 fireEvent.click(screen.getByRole('button',{name:'Clear'}));
 fireEvent.click(screen.getByRole('button',{name:'Save All'}));
 expect(await screen.findByText(/All editable cases are selected/)).toBeTruthy();
 expect(within(otpTable).getByLabelText(`Select Employee B ${shown}`)).toBeChecked();
 fireEvent.click(screen.getByRole('button',{name:'Clear'}));
 fireEvent.click(screen.getByRole('button',{name:'Request one OTP'}));
 expect(await screen.findByText('Select at least one change first.')).toBeTruthy();
 fireEvent.click(within(otpTable).getByLabelText(`Select Employee B ${shown}`));
 fireEvent.click(screen.getByRole('button',{name:'Request one OTP'}));
 expect(await screen.findByText(/Write a remark for E1002 Employee B/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Common remark'),{target:{value:'Out not pressed'}});
 fireEvent.click(screen.getByLabelText('Manish Chadda'));fireEvent.click(screen.getByLabelText('Rahul Chadda'));
 fireEvent.click(screen.getByRole('button',{name:'Request one OTP'}));
 expect(await screen.findByText(/OTP sent on CMLLHRBOT to Mohit Chadda/)).toBeTruthy();
 expect(calls.find(c=>c.url.endsWith('rectification/otp'))!.body).toEqual({site:'Majri OB',from:D,to:D,directors:['mohitchadda'],changes:[{biometricId:'1002',date:D,to:'P',remark:'Out not pressed'}]});
 expect(calls.some(c=>c.url.endsWith('rectification/edit'))).toBe(false);
 fireEvent.change(screen.getByLabelText("Directors' OTP"),{target:{value:'111111'}});
 fireEvent.click(screen.getByRole('button',{name:'Verify and apply'}));
 expect(await screen.findByText('Wrong OTP (4 attempts left).')).toBeTruthy();
 fireEvent.change(screen.getByLabelText("Directors' OTP"),{target:{value:'123456'}});
 fireEvent.click(screen.getByRole('button',{name:'Verify and apply'}));
 expect(await screen.findByText("Directors' OTP accepted: 1 change made.")).toBeTruthy();
 expect(await within(screen.getByRole('table',{name:'Bio vs manual attendance'})).findByText('P*')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Lock attendance'}));
 expect(calls.some(c=>c.url.endsWith('rectification/lock'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Yes, lock attendance'}));
 expect(await screen.findByText(/Locked by hr/)).toBeTruthy();
 expect((screen.getByRole('button',{name:'Upload Excel file'}) as HTMLButtonElement).disabled).toBe(true);
 // Final Report keeps the site and dates.
 rerender(<Rectification grant={grant} view="final"/>);
 const report=await screen.findByRole('table',{name:'Final report'});
 expect(within(report).getAllByRole('columnheader').slice(0,2).map(cell=>cell.textContent)).toEqual(['Sr. No.','Employee']);
 const exportTable=readTable(report as HTMLTableElement);
 expect(exportTable.columns.slice(0,4).map(column=>column.label)).toEqual(['Sr. No.','Employee ID','Employee Name','Designation']);
 expect(exportTable.rows[0]).toEqual(expect.objectContaining({c0:'1',c1_0:'E1002',c1_1:'Employee B',c1_2:'Supervisor'}));
 expect(within(report).getAllByRole('row').slice(1).map(row=>within(row).getAllByRole('cell')[0].textContent)).toEqual(['1','2']);
 expect(within(report).getByText('A').className).toContain('rect-red');
 expect(within(report).getByText('P*').className).toContain('rect-fixed');
 expect(within(report).queryByText('MP')).toBeNull();
 expect(within(report).queryByText('DO / HM')).toBeNull();
 expect(screen.getByText(/^Locked covered dates: /)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Search employee'),{target:{value:'Employee C'}});
 expect(within(report).getAllByRole('row').slice(1).map(row=>within(row).getAllByRole('cell')[0].textContent)).toEqual(['1']);
 expect(within(report).queryByText('Employee B')).toBeNull();
});

it('reads Excel date serials and day-number headings, and refuses a sheet without the dates',()=>{
 const head=['EMPLOYEE ID','NAME','DESIGNATION'];
 expect(parseManualRows([[...head,46327,46328],['CMPL1','A','X','p','A']],'2026-11-01','2026-11-30').people[0].marks).toEqual({'2026-11-01':'P','2026-11-02':'A'});
 expect(parseManualRows([[...head,1,2],['CMPL1','A','X','P','']],'2026-11-01','2026-11-30').people[0].marks).toEqual({'2026-11-01':'P'});
 expect(()=>parseManualRows([[...head,1,2],['CMPL1','A','X','P','']],'2026-10-28','2026-11-02')).toThrow(/in one month/);
 expect(()=>parseManualRows([[...head,46327],['CMPL1','A','X','P']],'2026-12-01','2026-12-02')).toThrow(/no date between 01-12-2026/);
 expect(()=>parseManualRows([['a','b']],'2026-11-01','2026-11-02')).toThrow(/no EMPLOYEE ID column/);
});

it('selection criteria pick the changes: designation, bio status, select all matching, take back a P*',async()=>{
 const md=(key:string,name:string,designation:string,punches:string[])=>person(key,name,designation,{bio:'MP',kind:'editable',remark:'Missing punch',editable:true,final:'MP',punches,onePunch:punches[0].endsWith('In')?'In':'Out'});
 const list=[md('2001','Tyre A','Tyre helper',['07:48 AM In']),md('2002','Tyre B','Tyre helper',['07:07 PM Out']),md('2003','Super C','Site supervisor',['07:55 AM In']),
  person('2004','Fixed D','Tyre helper',{bio:'MP',kind:'corrected',remark:'Gate duty',editable:true,final:'P*',punches:['07:50 AM In']}),
  person('2005','Half E','Site supervisor',{bio:'HD',kind:'editable',remark:'Half day in bio',editable:true,final:'HD',punches:['07:00 AM In','11:00 AM Out']})];
 server({list:list as typeof people});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 const otpTable=await screen.findByRole('table',{name:"Changes for Directors' OTP"});
 expect(within(otpTable).getAllByRole('checkbox')).toHaveLength(4);
 fireEvent.change(screen.getByLabelText('Designation'),{target:{value:'Tyre helper'}});
 fireEvent.change(screen.getByLabelText('Bio status'),{target:{value:'MP · Single punch, Out missing'}});
 expect(within(otpTable).getAllByRole('checkbox')).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'Select all matching'}));
 expect(screen.getByText('1 matching · 1 selected (1 employee)')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Bio status'),{target:{value:''}});
 fireEvent.click(screen.getByRole('button',{name:'Select all matching'}));
 expect(screen.getByText('2 matching · 2 selected (2 employees)')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Change'),{target:{value:'MP'}});
 expect(within(otpTable).getByText('Correction taken back')).toBeTruthy();
 // A half day with a manual P goes in too: HD → P.
 fireEvent.change(screen.getByLabelText('Change'),{target:{value:'P'}});
 fireEvent.change(screen.getByLabelText('Designation'),{target:{value:''}});
 fireEvent.change(screen.getByLabelText('Bio status'),{target:{value:'HD (half day)'}});
 expect(within(otpTable).getAllByRole('checkbox')).toHaveLength(1);
 expect(within(otpTable).getByText('HD → P')).toBeTruthy();
});

it("the Directors' OTP list follows the page's Show filter and search",async()=>{
 const md=(key:string,name:string,designation:string,punches:string[])=>person(key,name,designation,{bio:'MP',kind:'editable',remark:'Missing punch',editable:true,final:'MP',punches,onePunch:punches[0].endsWith('In')?'In':'Out'});
 const hd=(key:string,name:string)=>person(key,name,'Site supervisor',{bio:'HD',kind:'editable',remark:'Half day in bio',editable:true,final:'HD',punches:['07:00 AM In','11:00 AM Out']});
 const list=[md('3001','Tyre A','Tyre helper',['07:48 AM In']),md('3002','Tyre B','Tyre helper',['07:07 PM Out']),hd('3003','Half C'),hd('3004','Half D'),
  person('3005','Fixed E','Tyre helper',{bio:'MP',kind:'corrected',remark:'Gate duty',editable:true,final:'P*',punches:['07:50 AM In']})];
 server({list:list as typeof people});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 const otpTable=await screen.findByRole('table',{name:"Changes for Directors' OTP"});
 fireEvent.click(screen.getByRole('button',{name:'Select all matching'}));
 expect(screen.getByText('4 matching · 4 selected (4 employees)')).toBeTruthy();
 // Show: Half day (HD) → only the HD days are listed, and the MP days ticked before are dropped.
 fireEvent.change(screen.getByLabelText('Show'),{target:{value:'HD'}});
 await waitFor(()=>expect(screen.getByText('2 matching · 2 selected (2 employees)')).toBeTruthy());
 expect(within(otpTable).getAllByRole('checkbox')).toHaveLength(2);
 expect(within(otpTable).getByText('Half C')).toBeTruthy();
 expect(within(otpTable).queryByText('Tyre A')).toBeNull();
 expect(screen.getByText('Show: Half day (HD, editable)')).toBeTruthy();
 // The search box beside Show narrows it too.
 fireEvent.change(screen.getByLabelText('Search employee'),{target:{value:'half d'}});
 await waitFor(()=>expect(screen.getByText('1 matching · 1 selected (1 employee)')).toBeTruthy());
 // Show: Corrected (P*) → the take-back changes are listed.
 fireEvent.change(screen.getByLabelText('Search employee'),{target:{value:''}});
 fireEvent.change(screen.getByLabelText('Show'),{target:{value:'corrected'}});
 await waitFor(()=>expect(within(otpTable).getByText('Correction taken back')).toBeTruthy());
 expect(within(otpTable).getAllByRole('checkbox')).toHaveLength(1);
 // Show: MP → only the missing punches.
 fireEvent.change(screen.getByLabelText('Show'),{target:{value:'MP1'}});
 fireEvent.click(await screen.findByRole('button',{name:'Select all matching'}));
 await waitFor(()=>expect(screen.getByText('2 matching · 2 selected (2 employees)')).toBeTruthy());
});

it('a login that is not the site Office HR sees Edit locked and no selection',async()=>{
 server({officeHr:false});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 expect(await screen.findByText(/Edit is locked\. A change needs a Director's OTP, requested by the Office HR of Majri OB/)).toBeTruthy();
 expect(screen.getByText(/\(damini\)/)).toBeTruthy();
 expect(screen.queryByRole('table',{name:"Changes for Directors' OTP"})).toBeNull();
 expect(screen.queryByRole('button',{name:'Request one OTP'})).toBeNull();
});

it("a locked day opens again only with the Directors' unlock OTP and a reason",async()=>{
 const calls=server({startLocked:true});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 const unlock=await screen.findByRole('region',{name:"Unlock with Directors' OTP"});
 expect((screen.getByRole('button',{name:'Upload Excel file'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(within(unlock).getByRole('button',{name:'Request unlock OTP'}));
 expect(await within(unlock).findByText('Write why these days must be unlocked.')).toBeTruthy();
 fireEvent.change(within(unlock).getByLabelText('Reason for unlocking'),{target:{value:'Manual sheet was wrong'}});
 fireEvent.click(within(unlock).getByLabelText('Mohit Chadda'));fireEvent.click(within(unlock).getByLabelText('Rahul Chadda'));
 fireEvent.click(within(unlock).getByRole('button',{name:'Request unlock OTP'}));
 expect(await within(unlock).findByText(/Unlock OTP sent on CMLLHRBOT to Manish Chadda/)).toBeTruthy();
 expect(calls.find(c=>c.url.endsWith('unlock/otp'))!.body).toEqual(expect.objectContaining({site:'Majri OB',from:D,reason:'Manual sheet was wrong',directors:['manishchadda']}));
 fireEvent.change(within(unlock).getByLabelText("Directors' unlock OTP"),{target:{value:'111111'}});
 fireEvent.click(within(unlock).getByRole('button',{name:'Verify and unlock'}));
 expect(await within(unlock).findByText('Wrong OTP (4 attempts left).')).toBeTruthy();
 fireEvent.change(within(unlock).getByLabelText("Directors' unlock OTP"),{target:{value:'654321'}});
 fireEvent.click(within(unlock).getByRole('button',{name:'Verify and unlock'}));
 expect(await screen.findByText(/Directors' OTP accepted: 1 day unlocked/)).toBeTruthy();
 await waitFor(()=>expect(screen.queryByRole('region',{name:"Unlock with Directors' OTP"})).toBeNull());
 expect((screen.getByRole('button',{name:'Upload Excel file'}) as HTMLButtonElement).disabled).toBe(false);
});

it('a login that is not the site Office HR cannot ask to unlock',async()=>{
 server({officeHr:false,startLocked:true});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 expect(await screen.findByText(/open again only with a Director's OTP, requested by the Office HR of Majri OB/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Request unlock OTP'})).toBeNull();
});

it("offers an A with a manual P for the Directors' OTP as A → P, with its own Show filter (owner, 14 Dec 2026)",async()=>{
 const calls=server({list:[...people,
  person('1004','Employee D','Fitter',{bio:'A',kind:'editable',remark:'Absent in bio',editable:true,final:'A',punches:[]}),
  person('1005','Employee E','Fitter',{bio:'A',kind:'editable',remark:'Old A label with a punch',editable:true,final:'A',punches:['07:55 AM In']})]});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 fireEvent.change(await screen.findByLabelText('Show'),{target:{value:'A'}});
 expect(screen.getByRole('option',{name:'Absent (A, editable) (1)'})).toBeTruthy();
 const otpTable=screen.getByRole('table',{name:"Changes for Directors' OTP"});
 expect(within(otpTable).queryByText('Employee B')).toBeNull();
 expect(within(otpTable).queryByText('Employee E')).toBeNull();
 expect(within(otpTable).getByText('A → P')).toBeTruthy();
 fireEvent.click(within(otpTable).getByLabelText(`Select Employee D ${shown}`));
 fireEvent.change(screen.getByLabelText('Common remark'),{target:{value:'Present per site register'}});
 fireEvent.click(screen.getByRole('button',{name:'Request one OTP'}));
 await waitFor(()=>expect(calls.find(c=>c.url.endsWith('rectification/otp'))?.body!.changes).toEqual([{biometricId:'1004',date:D,to:'P',remark:'Present per site register'}]));
});

/* Owner, 15 Dec 2026: two lists beside Rectification. */
it('lists present in DAT but not in the sheet, and present in the sheet but absent on DAT, each with its own Show filter and Excel',async()=>{
 const two=['07:00 AM In','03:00 PM Out'];
 const list=[
  person('2001','Dat Absent','Fitter',{bio:'P',manual:'A',punches:two,kind:'mismatch',remark:'Present in bio, manual A, no edit'}),
  person('2002','Dat Blank','Helper',{bio:'HD',manual:'',punches:['07:00 AM In','11:00 AM Out'],kind:'mismatch',remark:'Not in manual attendance, no edit'}),
  {...person('2003','Dat Missing','Clerk',{bio:'P',manual:'',punches:two,kind:'mismatch',remark:'Not in manual attendance, no edit'}),inExcel:false},
  person('2004','Both Present','Clerk',{bio:'P',manual:'P',punches:two}),
  person('2005','Exception Day','Clerk',{bio:'P',manual:'A',exception:true,remark:'Biometric exception: present, no punch needed'}),
  person('2006','Sheet Editable','Mechanic',{bio:'A',manual:'P',kind:'editable',editable:true,remark:'Absent in bio',final:'A'}),
  {...person('2007','Sheet Only','Guard',{bio:'A',manual:'P',kind:'none',remark:'Absent in bio, no punch in these dates, no edit',final:'A'}),key:'X:2007',biometricId:''},
  person('2008','Device Down','Guard',{bio:'DO',manual:'P',kind:'editable',editable:true,remark:'Device outage',final:'DO'}),
  person('2009','Miss Punch','Guard',{bio:'MP',manual:'A',punches:['07:00 AM In'],onePunch:'In',kind:'mismatch',remark:'Missing punch, manual A, no edit'})] as typeof people;
 server({list});downloadExcel.mockClear();
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 await screen.findByRole('table',{name:'Bio vs manual attendance'});
 expect(screen.getByRole('tab',{name:/^Rectification/}).getAttribute('aria-selected')).toBe('true');

 fireEvent.click(screen.getByRole('tab',{name:'Present in DAT, not in sheet 3'}));
 let table=screen.getByRole('table',{name:'Bio vs manual attendance'});
 expect(within(table).getAllByRole('row')).toHaveLength(4);
 expect(within(table).getByText('Present in DAT, sheet says A')).toBeTruthy();
 expect(within(table).getByText('Half day in DAT, blank in the sheet')).toBeTruthy();
 expect(within(table).getByText('Present in DAT, name not in the manual sheet')).toBeTruthy();
 expect(within(table).getByText('Not in sheet')).toBeTruthy();
 expect(within(table).getAllByText('07:00 AM In, 03:00 PM Out')).toHaveLength(2);
 expect(screen.getByRole('option',{name:'Sheet says A (1)'})).toBeTruthy();
 expect(screen.getByRole('option',{name:'Not in the sheet at all (1)'})).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Import Rectification Excel'})).toBeNull();
 fireEvent.change(screen.getByLabelText('Show'),{target:{value:'missing'}});
 expect(within(screen.getByRole('table',{name:'Bio vs manual attendance'})).getAllByRole('row')).toHaveLength(2);
 fireEvent.click(screen.getByRole('button',{name:'Export Excel'}));
 await waitFor(()=>expect(downloadExcel).toHaveBeenCalled());
 const [name,,rows]=downloadExcel.mock.calls.at(-1) as unknown as [string,string[],Record<string,unknown>[]];
 expect(name).toMatch(/^present-in-dat-not-in-sheet-majri-ob-/);
 expect(rows).toEqual([expect.objectContaining({'Employee ID':'E2003','Bio Att':'P','Manual Att':'Not in sheet',Remark:'Present in DAT, name not in the manual sheet'})]);

 fireEvent.click(screen.getByRole('tab',{name:'Present in sheet, absent on DAT 2'}));
 expect((screen.getByLabelText('Show') as HTMLSelectElement).value).toBe('all');
 table=screen.getByRole('table',{name:'Bio vs manual attendance'});
 expect(within(table).getAllByRole('row')).toHaveLength(3);
 expect(within(table).getByText('Absent in DAT, sheet says P')).toBeTruthy();
 expect(within(table).getByText('In the sheet, no punch in any of these dates')).toBeTruthy();
 expect(within(table).getAllByText("Directors' OTP")).toHaveLength(1);
 expect(screen.getByRole('option',{name:"Can edit with Directors' OTP (1)"})).toBeTruthy();
 expect(screen.getByRole('option',{name:'View only (1)'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'Import Rectification Excel'})).toBeTruthy();
});

it('leaves dates with no manual sheet out of Present in DAT, not in sheet',async()=>{
 const {presentInDat}=await import('./Rectification');
 const d={date:D,bio:'P',tone:'',minutes:480,calc:[],punches:['07:00 AM In'],manual:'',kind:'mismatch' as const,remark:'',editable:false,locked:false,correctedBy:'',final:'P'};
 expect(presentInDat(d,new Set())).toBe(true);
 expect(presentInDat(d,new Set([D]))).toBe(false);
 expect(presentInDat({...d,manual:'hd'},new Set())).toBe(false);
 expect(presentInDat({...d,manual:'PL'},new Set())).toBe(true);
});

/* Owner, 15 Dec 2026: "add the same download to the Rectification page": Actions ▾ and Print/Export ▾ over every line of
   the list, and a P* names who asked, the Directors, who entered the OTP, when, and the time taken. */
it('gives the Rectification list Print/Export with who approved each P*, when, and the time taken',async()=>{
 const fixed=person('1004','Employee D','Clerk',{bio:'MP',kind:'corrected',remark:'Out not pressed',editable:true,final:'P*',correctedBy:"damini (Directors' OTP)",correctedAt:'2026-11-29T10:31:00Z',
  correction:{requestedBy:'Damini',requestedAt:'2026-11-29T08:00:00Z',directors:['Mohit Chadda','Rahul Chadda'],approvedBy:'damini',approvedAt:'2026-11-29T10:30:00Z'}});
 server({list:[...people,fixed]});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 fireEvent.change(await screen.findByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 await screen.findByRole('table',{name:'Bio vs manual attendance'});
 fireEvent.change(screen.getByLabelText('Show'),{target:{value:'corrected'}});
 const bar=screen.getByRole('toolbar',{name:'Rectification actions'});
 expect(screen.getAllByRole('toolbar',{name:/Rectification actions|Bio vs manual/})).toHaveLength(1);
 fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
 fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
 const dialog=await screen.findByRole('dialog');
 await waitFor(()=>expect(dialog).toHaveTextContent(/Employee\s*D/));
 expect(dialog).toHaveTextContent(/Mohit\s*Chadda,\s*Rahul\s*Chadda/);
 expect(dialog).toHaveTextContent(/29-11-2026\s*16:00/);
 expect(dialog).toHaveTextContent(/2\s*h\s*30\s*m/);
 expect(dialog).not.toHaveTextContent(/Employee\s*B/);
});

/* Owner, 15 Dec 2026: "add the same download to the Final Report page". */
it('gives the Final Report Print/Export with each P* approval, the time taken and who locked the days',async()=>{
 server({startLocked:true});
 render(<Rectification grant={grant} view="final"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 await screen.findByRole('table',{name:'Final report'});
 expect(screen.getByRole('toolbar',{name:'Final Report actions'})).toBeTruthy();
 const totals:[string,'present'|'absent'][]=[['Present','present'],['Absent','absent']];
 const out=finalReportExport({site:'Majri OB',from:D,to:D,dates:[D],manualMissing:[],locks:[{day:D,by:'hr',at:'2026-11-29T05:00:00Z'}],people:[]},[
  {key:'1002',code:'E1002',name:'Employee B',designation:'Supervisor',department:'',totals:{present:1,leave:0,od:0,ph:0,wo:0,absent:0,check:0},
   days:[{date:D,code:'P*',bio:'MP',manual:'P',minutes:0,remark:'Out not pressed',correction:{by:"damini (Directors' OTP)",at:'2026-11-29T10:31:00Z',requestedBy:'Damini',
    requestedAt:'2026-11-29T08:00:00Z',directors:['Mohit Chadda','Rahul Chadda'],approvedBy:'damini',approvedAt:'2026-11-29T10:30:00Z'}}]}],totals);
 expect(out.columns.map(c=>c.label)).toEqual(['Employee ID','Name','Designation','Department',shown,'Present','Absent','P* days',
  'P* approvals (who asked, Directors, OTP entered by, date and time, time taken)','Locked by','Locked on']);
 expect(out.rows[0]).toMatchObject({code:'E1002',['d'+D]:'P*',tpresent:'1',pStar:'1',lockedBy:'hr',lockedOn:'29-11-2026 10:30'});
 expect(out.rows[0].pStarDetail).toBe(`${shown} Out not pressed · asked by Damini on 29-11-2026 13:30 · OTP sent to Mohit Chadda, Rahul Chadda · OTP entered by damini on 29-11-2026 16:00 · took 2 h 30 m`);
});

/* Owner, 2 Jan 2027: "I need a loader option as it is in the final attendance roster". */
it('shows how long the read is taking, then how long it took',async()=>{
 localStorage.removeItem('hrPulse.loadTimes');server({startLocked:true});
 const answer=globalThis.fetch;let open=()=>{};const gate=new Promise<void>(done=>{open=done;});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{if(url.includes('dat/rectification?'))await gate;return answer(url,init);}));
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 expect(await screen.findByText(/Reading the rectification of Majri OB/)).toBeTruthy();
 expect(screen.getByRole('timer',{name:'Time taken so far'}).textContent).toBe('0 s');
 expect(screen.getByText('Machine punches')).toBeTruthy();
 open();
 expect(await screen.findByText(/^Loaded in /)).toBeTruthy();
 expect(screen.queryByRole('timer')).toBeNull();
 expect(Object.keys(JSON.parse(localStorage.getItem('hrPulse.loadTimes')||'{}'))[0]).toMatch(/^rectification:Majri OB:/);
});

it('stops in red with Try again when the read does not open',async()=>{
 server({startLocked:true});
 const answer=globalThis.fetch;let fail=true;
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>fail&&url.includes('dat/rectification?')?Response.json({error:'The site was not found.'},{status:400}):answer(url,init)));
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 expect(await screen.findByText(/The rectification of Majri OB did not open/)).toBeTruthy();
 expect(screen.getByRole('alert').textContent).toBe('The site was not found.');
 fail=false;fireEvent.click(screen.getByRole('button',{name:'Try again'}));
 expect(await screen.findByText(/^Loaded in /)).toBeTruthy();
 expect(screen.queryByRole('alert')).toBeNull();
});

/* Owner, 2 Jan 2027: the same timer on Final Report. */
it('Final Report shows the timer, stops in red when it does not open, and opens on Try again',async()=>{
 localStorage.removeItem('hrPulse.loadTimes');server({startLocked:true});
 const answer=globalThis.fetch;let open=()=>{},fail=true;const gate=new Promise<void>(done=>{open=done;});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{if(!url.includes('dat/final?'))return answer(url,init);await gate;
  return fail?Response.json({error:'The site was not found.'},{status:400}):answer(url,init);}));
 render(<Rectification grant={grant} view="final"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 expect(await screen.findByText(/Reading the final report of Majri OB/)).toBeTruthy();
 expect(screen.getByRole('timer',{name:'Time taken so far'}).textContent).toBe('0 s');
 open();
 expect(await screen.findByText(/The final report of Majri OB did not open/)).toBeTruthy();
 expect(screen.getByRole('alert').textContent).toBe('The site was not found.');
 expect(localStorage.getItem('hrPulse.loadTimes')).toBeNull();
 fail=false;fireEvent.click(screen.getByRole('button',{name:'Try again'}));
 expect(await screen.findByRole('table',{name:'Final report'})).toBeTruthy();
 expect(screen.getByText(/^Loaded in /)).toBeTruthy();
 expect(screen.queryByRole('timer')).toBeNull();expect(screen.queryByRole('alert')).toBeNull();
 expect(Object.keys(JSON.parse(localStorage.getItem('hrPulse.loadTimes')||'{}'))[0]).toMatch(/^final-report:Majri OB:/);
});
