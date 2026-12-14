import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import SalaryHold,{salaryHoldRole} from './SalaryHold';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const GRANT='a'.repeat(43);
const line=(number:string,name:string,toPay:number,hold:object|null=null)=>({employeeId:'CMPL'+number,number,name,designation:'',payableDays:30,gross:toPay+5000,deductions:6000,net:toPay-1000,exGratia:1000,toPay,bankProblem:'',hold});
const sheet=(status:string,stage:string,rows:ReturnType<typeof line>[],can:object)=>({site:'Majri OB',month:'2026-11',monthLabel:'November 2026',scheme:'FIX',schemeLabel:'Non-HPC',
 run:{calcNo:'SC-0014',status,stage,turn:'',savedBy:'Site HR',approvedBy:''},rows,trail:[{at:'2026-12-01T05:00:00Z',action:'saved',calcNo:'SC-0014',role:'',by:'Site HR',employeeId:'',name:'',remark:''}],stale:'',sentBack:null,
 summary:{employees:rows.length,onHold:rows.filter(r=>r.hold).length,holdAmount:rows.filter(r=>r.hold).reduce((s,r)=>s+r.toPay,0),passing:rows.filter(r=>!r.hold).length,passAmount:rows.filter(r=>!r.hold).reduce((s,r)=>s+r.toPay,0)},
 can:{hold:false,pass:false,approve:false,release:false,...can}});
const list={sheets:[{site:'Majri OB',scheme:'FIX',schemeLabel:'Non-HPC',calcNo:'SC-0014',status:'saved',stage:'With RHR for review',employees:2,toPay:57360,onHold:0}]};

it('knows the six named logins',()=>{
 expect(['vinodpinjarkar','ViratSingh','rohitkarade','mohitchadda','manishchadda','RAHULCHADDA','site.hr'].map(salaryHoldRole)).toEqual(['RHR','RHR','RHR','Director','Director','Director','']);
});

it('RHR holds one salary with a remark, then saves and passes the rest',async()=>{
 const posts:{path:string;body:Record<string,unknown>}[]=[];let held=false;
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  const path=String(url).split('/api/')[1];
  if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push({path,body});if(path==='salary-hold/hold')held=true;return Response.json({ok:true});}
  if(path.startsWith('salary-hold/sheets'))return Response.json(list);
  return Response.json(sheet('saved','With RHR for review',[line('2101','Ganesh Thakre',29820),line('2102','Sunil Pawar',27540,held?{id:1,remark:'Attendance query',role:'RHR',by:'Vinod Pinjarkar',at:'2026-12-01T06:00:00Z',fixed:false,mine:true,auto:false}:null)],{hold:true,pass:true}));
 }));
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<SalaryHold grant={GRANT} actor="vinodpinjarkar"/>);
 const table=within(await screen.findByRole('region',{name:'Employee-wise salary sheet'}));
 expect(await table.findByText('Sunil Pawar')).toBeInTheDocument();
 expect(screen.getByText('PAYROLL MANAGEMENT · RHR REVIEW')).toBeInTheDocument();
 fireEvent.click(table.getByRole('button',{name:'Hold the salary of Sunil Pawar'}));
 const form=within(screen.getByRole('form',{name:'Hold the salary of Sunil Pawar'}));
 expect(form.getByRole('button',{name:/Hold salary/})).toBeDisabled();
 fireEvent.click(form.getByRole('button',{name:'Attendance query'}));
 fireEvent.click(form.getByRole('button',{name:/Hold salary/}));
 await waitFor(()=>expect(posts[0]).toEqual({path:'salary-hold/hold',body:{site:'Majri OB',month:expect.any(String),scheme:'FIX',calcNo:'SC-0014',number:'2102',remark:'Attendance query'}}));
 expect(await table.findByText('Attendance query')).toBeInTheDocument();
 expect(table.getByRole('button',{name:'Undo'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Save and pass 1/}));
 await waitFor(()=>expect(posts[1].path).toBe('salary-hold/pass'));
 expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Save and pass 1 salaries \(₹29,820\) to the Directors\? 1 stay on hold/));
});

it('a Director releases a hold with the OTP from the CALIBER HR bot and approves; RHR sees no Release',async()=>{
 const posts:{path:string;body:Record<string,unknown>}[]=[];
 const held={id:1,remark:'Attendance query',role:'RHR',by:'Vinod Pinjarkar',at:'2026-12-01T06:00:00Z',fixed:true,mine:false,auto:false};
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  const path=String(url).split('/api/')[1];
  if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push({path,body});
   if(path==='salary-hold/otp')return Response.json({request:{id:'0f0e',number:'2102',name:'Sunil Pawar'},sentTo:['mohitchadda','manishchadda','rahulchadda']});return Response.json({ok:true});}
  if(path.startsWith('salary-hold/sheets'))return Response.json({sheets:[{...list.sheets[0],status:'rhr_passed',stage:'With the Director for approval',onHold:1}]});
  return Response.json(sheet('rhr_passed','With the Director for approval',[line('2101','Ganesh Thakre',29820),line('2102','Sunil Pawar',27540,held)],{hold:true,approve:true,release:true}));
 }));
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<SalaryHold grant={GRANT} actor="mohitchadda"/>);
 const table=within(await screen.findByRole('region',{name:'Employee-wise salary sheet'}));
 fireEvent.click(await table.findByRole('button',{name:'Release the salary of Sunil Pawar'}));
 const form=within(await screen.findByRole('form',{name:'Release the salary of Sunil Pawar'}));
 expect(screen.getByRole('status')).toHaveTextContent('OTP sent on the CALIBER HR bot to mohitchadda, manishchadda, rahulchadda');
 // 7 Dec 2026: the box says till when the OTP is valid and what the release pays, and can send the OTP again.
 expect(form.getByText(/valid 10 minutes, till /)).toBeTruthy();
 expect(form.getByRole('note')).toHaveTextContent('If released: ₹27,540 goes for payment · held for: Attendance query');
 expect(form.getByRole('button',{name:'Send the OTP again'})).toBeTruthy();
 fireEvent.change(form.getByLabelText('OTP *'),{target:{value:'49a3817'}});
 expect(form.getByLabelText('OTP *')).toHaveValue('493817');
 fireEvent.click(form.getByRole('button',{name:/Release/}));
 await waitFor(()=>expect(posts.map(p=>p.path)).toEqual(['salary-hold/otp','salary-hold/otp-verify']));
 expect(posts[1].body).toMatchObject({id:'0f0e',otp:'493817'});
 // The box leaves at once and the result stands where it was.
 expect(await screen.findByText(/Sunil Pawar's salary is released: ₹27,540 goes for payment with the rest./)).toBeTruthy();
 expect(screen.queryByRole('form',{name:'Release the salary of Sunil Pawar'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/Approve 1/}));
 await waitFor(()=>expect(posts[2].path).toBe('salary-hold/approve'));
});

it('anyone else is told the page is not theirs',()=>{
 vi.stubGlobal('fetch',vi.fn());
 render(<SalaryHold grant={GRANT} actor="site.hr"/>);
 expect(screen.getByRole('alert')).toHaveTextContent('only for the RHR and Director logins');
 expect(fetch).not.toHaveBeenCalled();
});
