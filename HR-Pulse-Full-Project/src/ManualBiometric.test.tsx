import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ManualBiometric,{attendanceExport,boxLines,dayCard,exactEmployeeDays,exactStatusRows,isDriverOrOperator,type DatDay,type DatPerson} from './ManualBiometric';
import {otherStaffWorkbook} from './manualBiometricExcel';
import {downloadExcel} from './excelFiles';

vi.mock('./excelFiles',()=>({downloadExcel:vi.fn()}));

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
// 2,001 punches (keys 0 and 1): the import goes in two batches (2,000 + 1). Two lines are skipped with their reason.
const lines=['garbage',...Array.from({length:2001},(_,i)=>`  ${1000+(i%50)}\t2026-11-${String(2+Math.floor(i/1000)).padStart(2,'0')} ${String(Math.floor((i%1000)/60)%24).padStart(2,'0')}:${String(i%60).padStart(2,'0')}:07\t1\t${i%2}\t0\t0`),'  1001\t2026-11-03 09:00:00\t1\t3\t0\t0'];
const datFile=(text=lines.join('\r\n'))=>new File([text],'3_attlog.dat',{type:'application/octet-stream'});
const day=(date:string,extra:object)=>({date,tone:'',minutes:0,calc:[],punches:[],duties:[],...extra});
const register={site:'Majri OB',from:'2026-11-02',to:'2026-11-04',dates:['2026-11-02','2026-11-03','2026-11-04'],machines:[{key:'s1:3',machineNo:3,name:'Main gate',days:['2026-11-02','2026-11-03']}],
 people:[{id:'emp-1',biometricId:'1000',code:'CMLL1000',name:'Sunita Devi',designation:'HR Executive',department:'HR',workingHours:12,machines:['3 · Main gate'],
  days:[day('2026-11-02',{status:'P',tone:'green',minutes:721,calc:['2 Nov 08:01 PM → 3 Nov 08:03 AM = 12:02','= 12:02, WH 12 → P'],
    punches:[{at:'2026-11-02 20:01:37',key:'0',machine:'3 · Main gate',time:'08:01 PM',kind:'In'}],duties:[{in:'2026-11-02 20:01:37',out:'2026-11-03 08:03:00',minutes:722,inTime:'08:01 PM',outTime:'3 Nov 08:03 AM'}]}),
   day('2026-11-03',{status:'MP',onePunch:'In',calc:['3 Nov 09:00 AM In → (no Out after it)','→ MP'],punches:[{at:'2026-11-03 09:00:00',key:'0',machine:'3 · Main gate',time:'09:00 AM',kind:'In'}]}),
   day('2026-11-04',{status:'DO',calc:['No punch on the machine this day (device outage) → DO']})],
  totals:{P:1,POrange:0,HD:0,A:0,MP:1,DO:1,HM:0,minutes:722}},
  {id:'emp-2',biometricId:'1002',code:'CMLL1002',name:'Kiran',designation:'Clerk',department:'HR',workingHours:null,machines:['3 · Main gate'],
   days:[day('2026-11-02',{status:'HM',minutes:480,calc:['= 8:00, WH missing in Employee Master → Hours missing']}),day('2026-11-03',{status:'A',calc:['No punch of this person; the machine has other punches this day → A']}),day('2026-11-04',{status:'DO'})],
   totals:{P:0,POrange:0,HD:0,A:1,MP:0,DO:1,HM:1,minutes:480}}],
 unknown:[{biometricId:'1001',punches:41,reason:'Not in Employee Master',machines:['3 · Main gate']}]};

// The employee attendance card (owner, 1 Dec 2026): what attendance/dat/person answers.
const cardDay=(date:string,status:string,extra:object={})=>({date,status,tone:status==='P'?'green':'',minutes:status==='P'?720:0,in:status==='P'?'08:00 AM':'',out:status==='P'?'08:00 PM':'',final:'',...extra});
const cardMonth=(month:string,label:string,days:ReturnType<typeof cardDay>[],score:number)=>({month,label,from:days[0].date,to:days.at(-1)!.date,monthDays:30,duties:days.filter(d=>d.status==='P').length,full:days.filter(d=>d.status==='P').length,short:0,half:0,absent:days.filter(d=>d.status==='A').length,miss:days.filter(d=>d.status==='MP').length,outage:0,off:0,lapses:1,notFinal:days.filter(d=>!d.final).length,minutes:1440,credit:2,base:2.6,marks:{attendance:46.2,hours:25,punch:12},score,days});
const personCard={site:'Majri OB',person:{biometricId:'1002',code:'CMLL1002',name:'Kiran',designation:'Clerk',department:'HR',workingHours:12},start:'2026-11-01',today:'2026-12-01',
 rules:{dutiesAMonth:26,marks:{attendance:60,hours:25,punch:15},punchMarksOff:3},score:77,
 months:[cardMonth('2026-11','Nov 2026',[cardDay('2026-11-02','P'),cardDay('2026-11-03','MP',{final:'P*'}),cardDay('2026-11-04','A')],83),cardMonth('2026-12','Dec 2026',[cardDay('2026-12-01','P')],100)]};

