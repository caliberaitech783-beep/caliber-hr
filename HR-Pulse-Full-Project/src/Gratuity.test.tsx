import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import Gratuity from './Gratuity';
import {gratuityNote} from './PayrollProcessing';
import {claimPaper,formFPaper,formLPaper} from './gratuityPapers';
import {api} from './api';

/* Payroll Management › Gratuity (owner, 23 Dec 2026): who is eligible, the claim form, Form F and the register. */
vi.mock('./api',()=>({api:vi.fn()}));
const route={officeHr:['officehr'],rhr:['viratsingh'],directors:['mohitchadda']};
const claim=(extra:object={})=>({id:'c1',no:'GRT/26-27/0002',employeeId:'CMLL7733',name:'Anil Bawane',site:'Majri OB',department:'Production',designation:'Supervisor',scheme:'Site Staff',
 joiningDate:'2019-06-01',lastDay:'2026-11-20',reason:'Termination for misconduct',breakDays:0,basic:35750,basicWorked:35750,basicNote:'A-Basic: wage rate ₹1,375 × 26',basicReason:'',years:7,
 service:'7 y 5 m 20 d',worked:144375,amount:0,toCheck:false,forfeited:true,payee:'The employee',remarks:'',status:'DIRECTOR',statusText:'Waiting for Director',canDecide:true,late:false,
 addedBy:'officehr',addedAt:'2026-12-20T05:00:00Z',sentAt:'2026-12-20T05:00:00Z',paidOn:'',paidRef:'',paidBy:'',cancelledBy:'',cancelReason:'',
 approval:{route,raisedBy:'officehr',trail:[{step:'OFFICE_HR',action:'Raised by Office HR',by:'officehr',at:'2026-12-20T05:00:00Z'},{step:'RHR',action:'Approved',by:'viratsingh',at:'2026-12-21T07:30:00Z',remark:''}]},...extra});
const line=(extra:object)=>({employeeId:'CMLL6012',name:'Prakash Meshram',designation:'Tipper Driver',department:'Driver',status:'LEFT',left:true,leavingDate:'2026-11-15',joiningDate:'2012-08-06',
 joiningWritten:'',scheme:'HPC (Daily rate) · Skill C',basic:36634,service:'14 y 3 m 10 d',years:14,position:'ELIGIBLE',eligibleFrom:'2017-08-06',amount:295890,nominated:false,claim:null,...extra});
const person={employeeId:'CMLL6012',name:'Prakash Meshram',site:'Majri OB',department:'Driver',designation:'Tipper Driver',status:'LEFT',left:true,leavingDate:'2026-11-15',joiningDate:'2012-08-06',
 joiningWritten:'',scheme:'HPC (Daily rate) · Skill C',basic:36634,basicNote:'BASIC ₹1,409 a day × 26 (Salary Head Master)',bank:'SBI · XXXX4471',previousId:''};
let posts:Record<string,unknown>[]=[],claims=[claim()],nomination:object|null=null;
beforeEach(()=>{posts=[];claims=[claim()];nomination=null;vi.mocked(api).mockImplementation(async(_g,path,method,body)=>{
 if(path==='gratuity'&&method==='POST'){const b=body as Record<string,unknown>;posts.push(b);
  if(b.action==='claim')return {saved:true,no:'GRT/26-27/0003',name:'Prakash Meshram',statusText:'Waiting for Office HR',amount:295890,waitingFor:'Office HR',approvers:['officehr']};
  if(b.action==='nomination'){nomination={nominees:b.nominees,witness1:'',witness2:'',nominatedOn:'2026-12-23',savedBy:'sitehr',savedAt:'2026-12-23T06:00:00Z',version:1};return {saved:true,name:'Prakash Meshram',employeeId:'CMLL6012',nominees:1};}
  if(b.action==='approve'){claims=[claim({status:'APPROVED',statusText:'Approved, to be paid',amount:50000,canDecide:false})];return {decided:true,statusText:'Approved, to be paid',amount:50000};}
  return {ok:true};}
 if(path==='gratuity')return {today:'2026-12-23',approverOnly:false,lateDays:20,sites:[{id:'s1',name:'Majri OB'}],claims};
 if(path.startsWith('gratuity?view=site'))return {people:[line({}),line({employeeId:'CMLL18165',name:'Santosh Uike',status:'ACTIVE',left:false,leavingDate:'',joiningDate:'2022-03-20',years:5,service:'4 y 9 m 4 d',position:'CHECK',amount:0,basic:0}),
   line({employeeId:'CMLL21379',name:'Rohit Pendor',status:'ACTIVE',left:false,leavingDate:'',joiningDate:'2025-04-14',years:2,service:'1 y 8 m 10 d',position:'NOT_YET',eligibleFrom:'2030-04-14',amount:0,nominated:true})]};
 if(path.startsWith('gratuity?view=person'))return {today:'2026-12-23',person,nomination,offered:[{name:'Sunita Meshram',relation:'Wife',dob:'',address:'',share:100}],claim:null};
 throw new Error('unexpected '+path);});});

