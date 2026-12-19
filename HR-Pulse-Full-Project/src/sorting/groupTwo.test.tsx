import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {DatAttendance,ImportedFiles,type DatDay} from '../ManualBiometric';
import Rectification from '../Rectification';
import ShiftMaster from '../ShiftMaster';
import SalarySchemeMaster from '../SalarySchemeMaster';
import TelegramHierarchy from '../TelegramHierarchy';
import UpdateSalaryScheme from '../UpdateSalaryScheme';
import {currentMaster,saveProposals,type Proposal} from '../salaryProposals';

/* Sorting audit, group two (owner, 30 Nov 2026): Manual Biometric, Rectification, Rectification OTP, the shift, working
   hour and salary masters and the Telegram delivery list sort on one click of a heading. */
vi.mock('../excelFiles',()=>({excelAccept:'.xlsx,.xls',downloadExcel:vi.fn(async()=>{})}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();localStorage.clear();});
const grant='a'.repeat(43);

const bodyRows=(table:HTMLElement)=>within(table).getAllByRole('row').slice(1);
const column=(table:HTMLElement,index:number)=>bodyRows(table).map(row=>within(row).getAllByRole('cell')[index].textContent);
const sortBy=(table:HTMLElement,name:string)=>fireEvent.click(within(table).getByRole('button',{name}));
type Reply=(url:string,body?:Record<string,unknown>)=>unknown;
function serve(reply:Reply){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});return Response.json(reply(url,body)??{});}));
 return calls;
}

it('Manual Biometric grid: WH low to high with the blank WH last both ways, Sr. counts 1..n, the third click puts it back',async()=>{
 const day=(status:DatDay['status'],minutes:number):DatDay=>({date:'2026-11-02',status,tone:'',minutes,calc:[],punches:[],duties:[]});
 const totals=(P:number,A:number,minutes:number)=>({P,POrange:0,HD:0,A,MP:0,DO:0,HM:0,minutes});
 const person=(id:string,name:string,workingHours:number|null,status:DatDay['status'],minutes:number)=>({id,biometricId:id,code:'CMLL'+id,name,designation:'Clerk',department:'HR',workingHours,machines:[],
  days:[day(status,minutes)],totals:totals(status==='P'?1:0,status==='A'?1:0,minutes)});
 serve(url=>url.includes('dat/register')?{site:'Majri OB',from:'2026-11-02',to:'2026-11-02',dates:['2026-11-02'],machines:[],unknown:[],
  people:[person('101','Asha',12,'P',600),person('102','Bina',null,'A',0),person('103','Chetan',8,'P',480)]}:{days:[]});
 render(<DatAttendance grant={grant} site="Majri OB" initial={{from:'2026-11-02',to:'2026-11-02'}}/>);
 const grid=await screen.findByRole('table',{name:'Manual Biometric attendance'});
 const names=()=>bodyRows(grid).map(row=>row.querySelector('strong')!.textContent);
 expect(names()).toEqual(['Asha','Bina','Chetan']);
 sortBy(grid,'WH');
 expect(names()).toEqual(['Chetan','Asha','Bina']);
 expect(column(grid,0)).toEqual(['1','2','3']);
 expect(within(grid).getByRole('columnheader',{name:/WH/})).toHaveAttribute('aria-sort','ascending');
 sortBy(grid,'WH');
 expect(names()).toEqual(['Asha','Chetan','Bina']);
 sortBy(grid,'WH');
 expect(names()).toEqual(['Asha','Bina','Chetan']);
 // A total column sorts by its number; the date columns stay plain headings.
 sortBy(grid,'Hours');
 expect(names()).toEqual(['Bina','Chetan','Asha']);
 expect(column(grid,0)).toEqual(['1','2','3']);
 sortBy(grid,'A');
 expect(names()).toEqual(['Asha','Chetan','Bina']);
 // The + of a custom sort (6 Dec 2026) sits beside a heading and is not a heading itself.
 expect([...grid.querySelectorAll('thead button.sort-header')].map(button=>button.querySelector('span')!.textContent)).toEqual(['Employee ID','Name','WH','P','P short','HD','A','MP','DO','HM','Hours']);
});

