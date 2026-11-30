import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {utils,write} from 'xlsx';
import Rectification from './Rectification';
import {parseManualRows} from './manualAttendanceSheet';

const downloadExcel=vi.hoisted(()=>vi.fn(async()=>{}));
vi.mock('./excelFiles',()=>({excelAccept:'.xlsx,.xls',downloadExcel}));

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const month=new Date(Date.now()+330*60_000).toISOString().slice(0,8),D=month+'01',shown=D.split('-').reverse().join('-');
const day=(extra:object)=>({date:D,bio:'P',tone:'',minutes:480,calc:[],punches:[],manual:'P',kind:'ok',remark:'',editable:false,locked:false,correctedBy:'',final:'P',...extra});
const person=(key:string,name:string,designation:string,extra:object)=>({key,biometricId:key,code:'E'+key,name,designation,department:'',inExcel:true,days:[day(extra)]});
const people=[person('1001','Employee A','Operator clerk',{}),person('1002','Employee B','Supervisor',{bio:'MP',kind:'missing',remark:'Missing punch',editable:true,final:'MP',punches:['09:00 AM In']}),
 person('1003','Employee C','Store keeper',{bio:'A',kind:'none',remark:'Marked red, no edit',final:'A'})];

function server(){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];let uploaded=false,locked=false;
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  const locks=locked?[{day:D,by:'hr',at:'2026-11-29T05:00:00Z'}]:[];
  if(url.includes('/lookups'))return Response.json([{id:'s1',kind:'sites',code:'MJ',name:'Majri OC'}]);
  if(url.endsWith('rectification/manual')){uploaded=true;return Response.json({employees:3,days:3,duplicates:[]});}
  if(url.endsWith('rectification/edit'))return Response.json({});
  if(url.endsWith('rectification/lock')){locked=true;return Response.json({locked:[D],employees:3});}
  if(url.includes('dat/rectification?'))return Response.json({site:'Majri OC',from:D,to:D,dates:[D],locks,manualMissing:[],manual:uploaded?{fileName:'manual.xlsx',uploadedBy:'hr',uploadedAt:'2026-11-29T04:00:00Z'}:null,
   people:uploaded?people.map(p=>({...p,days:p.days.map(d=>({...d,locked,editable:d.editable&&!locked}))})):[]});
  if(url.includes('dat/final?'))return Response.json({site:'Majri OC',from:D,to:D,dates:[D],locks,people:[
   {key:'1002',code:'E1002',name:'Employee B',designation:'Supervisor',department:'',days:[{date:D,code:'P*',bio:'MP',manual:'P',minutes:0,remark:'Out not pressed'}],totals:{present:1,leave:0,od:0,ph:0,wo:0,absent:0,check:0}},
   {key:'1003',code:'E1003',name:'Employee C',designation:'Store keeper',department:'',days:[{date:D,code:'MP',bio:'MP',manual:'A',minutes:0,remark:''}],totals:{present:0,leave:0,od:0,ph:0,wo:0,absent:1,check:0}}]});
  return Response.json({});
 }));
 return calls;
}
const excel=()=>{const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([['MAJRI SITE'],['SL. No','FORM A NO','EMPLOYEE ID',"EMPLOYEE'S NAME",'DESIGNATION',shown,'Present Day'],[1,1,'E1002','Employee B','Supervisor','P',1],[2,2,'E1003','Employee C','Store keeper','P',1]]),'MUSTER');
 return new File([write(book,{type:'array',bookType:'xlsx'})],'manual.xlsx');};