it('lists who is eligible at the site, with the position and what is payable today',async()=>{
 render(<Gratuity grant="g" actor="sitehr"/>);
 const list=await screen.findByRole('region',{name:'Gratuity position of the employees'});
 expect(within(list).getByText('Prakash Meshram')).toBeInTheDocument();
 expect(within(list).getByText('₹2,95,890')).toBeInTheDocument();
 expect(within(list).getByText('To check: 4 y 240 d+')).toBeInTheDocument();
 expect(within(list).getByText('Not yet 5 years')).toBeInTheDocument();
 expect(within(list).getByText('from 14-04-2030')).toBeInTheDocument();
 // The figures on top: 3 employees, 1 completed 5 years, 1 to check, 1 working person with no nomination.
 const figures=screen.getByLabelText('Gratuity figures');
 expect(within(figures).getByText('Nomination missing').nextSibling).toHaveTextContent('1');
 fireEvent.click(screen.getByRole('button',{name:'To check'}));
 expect(within(list).queryByText('Prakash Meshram')).not.toBeInTheDocument();
 expect(within(list).getByText('Santosh Uike')).toBeInTheDocument();
});

it('the claim form fetches the employee, works the gratuity out while typing and sends it for approval',async()=>{
 render(<Gratuity grant="g" actor="sitehr"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Gratuity claim of Prakash Meshram'}));
 const form=await screen.findByRole('form',{name:'Gratuity claim form'});
 expect(screen.getByDisplayValue('SBI · XXXX4471')).toBeInTheDocument();
 const calc=within(form).getByLabelText('Gratuity calculation');
 expect(calc).toHaveTextContent('06-08-2012 to 15-11-2026 = 14 y 3 m 10 d → 14 completed years');
 expect(calc).toHaveTextContent('₹36,634 × 15 ÷ 26 × 14 = ₹2,95,890');
 // Another Basic asks why; misconduct shows ₹0 payable.
 fireEvent.change(within(form).getByLabelText('Last drawn Basic'),{target:{value:'40000'}});
 expect(within(form).getByLabelText('Why this Basic')).toBeRequired();
 fireEvent.change(within(form).getByLabelText('Last drawn Basic'),{target:{value:'36634'}});
 fireEvent.change(within(form).getByLabelText('Reason for leaving'),{target:{value:'Absconded'}});
 expect(calc).toHaveTextContent('Gratuity payable: ₹0');
 expect(calc).toHaveTextContent('worked out ₹2,95,890');
 fireEvent.change(within(form).getByLabelText('Reason for leaving'),{target:{value:'Retirement / superannuation'}});
 fireEvent.click(within(form).getByRole('button',{name:/Save & send for approval/}));
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'claim',employeeId:'CMLL6012',lastDay:'2026-11-15',reason:'Retirement / superannuation',basic:36634,payee:'The employee',send:true}));
 expect(await screen.findByText(/GRT\/26-27\/0003 of Prakash Meshram \(₹2,95,890\) is sent to Office HR: officehr/)).toBeInTheDocument();
});

it('Form F offers the family on record and is not saved until the shares add up to 100%',async()=>{
 render(<Gratuity grant="g" actor="sitehr"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Form F of Prakash Meshram'}));
 const form=await screen.findByRole('form',{name:'Nomination form'});
 expect(within(form).getByLabelText('Nominee 1 name')).toHaveValue('Sunita Meshram');
 fireEvent.change(within(form).getByLabelText('Nominee 1 share'),{target:{value:'60'}});
 expect(within(form).getByText(/add up to 60%/)).toBeInTheDocument();
 expect(within(form).getByRole('button',{name:'Save nomination'})).toBeDisabled();
 fireEvent.change(within(form).getByLabelText('Nominee 1 share'),{target:{value:'100'}});
 fireEvent.click(within(form).getByRole('button',{name:'Save nomination'}));
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'nomination',employeeId:'CMLL6012',nominees:[{name:'Sunita Meshram',relation:'Wife',share:100}]}));
 expect(await screen.findByText(/Form F of Prakash Meshram \(CMLL6012\) is saved/)).toBeInTheDocument();
});