function server(){
 const calls:{url:string;body?:Record<string,unknown>}[]=[],locked=new Set<string>();
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.includes('/lookups'))return Response.json([{id:'s1',kind:'sites',code:'MJ',name:'Majri OB'}]);
  if(url.includes('attendance/dat/machines'))return Response.json({site:'Majri OB',machines:[{key:'s1:1',machineNo:1,name:'Workshop',location:'Shed',serialNo:'JY-WORK-001',active:true,punches:12,firstPunch:'',lastPunch:'2026-11-01 18:00'},{key:'s1:3',machineNo:3,name:'Main gate',location:'',serialNo:'JY-GATE-003',active:true,punches:0,firstPunch:'',lastPunch:''},
   {key:'s1:5',machineNo:5,name:'Old office',location:'',active:false,punches:40,firstPunch:'',lastPunch:'2026-10-14 18:00'}]});
  if(url.includes('attendance/dat/check'))return Response.json({site:'Majri OB',matchBy:'Employee ID',machine:{key:'s1:3',machineNo:3,name:'Main gate',exists:true,active:true},alreadyHeld:40,
   people:(body!.ids as string[]).map(id=>id==='1001'?{biometricId:id,employeeCode:'',name:'',designation:'',department:'',matches:0}:{biometricId:id,employeeCode:'CMLL'+id,name:'P '+id,designation:'',department:'',workingHours:id==='1002'?'':'12',matches:1})});
  if(url.endsWith('attendance/dat/import')){const rows=(body!.rows as unknown[]).length;return Response.json({importId:'7',received:rows,added:rows-20});}
  if(url.includes('attendance/dat/register'))return Response.json(register);
  if(url.includes('attendance/dat/person'))return Response.json(personCard);
  if(url.includes('attendance/dat/locks'))return Response.json({site:'Majri OB',days:[...locked].map(day=>({day,punches:3,people:2,savedBy:'stupal',savedAt:'2026-11-29T01:00:00Z'}))});
  if(url.endsWith('attendance/dat/lock')){for(const day of body!.days as string[])locked.add(day);return Response.json({locked:(body!.days as string[]).length,days:body!.days});}
  if(url.endsWith('attendance/dat/unlock')){const days=body!.days as string[];for(const day of days)locked.delete(day);return Response.json({locks:days.length,punches:0,days});}
  if(url.endsWith('attendance/dat/delete-all')){const days=body!.days as string[];for(const day of days)locked.delete(day);return Response.json({locks:days.length,punches:2001,days});}
  if(url.includes('attendance/dat/imports/7/delete'))return Response.json({id:'7',punches:1981});
  if(url.includes('attendance/dat/imports'))return Response.json({site:'Majri OB',imports:[{id:'7',fileName:'3_attlog.dat',machineNo:3,machineName:'Main gate',fileLines:2003,skipped:2,received:2001,added:1981,from:'2026-11-02',to:'2026-11-04',importedBy:'stupal',importedAt:'2026-11-28T18:00:00Z',finished:true}]});
  return Response.json({});
 }));
 return calls;
}
async function chooseSite(){await screen.findByRole('option',{name:'Majri OB'});fireEvent.change(screen.getByRole('combobox'),{target:{value:'Majri OB'}});expect(await screen.findByText(/Machines of Majri OB/)).toBeTruthy();}

it('uses one employee-date result for the exact MP and HD card and drill-down counts',()=>{
 const result=(date:string,status:DatDay['status']):DatDay=>({date,status,tone:'',minutes:0,calc:[],punches:[],duties:[]});
 const mp=result('2026-11-03','MP'),hd=result('2026-11-04','HD');
 const person=(id:string,biometricId:string,days:DatDay[])=>({...register.people[0],id,biometricId,days}) as DatPerson;
 const people=[person('employee-1','101',[mp]),person('employee-1','CMLL101',[mp]),person('employee-2','102',[hd]),person('employee-2','CMLL102',[hd])];
 expect(exactEmployeeDays(people)).toHaveLength(2);
 expect(exactStatusRows(people,'dat-mp')).toHaveLength(1);
 expect(exactStatusRows(people,'dat-hd')).toHaveLength(1);
});