it('Imported .DAT files sort by the import date and by counts, and go back on the third click',async()=>{
 const line=(id:string,importedAt:string,received:number,added:number)=>({id,fileName:id+'_attlog.dat',machineNo:Number(id),machineName:'Gate',fileLines:received+2,skipped:2,received,added,from:'2026-11-02',to:'2026-11-04',importedBy:'stupal',importedAt,finished:true});
 serve(()=>({imports:[line('1','2026-11-28T18:00:00Z',60,50),line('2','2026-11-05T09:00:00Z',1200,1200),line('3','2026-11-15T09:00:00Z',900,7)]}));
 render(<ImportedFiles grant={grant} site="Majri OB"/>);
 const files=await screen.findByRole('table',{name:'Imported .DAT files'});
 expect(column(files,2)).toEqual(['1_attlog.dat','2_attlog.dat','3_attlog.dat']);
 sortBy(files,'Imported');
 expect(column(files,2)).toEqual(['2_attlog.dat','3_attlog.dat','1_attlog.dat']);
 sortBy(files,'New');
 expect(column(files,8)).toEqual(['7','50','1,200']);
 sortBy(files,'Already held');
 expect(column(files,9)).toEqual(['0','10','893']);
 sortBy(files,'Already held');
 expect(column(files,9)).toEqual(['893','10','0']);
 sortBy(files,'Already held');
 expect(column(files,2)).toEqual(['1_attlog.dat','2_attlog.dat','3_attlog.dat']);
 expect(within(files).getByRole('columnheader',{name:'Delete permanently'})).not.toHaveAttribute('aria-sort');
});