it('the register: a Director releases a part of a forfeited gratuity only with a remark',async()=>{
 render(<Gratuity grant="g" actor="mohitchadda"/>);
 fireEvent.click(await screen.findByRole('button',{name:/4 · Gratuity register \(1 for you\)/}));
 const register=screen.getByRole('region',{name:'Gratuity register'});
 expect(within(register).getByText('Forfeited: Director to decide')).toBeInTheDocument();
 expect(within(register).getByText('Director: mohitchadda')).toBeInTheDocument();
 fireEvent.click(within(register).getByRole('button',{name:'Open claim GRT/26-27/0002'}));
 const panel=screen.getByRole('dialog',{name:'Gratuity claim GRT/26-27/0002'});
 expect(within(panel).getByLabelText('Approval steps')).toHaveTextContent('RHR: Approved by viratsingh');
 expect(within(panel).getByRole('button',{name:'Confirm forfeiture'})).toBeEnabled();
 fireEvent.change(within(panel).getByLabelText('Release amount'),{target:{value:'50000'}});
 expect(within(panel).getByRole('button',{name:'Approve'})).toBeDisabled();
 fireEvent.change(within(panel).getByLabelText('Remark'),{target:{value:'Seven clean years before this'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Approve'}));
 await waitFor(()=>expect(posts[0]).toEqual({id:'c1',action:'approve',remark:'Seven clean years before this',release:50000}));
 expect(await screen.findByText(/Claim GRT\/26-27\/0002: Approved, to be paid · ₹50,000/)).toBeInTheDocument();
 // Approved: it can be recorded as paid, and the payment notice printed.
 expect(await within(panel).findByRole('button',{name:'Record as paid'})).toBeDisabled();
 expect(within(panel).getByRole('button',{name:'Print payment notice (Form L)'})).toBeInTheDocument();
});

it('the papers carry the calculation and never a script from a typed name',()=>{
 const paper=claimPaper(claim({name:'<script>x</script>'}) as never);
 expect(paper).toContain('&lt;script&gt;');
 expect(paper).not.toContain('<script>');
 expect(paper).toContain('Rs. 35,750 × 15 ÷ 26 × 7 = Rs. 1,44,375');
 expect(formLPaper(claim({status:'APPROVED',amount:50000}) as never)).toContain('FORM &#39;L&#39;');
 expect(formFPaper(person,{nominees:[{name:'Sunita Meshram',relation:'Wife',dob:'1984-03-11',address:'Majri',share:100}],witness1:'A',witness2:'B',nominatedOn:'2026-12-23',savedBy:'sitehr',savedAt:'2026-12-23T06:00:00Z',version:1}))
  .toMatch(/FORM &#39;F&#39;[\s\S]*Sunita Meshram[\s\S]*11-03-1984[\s\S]*100%/);
});

it('Full & final settlement says where its Gratuity comes from',()=>{
 expect(gratuityNote(null)).toMatch(/no claim on record/);
 expect(gratuityNote({no:'GRT/26-27/0001',status:'APPROVED',statusText:'Approved, to be paid',amount:295890})).toMatch(/₹2,95,890 from approved claim GRT\/26-27\/0001/);
 expect(gratuityNote({no:'GRT/26-27/0001',status:'RHR',statusText:'Waiting for RHR',amount:295890})).toMatch(/is waiting for rhr, so it stays 0/);
});

it('tab 5 shows the settlement form for all employee types in a frame, and says it is kept in this browser only',async()=>{
 render(<Gratuity grant="g" actor="sitehr"/>);
 fireEvent.click(await screen.findByRole('button',{name:'5 · Settlement form (all employee types)'}));
 expect(screen.getByTitle('Gratuity settlement form')).toHaveAttribute('src','./gratuity-settlement-form.html');
 expect(screen.getByText(/kept in this browser only/)).toBeInTheDocument();
});