it('shows an MP of one punch in pink, apart from multiple punches in blue (14 Dec 2026)',()=>{
 const of=(date:string,extra:object)=>day(date,extra) as unknown as DatDay;
 const days=[of('2026-12-01',{status:'MP',onePunch:'In'}),of('2026-12-02',{status:'MP'}),of('2026-12-03',{status:'MP',onePunch:'Out'}),of('2026-12-04',{status:'P',tone:'green'}),of('2026-12-05',{status:'A'})];
 const people=[{...register.people[0],days}] as unknown as DatPerson[],dates=(key:string)=>exactStatusRows(people,key).map(r=>r.day.date.slice(8));
 expect(['dat-mp-one','dat-mp','dat-p','dat-a'].map(dates)).toEqual([['01','03'],['02'],['04'],['05']]);
 expect(dayCard(days[0],12).reason).toBe('Miss punch: only In punch; HR to correct');
 expect(dayCard(days[1],12).reason).toBe('Miss punch: HR to correct');
});

it('checks a .DAT file before saving anything, imports it in batches and shows the attendance by the final rules',async()=>{
 const calls=server();
 render(<ManualBiometric grant={grant}/>);
 expect(screen.getByText('Select a site first.')).toBeTruthy();
 await chooseSite();
 fireEvent.change(screen.getByLabelText('.DAT file'),{target:{files:[datFile()]}});
 const read=await screen.findByLabelText('File read');
 expect(within(read).getByText('2,003')).toBeTruthy();
 expect(within(read).getByText('2,001')).toBeTruthy();
 fireEvent.click(within(read).getByRole('button',{name:/2 · show why/}));
 const skipped=within(read).getByRole('table',{name:'Lines skipped'});
 expect(within(skipped).getByText('Key 3 is neither In (0, 4) nor Out (1, 5)')).toBeTruthy();
 expect(within(skipped).getByText('Not a punch line: machine user ID, date, time expected')).toBeTruthy();
 expect(within(read).getByText(/02-11-2026 → 04-11-2026/)).toBeTruthy();
 // Machine-wise import (owner, 12 Dec 2026): the file name 3_attlog.dat chooses machine no. 3 of Machine Master; an Inactive machine takes no file.
 await waitFor(()=>expect(screen.getByRole('radio',{name:'Machine no. 3 Main gate'}).getAttribute('aria-checked')).toBe('true'));
 const machineCard=within(screen.getByRole('radio',{name:'Machine no. 3 Main gate'}));
 expect(machineCard.getByText('Never imported')).toBeTruthy();
 expect(machineCard.getByText('Serial no.').nextElementSibling!.textContent).toBe('JY-GATE-003');
 expect((screen.getByRole('radio',{name:'Machine no. 5 Old office'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:/Check file/}));
 const check=await screen.findByLabelText('Check result');
 expect(within(check).getByText(/No\. 3 · Main gate/)).toBeTruthy();
 expect(within(check).getByText('49 of 50')).toBeTruthy();
 expect(within(check).getByText('Working hours blank in Employee Master')).toBeTruthy();
 expect(calls.some(c=>c.url.endsWith('dat/import'))).toBe(false);
 fireEvent.click(within(check).getByRole('button',{name:'Import 2,001 punches'}));
 // Import with filter: every machine user ID is ticked; nothing is sent until Import.
 const preview=await screen.findByRole('dialog',{name:'Import with filter: Machine no. 3 · Majri OB'});
 expect(calls.some(c=>c.url.endsWith('dat/import'))).toBe(false);
 fireEvent.click(within(preview).getByRole('button',{name:'Import 50 machine user IDs'}));
 await screen.findByText(/Imported 3_attlog.dat/);
 const imports=calls.filter(c=>c.url.endsWith('dat/import'));
 expect(imports.map(c=>[(c.body!.rows as unknown[]).length,c.body!.importId,c.body!.final])).toEqual([[2000,null,false],[1,'7',true]]);
 expect(imports[0].body).toMatchObject({fileName:'3_attlog.dat',fileLines:2003,skipped:2,machineNo:3});
 fireEvent.click(screen.getByRole('button',{name:/View attendance 02-11-2026 → 04-11-2026/}));
 const grid=await screen.findByRole('table',{name:'Manual Biometric attendance'});
 expect(calls.find(c=>c.url.includes('dat/register'))!.url).toContain('from=2026-11-02&to=2026-11-04');
 // The night duty: AM/PM, the Out after midnight with its date, the hours; the status key colours.
 const night=within(grid).getByRole('button',{name:'Sunita Devi 02-11-2026: P'});
 expect(night.className).toContain('dat-p');
 expect(night.textContent).toBe('P12:0108:01 PM3 Nov 08:03 AM');
 // Hover or keyboard focus shows the calculation card; leaving or Escape hides it.
 fireEvent.mouseEnter(night);
 const tip=screen.getByRole('tooltip');
 expect(tip.textContent).toBe('Mon, 2 NovPIn08:01 PMOut3 Nov 08:03 AMWorked12:01 hWorking hours (WH)12:00 hNeeded for P11:00 hPresent: worked at least WH − 1 h');
 expect(night.getAttribute('aria-describedby')).toBe(tip.id);
 fireEvent.scroll(window);
 expect(screen.queryByRole('tooltip')).toBeNull();
 act(()=>night.focus());
 fireEvent.scroll(window);
 expect(screen.getByRole('tooltip')).toBeTruthy();
 fireEvent.mouseLeave(night);
 expect(screen.queryByRole('tooltip')).toBeNull();
 fireEvent.focus(within(grid).getByRole('button',{name:'Sunita Devi 03-11-2026: MP (only In punch)'}));
 expect(within(grid).getByRole('button',{name:'Sunita Devi 03-11-2026: MP (only In punch)'}).className).toContain('dat-mp-one');
 expect(screen.getByRole('tooltip').textContent).toBe('Tue, 3 NovMP09:00 AM Inno Out after itMiss punch: only In punch; HR to correct');
 fireEvent.keyDown(window,{key:'Escape'});
 expect(screen.queryByRole('tooltip')).toBeNull();
 expect(within(grid).getByRole('button',{name:'Kiran 02-11-2026: Hours missing'}).textContent).toContain('HM');
 expect(within(grid).getByText('Blank')).toBeTruthy();
 // Rules 1 and 9: a day shows its calculation and its original punches.
 fireEvent.click(within(grid).getByRole('button',{name:'Sunita Devi 03-11-2026: MP (only In punch)'}));
 const detail=screen.getByRole('region',{name:'Sunita Devi 03-11-2026 calculation'});
 expect(within(detail).getByText(/3 Nov 09:00 AM In → \(no Out after it\)/)).toBeTruthy();
 expect(within(detail).getByText('09:00 AM')).toBeTruthy();
 expect(within(detail).getByText('In (0)')).toBeTruthy();
 // Rule 8: the unknown IDs apart, with their punch count.
 const unknown=screen.getByRole('table',{name:'Unknown ID list'});
 expect(within(unknown).getByText('1001')).toBeTruthy();
 expect(within(unknown).getByText('41')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Download Unknown IDs as Excel'}));
 await waitFor(()=>expect(vi.mocked(downloadExcel)).toHaveBeenCalledWith('unknown-ids-majri-ob-2026-11-02-to-2026-11-04.xlsx',
  ['Machine user ID','Punches in these dates','Machines','Why'],[{'Machine user ID':'1001','Punches in these dates':41,Machines:'3 · Main gate',Why:'Not in Employee Master'}],{title:'Unknown machine IDs',lines:['Majri OB · 02-11-2026 to 04-11-2026']}));
 // Every result card drills into the exact employees for one selected date.
 fireEvent.click(screen.getByRole('button',{name:/Absent: no punch while the machine has punches.*1.*Drill down/}));
 const drill=screen.getByRole('table',{name:'Exact employees by date'});
 expect((screen.getByLabelText('Drill-down date') as HTMLSelectElement).value).toBe('2026-11-03');
 expect(within(drill).getByText('Kiran')).toBeTruthy();
 expect(within(drill).getByText(/No punch of this person/)).toBeTruthy();
 // Owner, 1 Dec 2026: a name in the drill-down opens the employee's months since 1 Nov and the rating out of 100.
 fireEvent.click(within(drill).getByRole('button',{name:'Kiran'}));
 const card=await screen.findByRole('dialog',{name:'Kiran'});
 expect(await within(card).findByLabelText('Attendance rating 77 out of 100')).toBeTruthy();
 expect(calls.some(c=>c.url.includes('attendance/dat/person?site=Majri+OB&id=1002'))).toBe(true);
 const months=within(card).getByRole('table',{name:'Month-wise attendance'});
 expect(within(months).getByRole('button',{name:'Dec 2026'}).getAttribute('aria-pressed')).toBe('true');
 expect(within(card).getByRole('table',{name:'Dec 2026 day by day'})).toBeTruthy();
 fireEvent.click(within(months).getByRole('button',{name:'Nov 2026'}));
 const nov=within(card).getByRole('table',{name:'Nov 2026 day by day'});
 expect(within(nov).getByText('Miss punch')).toBeTruthy();
 expect(within(nov).getAllByText('Not final')).toHaveLength(2);
 fireEvent.click(within(card).getByRole('button',{name:'Close'}));
 expect(screen.queryByRole('dialog')).toBeNull();
 fireEvent.change(screen.getByLabelText('Search employee'),{target:{value:'kiran'}});
 expect(within(grid).queryByText('Sunita Devi')).toBeNull();
 expect(screen.getByRole('button',{name:/Miss punch: single punch.*0.*Drill down/})).toBeTruthy();
 fireEvent.click(screen.getByRole('tab',{name:'Imported files'}));
 const files=await screen.findByRole('table',{name:'Imported .DAT files'});
 expect(within(files).getByText('1,981')).toBeTruthy();
 vi.spyOn(window,'prompt').mockReturnValue('DELETE PERMANENTLY');
 fireEvent.click(within(files).getByRole('button',{name:'Delete permanently'}));
 await screen.findByText('3_attlog.dat deleted permanently with 1,981 punches.');
 expect(screen.queryByRole('table',{name:'Imported .DAT files'})).toBeNull();
 expect(calls.find(call=>call.url.includes('attendance/dat/imports/7/delete'))?.body).toEqual({site:'Majri OB',confirmation:'DELETE PERMANENTLY'});
});

it('locks, unlocks and deletes the selected manual attendance dates with explicit confirmation',async()=>{
 const calls=server();vi.spyOn(window,'confirm').mockReturnValue(true);vi.spyOn(window,'prompt').mockReturnValue('DELETE ALL');
 render(<ManualBiometric grant={grant}/>);await chooseSite();fireEvent.click(screen.getByRole('tab',{name:'Attendance'}));fireEvent.click(screen.getByRole('button',{name:'Show attendance'}));
 await screen.findByRole('table',{name:'Manual Biometric attendance'});
 const lock=screen.getByRole('button',{name:'Lock Manual Attendance'}),unlock=screen.getByRole('button',{name:'Unlock'});
 expect((unlock as HTMLButtonElement).disabled).toBe(true);fireEvent.click(lock);
 await screen.findByText('3 manual attendance dates locked.');expect((unlock as HTMLButtonElement).disabled).toBe(false);
 fireEvent.click(unlock);await screen.findByText('3 manual attendance dates unlocked; imported punches were kept.');
 fireEvent.click(screen.getByRole('button',{name:'Delete All'}));await screen.findByText('2,001 punches and 3 locks deleted.');
 expect(calls.filter(call=>call.url.endsWith('dat/lock')).map(call=>call.body)).toEqual(register.dates.map(day=>({site:'Majri OB',days:[day]})));
 expect(calls.find(call=>call.url.endsWith('dat/unlock'))?.body).toMatchObject({site:'Majri OB',days:register.dates});
 expect(calls.find(call=>call.url.endsWith('dat/delete-all'))?.body).toMatchObject({site:'Majri OB',days:register.dates,confirmation:'DELETE ALL'});
});

it('imports only the machine user IDs chosen in the filter, each with every punch of theirs',async()=>{
 const calls=server();
 render(<ManualBiometric grant={grant}/>);
 await chooseSite();
 fireEvent.change(screen.getByLabelText('.DAT file'),{target:{files:[datFile()]}});
 await screen.findByLabelText('File read');
 await waitFor(()=>expect((screen.getByRole('button',{name:/Check file/}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.click(screen.getByRole('button',{name:/Check file/}));
 fireEvent.click(await screen.findByRole('button',{name:'Import 2,001 punches'}));
 const preview=await screen.findByRole('dialog',{name:/Import with filter/});
 fireEvent.change(within(preview).getByRole('searchbox'),{target:{value:'P 1003'}});
 expect(within(preview).getByText(/1 to import · 1 of 50 shown/)).toBeTruthy();
 fireEvent.click(within(preview).getByRole('button',{name:'Import 1 machine user ID'}));
 expect(await screen.findByText(/49 machine user IDs were left out by the filters/)).toBeTruthy();
 const rows=calls.filter(c=>c.url.endsWith('dat/import')).flatMap(c=>c.body!.rows as {biometricId:string}[]);
 expect(rows.length).toBe(lines.filter(line=>line.startsWith('  1003	')).length);
 expect(new Set(rows.map(row=>row.biometricId))).toEqual(new Set(['1003']));
});

it('warns when the file name names another machine, and holds the import until the machine clock is confirmed',async()=>{
 server();
 render(<ManualBiometric grant={grant}/>);
 await chooseSite();
 fireEvent.click(screen.getByRole('radio',{name:'Machine no. 1 Workshop'}));
 fireEvent.change(screen.getByLabelText('.DAT file'),{target:{files:[datFile('  1000\t2031-01-05 08:00:00\t1\t0\t0\t0')]}});
 expect(await screen.findByText(/file name says machine no. 3, but machine no. 1 is chosen/)).toBeTruthy();
 expect(screen.getByText(/Check the machine's clock before importing/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:/Check file/}));
 const importButton=await screen.findByRole('button',{name:'Import 1 punches'});
 expect((importButton as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByLabelText(/The machine's clock is right/));
 await waitFor(()=>expect((importButton as HTMLButtonElement).disabled).toBe(false));
});

it('takes a file only for a machine of Machine Master, and opens on the machine Machine Master sent (owner, 12 Dec 2026)',async()=>{
 const calls=server(),openMaster=vi.fn();
 render(<ManualBiometric grant={grant} jump={{site:'Majri OB',machineNo:1}} onMachineMaster={openMaster}/>);
 // Machine Master › Import .DAT: the site and the machine are already chosen.
 await waitFor(()=>expect(screen.getByRole('radio',{name:'Machine no. 1 Workshop'}).getAttribute('aria-checked')).toBe('true'));
 expect(screen.getByLabelText(/\.DAT file/).closest('label')!.textContent).toContain('of machine no. 1 · Workshop');
 cleanup();
 render(<ManualBiometric grant={grant} onMachineMaster={openMaster}/>);
 await chooseSite();
 // 9_attlog.dat: machine no. 9 is not in Machine Master, so no machine is chosen and nothing can be checked or sent.
 fireEvent.change(screen.getByLabelText('.DAT file'),{target:{files:[new File([lines.join('\r\n')],'9_attlog.dat')]}});
 const warning=await screen.findByText(/file name says machine no. 9, which is not an Active machine of Majri OB in Machine Master/);
 expect((screen.getByRole('button',{name:/Check file/}) as HTMLButtonElement).disabled).toBe(true);
 expect(calls.some(c=>c.url.includes('dat/check')||c.url.endsWith('dat/import'))).toBe(false);
 fireEvent.click(within(warning).getByRole('button',{name:'Open Machine Master'}));
 expect(openMaster).toHaveBeenCalled();
});

it('Other Staff shows the Manual Biometric attendance without drivers and operators',async()=>{
 const staff=register.people[0],all=[staff,{...staff,id:'e3',biometricId:'1003',name:'Aar Mohammad',designation:'TIPPER DRIVER',department:'DRIVER'},{...staff,id:'e4',biometricId:'1004',name:'Aas Mohammad',designation:'EXCAVATOR/OP',department:'OPERATOR'},
  {...staff,id:'e5',biometricId:'1005',name:'Ravi',designation:'DATA ENTRY OP/MIS',department:'MIS'}];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('/lookups')?[{id:'s1',kind:'sites',code:'MJ',name:'Majri OB'}]:url.includes('attendance/dat/register')?{...register,people:all}:{})));
 render(<ManualBiometric grant={grant} otherStaff/>);
 await screen.findByRole('option',{name:'Majri OB'});fireEvent.change(screen.getByRole('combobox'),{target:{value:'Majri OB'}});
 expect(screen.queryByRole('tab',{name:'Import .DAT'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/Show attendance/}));
 const grid=await screen.findByRole('table',{name:'Other Staff attendance'});
 expect(within(grid).getByText('Sunita Devi')).toBeTruthy();
 expect(within(grid).getByText('Ravi')).toBeTruthy();
 expect(within(grid).queryByText('Aar Mohammad')).toBeNull();
 expect(within(grid).queryByText('Aas Mohammad')).toBeNull();
 expect(screen.queryByRole('table',{name:'Unknown ID list'})).toBeNull();
 expect(isDriverOrOperator('TYRE HELPER','MAINTENANCE/TIPPER')).toBe(false);
 expect(isDriverOrOperator('DRIVER TRAINER','DRIVER')).toBe(false);
});

it('exports Other Staff in the same employee-by-date grid shown on screen',async()=>{
 const workbook=otherStaffWorkbook(register as unknown as import('./ManualBiometric').DatRegister),sheet=workbook.getWorksheet('Attendance')!;
 expect(sheet.getRow(1).values).toEqual([undefined,'Sr.','Employee ID','Name','WH','2\nMo','2\nMo','3\nTu','3\nTu','4\nWe','4\nWe','P','P short','HD','A','MP','DO','HM','Hours']);
 expect(sheet.getCell('E1').isMerged).toBe(true);expect(sheet.getCell('F1').isMerged).toBe(true);
 expect(sheet.getCell('B2').value).toBe('CMLL1000\nID 1000');
 expect(sheet.getCell('C2').value).toBe('Sunita Devi\nHR Executive · HR');
 expect(sheet.getCell('E2').value).toBe('P\n12:01');expect(sheet.getCell('F2').value).toBe('08:01 PM\n3 Nov 08:03 AM');
 expect(sheet.getCell('G2').value).toBe('MP');expect(sheet.getCell('H2').value).toBe('09:00 AM In\n—');
 expect(sheet.getCell('I2').value).toBe('DO');expect(sheet.getCell('J2').value).toBe('');
 expect(sheet.getCell('R2').value).toBe('12:02');
 expect(sheet.getColumn(5).width).toBe(7);expect(sheet.getColumn(6).width).toBe(17);
 expect(sheet.views[0]).toMatchObject({state:'frozen',xSplit:4,ySplit:1});
 const bytes=await workbook.xlsx.writeBuffer(),ExcelJS=(await import('exceljs')).default,reopened=new ExcelJS.Workbook();
 await reopened.xlsx.load(bytes);expect(reopened.getWorksheet('Attendance')?.getCell('E2').value).toBe('P\n12:01');expect(reopened.getWorksheet('Attendance')?.getCell('F2').value).toBe('08:01 PM\n3 Nov 08:03 AM');
});

it('words the hover card of every status from the day and its WH',()=>{
 const duty=(inTime:string,outTime:string,minutes:number)=>({in:'',out:'',inTime,outTime,minutes});
 const card=(extra:object,wh:number|null=9)=>dayCard(day('2026-11-03',extra) as unknown as DatDay,wh);
 expect(card({status:'P',tone:'orange',minutes:370,duties:[duty('09:00 AM','03:10 PM',370)]})).toEqual({title:'Tue, 3 Nov',rows:[['In','09:00 AM'],['Out','03:10 PM']],
  totals:[['Worked','6:10 h'],['Working hours (WH)','9:00 h'],['Needed for P','4:30 h']],reason:'Present (full day), hours short: below 8:00 h'});
 expect(card({status:'HD',minutes:290,duties:[duty('09:00 AM','01:50 PM',290)]})).toMatchObject({totals:[['Worked','4:50 h'],['Working hours (WH)','9:00 h'],['Needed for P','4:30 h']],reason:'Half day (saved before half days were removed)'});
 expect(card({status:'A',minutes:60,duties:[duty('09:00 AM','10:00 AM',60)]}).reason).toBe('Absent: worked below 4:30 h');
 expect(card({status:'A'}).reason).toBe('Absent: no punch; the machine has other punches this day');
 expect(card({status:'DO'}).reason).toBe('Device outage: no punch on the machine this day');
 expect(card({status:'HM',minutes:480,duties:[duty('09:00 AM','05:00 PM',480)]},null)).toMatchObject({totals:[['Worked','8:00 h'],['Working hours (WH)','Blank']],reason:'Hours missing: WH blank in Employee Master'});
 expect(card({status:'P',tone:'green',minutes:510,duties:[duty('06:00 AM','10:00 AM',240),duty('12:00 PM','04:30 PM',270)]}).rows).toEqual([['06:00 AM → 10:00 AM','4:00 h'],['12:00 PM → 04:30 PM','4:30 h']]);
 expect(card({status:'MP',minutes:240,duties:[duty('06:00 AM','10:00 AM',240)],calc:['3 Nov 06:00 AM → 10:00 AM = 4:00','3 Nov 08:03 PM Out → (no In before it)','→ MP']}).rows).toEqual([['06:00 AM → 10:00 AM','4:00 h'],['08:03 PM Out','no In before it']]);
});

it('words a P made by first In → last Out from 1 Nov 2026 with no "Needed for P" (owner, 5 Dec 2026)',()=>{
 const duty={in:'',out:'',inTime:'08:00 AM',outTime:'12:00 PM',minutes:240},of=(extra:object)=>day('2026-11-03',extra) as unknown as DatDay;
 const short=dayCard(of({status:'P',tone:'orange',firstLast:true,minutes:240,duties:[duty],calc:[]}),9);
 expect(short).toMatchObject({totals:[['Worked','4:00 h'],['Working hours (WH)','9:00 h']],reason:'Present: first In → last Out of the day (hard rule from 1 Nov 2026), hours short: below 8:00 h'});
 const shyam=dayCard(of({status:'P',tone:'green',firstLast:true,marked:true,minutes:600,duties:[{...duty,outTime:'08:00 PM',minutes:600}],
  calc:['3 Nov 10:00 AM → 08:00 PM = 10:00 (first punch → last punch of the day)','3 Nov 01:00 PM Out → (in between: out and back, not cut)','3 Nov 03:00 PM In → (in between: out and back, not cut)','= 10:00, WH 9 → P']}),9);
 expect(shyam.rows).toEqual([['In','08:00 AM'],['Out','08:00 PM'],['01:00 PM Out','in between: out and back, not cut'],['03:00 PM In','in between: out and back, not cut']]);
 expect(shyam.reason).toBe('Present: worked at least WH − 1 h, first In → last Out of the day. Marked: out and back in between, not cut');
});

it('shows a P of more than 16 hours in violet (owner, 29 Nov 2026)',()=>{
 const long=dayCard(day('2026-11-03',{status:'P',tone:'violet',minutes:1011,duties:[{in:'',out:'',inTime:'04:15 AM',outTime:'09:06 PM',minutes:1011}],calc:[]}) as unknown as DatDay,12);
 expect(long).toMatchObject({rows:[['In','04:15 AM'],['Out','09:06 PM']],totals:[['Worked','16:51 h'],['Working hours (WH)','12:00 h'],['Over','16:00 h']],reason:'Present: In → Out more than 16 h'});
});

it('marks a P with an extra punch, and an MP box says what is missing (owner, 29 Nov 2026)',()=>{
 const duty={in:'',out:'',inTime:'11:49 AM',outTime:'07:55 PM',minutes:486},of=(extra:object)=>day('2026-11-03',extra) as unknown as DatDay;
 const marked=dayCard(of({status:'P',tone:'orange',marked:true,minutes:486,duties:[duty],calc:['3 Nov 11:49 AM → 07:55 PM = 8:06','3 Nov 11:50 AM In → (extra In: first In taken)','= 8:06, WH 12 → P (orange: hours short)']}),12);
 expect(marked.rows).toEqual([['In','11:49 AM'],['Out','07:55 PM'],['11:50 AM In','extra In: first In taken']]);
 expect(marked.reason).toBe('Present (full day), hours short: below 11:00 h. Marked: extra or unmatched punch');
 const punches=[{time:'06:55 AM',kind:'Out'},{time:'08:19 PM',kind:'In'}];
 expect(boxLines(of({status:'MP',punches,box:['08:19 PM In','No Out after']}))).toEqual(['08:19 PM In','No Out after']);
 expect(boxLines(of({status:'MP',punches}))).toEqual(['06:55 AM Out','08:19 PM In']);
});

it('says wrong key on a P made from Out → Out (owner, 29 Nov 2026)',()=>{
 const wrong=dayCard(day('2026-11-03',{status:'P',tone:'green',marked:true,wrongKey:'Out',minutes:711,duties:[{in:'',out:'',inTime:'06:45 AM',outTime:'06:36 PM',minutes:711}],
  calc:['3 Nov 06:45 AM → 06:36 PM = 11:51 (wrong key: Out → Out, first punch taken as In)','= 11:51, WH 12 → P']}) as unknown as DatDay,12);
 expect(wrong.rows).toEqual([['In','06:45 AM'],['Out','06:36 PM']]);
 expect(wrong.reason).toBe('Present: worked at least WH − 1 h. Marked: wrong key (Out → Out), first punch taken as In');
});

/* Owner, 15 Dec 2026: "add the same download to the Other Staff page". */
it('gives Other Staff Print/Export of every person shown, one column per date, the totals and who locked the days',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('/lookups')?[{id:'s1',kind:'sites',code:'MJ',name:'Majri OB'}]:url.includes('attendance/dat/register')?register
  :url.includes('attendance/dat/locks')?{site:'Majri OB',days:[{day:'2026-11-02',punches:3,people:2,savedBy:'stupal',savedAt:'2026-11-29T01:00:00Z'}]}:{})));
 render(<ManualBiometric grant={grant} otherStaff/>);
 await screen.findByRole('option',{name:'Majri OB'});fireEvent.change(screen.getByRole('combobox'),{target:{value:'Majri OB'}});
 fireEvent.click(screen.getByRole('button',{name:/Show attendance/}));
 await screen.findByRole('table',{name:'Other Staff attendance'});
 const bar=screen.getByRole('toolbar',{name:'Other Staff attendance actions'});
 fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
 fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
 const dialog=await screen.findByRole('dialog');
 await waitFor(()=>expect(dialog).toHaveTextContent('Sunita Devi'));
 expect(dialog).toHaveTextContent('Kiran');
 const locks=[{day:'2026-11-02',punches:3,people:2,savedBy:'stupal',savedAt:'2026-11-29T01:00:00Z'}];
 const out=attendanceExport(register,register.people as unknown as DatPerson[],locks,true);
 expect(out.columns.map(c=>c.label)).toEqual(['Employee ID','Machine user ID','Name','Designation','Department','WH','02-11-2026 Mo','03-11-2026 Tu','04-11-2026 We',
  'P','P short','HD','A','MP','DO','HM','Hours','Locked by','Locked on']);
 expect(out.rows[0]).toMatchObject({code:'CMLL1000',biometricId:'1000',wh:'12','d2026-11-02':'P 08:01 PM – 3 Nov 08:03 AM 12:01','d2026-11-04':'DO',tP:'1',tminutes:'12:02',
  lockedBy:'stupal',lockedOn:'29-11-2026 06:30 (2 dates not locked)'});
 expect(out.rows[1]).toMatchObject({wh:'Blank','d2026-11-03':'A'});
 expect(attendanceExport(register,register.people as unknown as DatPerson[],[],false).rows[0]['d2026-11-02']).toBe('P');
});

it('shows a roster change day light purple with a dashed edge, on screen and in Excel (owner, 15 Dec 2026)',()=>{
 const duty={in:'',out:'',inTime:'01:00 PM',outTime:'08:00 PM',minutes:420},of=(extra:object)=>day('2026-12-15',extra) as unknown as DatDay;
 const rc=of({status:'P',tone:'roster',rosterChange:true,firstLast:true,minutes:420,duties:[duty],calc:[]});
 expect(dayCard(rc,12).reason).toBe('Present: roster change day, night shift ended this morning, day shift In by 01:00 PM (4 h concession)');
 const reg={...register,dates:['2026-12-15'],people:[{...register.people[0],days:[rc],totals:{...register.people[0].totals}}]};
 const sheet=otherStaffWorkbook(reg as unknown as import('./ManualBiometric').DatRegister).getWorksheet('Attendance')!;
 expect(sheet.getCell('E2').value).toBe('P RC\n7:00');
 expect(sheet.getCell('E2').border?.top?.style).toBe('mediumDashed');
});