it("Rectification sorts its lines by date, blank remarks last; a tick on a sorted OTP line selects that same line and only it is sent",async()=>{
 const D1='2026-11-01',D2='2026-11-02',D3='2026-11-03';
 const day=(date:string,bio:string,remark:string)=>({date,bio,tone:'',minutes:0,calc:[],punches:['09:00 AM In'],manual:'P',kind:'editable',remark,editable:true,locked:false,correctedBy:'',final:bio});
 const person=(key:string,name:string,d:ReturnType<typeof day>)=>({key,biometricId:key,code:'E'+key,name,designation:'Clerk',department:'',inExcel:true,days:[d]});
 const calls=serve((url)=>url.includes('/lookups')?[{id:'s1',kind:'sites',code:'MJ',name:'Majri OB'}]
  :url.endsWith('rectification/otp')?{id:'00000000-0000-0000-0000-000000000001',expires:'2026-11-29T10:45:00Z',count:1,employees:1,sentTo:['Mohit Chadda']}
  :url.includes('dat/rectification?')?{site:'Majri OB',from:D1,to:D3,dates:[D1,D2,D3],locks:[],manualMissing:[],manual:{fileName:'manual.xlsx',uploadedBy:'hr',uploadedAt:'2026-11-29T04:00:00Z'},
   approval:{canRequest:true,officeHr:['damini'],directors:[{name:'Mohit Chadda',username:'mohitchadda'}],pending:null,unlockPending:null},
   people:[person('3001','Asha',day(D3,'MP','Missing punch')),person('3002','Bina',day(D1,'HD','')),person('3003','Chetan',day(D2,'MP','Missing punch'))]}:{});
 render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OB'}});
 const table=await screen.findByRole('table',{name:'Bio vs manual attendance'});
 sortBy(table,'Date');
 expect(column(table,3)).toEqual(['01-11-2026','02-11-2026','03-11-2026']);
 expect(column(table,1)).toEqual(['Bina','Chetan','Asha']);
 sortBy(table,'Remark');
 expect(column(table,1)).toEqual(['Asha','Chetan','Bina']);
 sortBy(table,'Remark');
 expect(column(table,1)).toEqual(['Asha','Chetan','Bina']);
 // The Directors' OTP list: sorted by name, high to low; the tick is on the line shown, and the order holds while it is edited.
 const otp=screen.getByRole('table',{name:"Changes for Directors' OTP"});
 sortBy(otp,'Name');sortBy(otp,'Name');
 expect(column(otp,2)).toEqual(['Chetan','Bina','Asha']);
 fireEvent.click(within(bodyRows(otp)[0]).getByRole('checkbox'));
 expect(within(otp).getByLabelText('Select Chetan 02-11-2026')).toBeChecked();
 expect(within(otp).getByLabelText('Select Bina 01-11-2026')).not.toBeChecked();
 expect(within(otp).getByLabelText('Select Asha 03-11-2026')).not.toBeChecked();
 fireEvent.change(within(otp).getByLabelText('Remark for Chetan 02-11-2026'),{target:{value:'Out not pressed'}});
 expect(column(otp,2)).toEqual(['Chetan','Bina','Asha']);
 // Sorting by Remark takes the order at the click: the line with a remark first, the blank ones after it.
 sortBy(otp,'Remark');
 expect(column(otp,2)).toEqual(['Chetan','Asha','Bina']);
 fireEvent.change(within(otp).getByLabelText('Remark for Chetan 02-11-2026'),{target:{value:''}});
 expect(column(otp,2)).toEqual(['Chetan','Asha','Bina']);
 fireEvent.change(within(otp).getByLabelText('Remark for Chetan 02-11-2026'),{target:{value:'Out not pressed'}});
 expect(screen.getByText('3 matching · 1 selected (1 employee)')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Request one OTP'}));
 expect(await screen.findByText(/OTP sent on CMLLHRBOT to Mohit Chadda/)).toBeTruthy();
 expect(calls.find(c=>c.url.endsWith('rectification/otp'))!.body).toEqual({site:'Majri OB',from:D1,to:D3,directors:['mohitchadda'],changes:[{biometricId:'3003',date:D2,to:'P',remark:'Out not pressed'}]});
});

it('Shift Master sorts shifts by time of day and grace, the blank grace last both ways',async()=>{
 const shift=(id:string,shiftCode:string,startTime:string,endTime:string,graceMinutes:number|string)=>({id,kind:'shifts',code:'TS:'+shiftCode,name:'Shift '+shiftCode,data:{siteId:'s1',shiftCode,startTime,endTime,graceMinutes,nightShift:endTime<startTime?'Yes':'No'},status:'ACTIVE',version:1,updated_at:''});
 serve(url=>url.includes('/lookups')?[{id:'s1',kind:'sites',code:'TS',name:'Test Site'}]:{rows:[shift('1','C','21:00','05:00',30),shift('2','A','05:00','13:00',''),shift('3','B','13:00','21:00',15)],total:3});
 render(<ShiftMaster grant={grant}/>);
 const region=await screen.findByRole('region',{name:'Site shifts'});
 await waitFor(()=>expect(column(within(region).getByRole('table'),0)).toEqual(['C','A','B']));
 const table=within(region).getByRole('table');
 sortBy(table,'Start');
 expect(column(table,0)).toEqual(['A','B','C']);
 sortBy(table,'Grace');
 expect(column(table,0)).toEqual(['B','C','A']);
 sortBy(table,'Grace');
 expect(column(table,0)).toEqual(['C','B','A']);
 sortBy(table,'Grace');
 expect(column(table,0)).toEqual(['C','A','B']);
 expect(within(table).queryByRole('button',{name:'Actions'})).toBeNull();
});

it('the site-wise mess master sorts by deduction; lines of one site that stay together share one Site cell',()=>{
 render(<SalarySchemeMaster/>);
 const table=within(screen.getByRole('heading',{name:'3. Site-wise mess deduction master'}).closest('.shift-card') as HTMLElement).getByRole('table');
 expect(bodyRows(table)).toHaveLength(19);   // Jayant OB East and West are one line, Jayant OB (owner, 18 Dec 2026)
 expect(bodyRows(table)[0].textContent).toContain('Mess plan');
 sortBy(table,'Deduction');
 const deduction=(row:HTMLElement)=>within(row).getAllByRole('cell').at(-3)?.textContent||'';
 const rated=()=>bodyRows(table).flatMap((row,i)=>/^₹[\d.]+ per (day|month)$/.test(deduction(row))?[i]:[]);
 const rows=bodyRows(table);
 expect(rows.slice(0,7).map(deduction)).toEqual(['₹70 per day','₹100 per day','₹102.5 per day','₹205 per day','₹205 per day','₹205 per day','₹205 per day']);
 // Sasti's ₹70 and ₹100 lines sit together: one Site cell over two lines; Majri's ₹102.5 starts its own.
 expect((within(rows[0]).getAllByRole('cell')[0] as HTMLTableCellElement).rowSpan).toBe(2);
 expect(within(rows[1]).getAllByRole('cell')).toHaveLength(6);
 expect(within(rows[2]).getAllByRole('cell')).toHaveLength(8);
 // No deduction and the mess-plan sites have no rate: last, both ways.
 expect(rated()).toEqual([0,1,2,3,4,5,6]);
 sortBy(table,'Deduction');
 expect(deduction(bodyRows(table)[0])).toBe('₹205 per day');
 expect(deduction(bodyRows(table)[6])).toBe('₹70 per day');
 expect(rated()).toEqual([0,1,2,3,4,5,6]);
 sortBy(table,'Deduction');
 expect(bodyRows(table)[0].textContent).toContain('Mess plan');
});

it('Telegram delivery results sort by recipient; a blank detail stays last both ways',async()=>{
 serve(url=>url.includes('telegram/account')?{connected:false,configured:true,botUsername:'LeaveRequestt_Bot'}
  :url.includes('telegram/hierarchies')?{sites:[],accounts:[],employees:[],deliveries:[{id:1,actor:'zeta',state:'sent'},{id:2,actor:'alpha',state:'failed',last_error:'chat not found'},{id:3,actor:'mike',state:'queued'}]}:{});
 render(<TelegramHierarchy grant={grant}/>);
 const table=within((await screen.findByRole('heading',{name:'Recent notification deliveries'})).closest('section')!).getByRole('table');
 sortBy(table,'Recipient');
 expect(column(table,0)).toEqual(['alpha','mike','zeta']);
 sortBy(table,'Details');
 expect(column(table,0)).toEqual(['alpha','zeta','mike']);
 sortBy(table,'Details');
 expect(column(table,0)).toEqual(['alpha','zeta','mike']);
 sortBy(table,'Status');
 expect(column(table,1)).toEqual(['failed','queued','sent']);
});

it("the Director's proposals sort by how many changes and by submit date; the action column stays plain",()=>{
 const proposal=(id:string,createdAt:string,changes:string[],status:Proposal['status']):Proposal=>({id,createdAt,by:'HR',note:'',status,master:currentMaster(),gr:null,changes});
 saveProposals([proposal('SS-B','2026-11-20T10:00:00Z',['a','b','c'],'Approved'),proposal('SS-A','2026-11-28T10:00:00Z',['a'],'Pending'),proposal('SS-C','2026-11-05T10:00:00Z',['a','b'],'Rejected')]);
 render(<UpdateSalaryScheme actor="hr" canApprove onApplied={()=>{}}/>);
 const table=within(screen.getByRole('heading',{name:/Director approval – submitted proposals/}).closest('.shift-card') as HTMLElement).getByRole('table');
 const ids=()=>bodyRows(table).map(row=>row.querySelector('b')!.textContent);
 expect(ids()).toEqual(['SS-B','SS-A','SS-C']);
 sortBy(table,'Changes');
 expect(ids()).toEqual(['SS-A','SS-C','SS-B']);
 sortBy(table,'Submitted');
 expect(ids()).toEqual(['SS-C','SS-B','SS-A']);
 sortBy(table,'Status');
 expect(ids()).toEqual(['SS-B','SS-A','SS-C']);
 expect(within(table).queryByRole('button',{name:'Director action'})).toBeNull();
});