it('uploads the manual Excel, shows the mismatches, edits only the missing punch, then locks',async()=>{
 const calls=server(),{rerender}=render(<Rectification grant={grant} view="rectify"/>);
 fireEvent.change(await screen.findByLabelText('Site'),{target:{value:'Majri OC'}});
 expect(await screen.findByText(/Upload the manual attendance Excel of Majri OC/)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Manual attendance Excel file'),{target:{files:[excel()]}});
 const table=await screen.findByRole('table',{name:'Bio vs manual attendance'});
 expect(calls.find(c=>c.url.endsWith('rectification/manual'))!.body!.people).toEqual([
  {id:'E1002',aForm:'1',name:'Employee B',designation:'Supervisor',marks:{[D]:'P'}},{id:'E1003',aForm:'2',name:'Employee C',designation:'Store keeper',marks:{[D]:'P'}}]);
 // Mismatches only at first: the day that is the same in both is under "Same in both".
 expect(within(table).queryByText('Employee A')).toBeNull();
 expect(within(table).getByText('Missing')).toBeTruthy();
 expect(within(table).getByText('MP').className).toContain('rect-orange');
 expect(within(table).getByText('Marked red, no edit')).toBeTruthy();
 expect(within(table).getAllByRole('button').map(b=>b.getAttribute('aria-label'))).toEqual([`Edit Employee B ${shown}`]);
 fireEvent.click(screen.getByRole('button',{name:'Export Excel'}));
 expect(downloadExcel).toHaveBeenCalledWith(expect.stringMatching(/^rectification-majri-oc-.*\.xlsx$/),
  ['Employee ID','Name','Designation','Date','Bio Att','Manual Att','Remark'],[
   {'Employee ID':'E1002',Name:'Employee B',Designation:'Supervisor',Date:shown,'Bio Att':'MP','Manual Att':'P',Remark:'Missing punch'},
   {'Employee ID':'E1003',Name:'Employee C',Designation:'Store keeper',Date:shown,'Bio Att':'Missing','Manual Att':'P',Remark:'Marked red, no edit'}]);
 await waitFor(()=>expect(screen.getByRole('button',{name:'Export Excel'})).toBeEnabled());
 fireEvent.click(within(table).getByRole('button'));
 const save=within(table).getByRole('button',{name:'Save'}) as HTMLButtonElement;
 expect(save.disabled).toBe(true);
 fireEvent.change(within(table).getByLabelText('Correction remark'),{target:{value:'Out not pressed'}});
 fireEvent.click(save);
 expect(await within(table).findByText('P*')).toBeTruthy();
 expect(calls.find(c=>c.url.endsWith('rectification/edit'))!.body).toEqual({site:'Majri OC',biometricId:'1002',date:D,to:'P',remark:'Out not pressed'});
 fireEvent.click(screen.getByRole('button',{name:'Lock attendance'}));
 expect(calls.some(c=>c.url.endsWith('rectification/lock'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Yes, lock attendance'}));
 expect(await screen.findByText(/Locked by hr/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:/^Edit /})).toBeNull();
 expect((screen.getByRole('button',{name:'Upload Excel file'}) as HTMLButtonElement).disabled).toBe(true);
 // Final Report keeps the site and dates.
 rerender(<Rectification grant={grant} view="final"/>);
 const report=await screen.findByRole('table',{name:'Final report'});
 expect(within(report).getByText('P').className).toContain('rect-plain');
 expect(within(report).getByText('A').className).toContain('rect-red');
 expect(within(report).queryByText('P*')).toBeNull();
 expect(within(report).queryByText('MP')).toBeNull();
 expect(within(report).queryByText('DO / HM')).toBeNull();
 expect(screen.getByText(/^Locked: /)).toBeTruthy();
});

it('reads Excel date serials and day-number headings, and refuses a sheet without the dates',()=>{
 const head=['EMPLOYEE ID','NAME','DESIGNATION'];
 expect(parseManualRows([[...head,46327,46328],['CMPL1','A','X','p','A']],'2026-11-01','2026-11-30').people[0].marks).toEqual({'2026-11-01':'P','2026-11-02':'A'});
 expect(parseManualRows([[...head,1,2],['CMPL1','A','X','P','']],'2026-11-01','2026-11-30').people[0].marks).toEqual({'2026-11-01':'P'});
 expect(()=>parseManualRows([[...head,1,2],['CMPL1','A','X','P','']],'2026-10-28','2026-11-02')).toThrow(/in one month/);
 expect(()=>parseManualRows([[...head,46327],['CMPL1','A','X','P']],'2026-12-01','2026-12-02')).toThrow(/no date between 01-12-2026/);
 expect(()=>parseManualRows([['a','b']],'2026-11-01','2026-11-02')).toThrow(/no EMPLOYEE ID column/);
});
