import {it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import AdditionApprovalPopup,{myTurn,type AdditionApproval} from './AdditionApprovalPopup';
import {api} from './api';
vi.mock('./api',()=>({api:vi.fn()}));
const steps=[{stage:1,label:'Project Manager',approvers:['pm']},{stage:2,label:'Office HR — either one',approvers:['ohr']},{stage:2,label:'HR Manager — either one',approvers:['vinodpinjarkar']},{stage:2,label:'Final approval — any one',approvers:['mohitchadda','manishchadda','rahulchadda']}];
const row:AdditionApproval={id:'a1',code:'EMP-9',name:'Ravi Kumar',kind:'employees',state:'PENDING',stage:2,version:3,approvers:[],requested_by:'sitehr',approval_steps:steps,data:{siteId:'NCL-DUDE · Dudhichua OB East'}};
beforeEach(()=>{sessionStorage.clear();vi.mocked(api).mockReset();});

it('only the approver of the current step sees the request',()=>{
 expect(myTurn(row,'vinodpinjarkar')).toBe(true);
 expect(myTurn(row,'ohr')).toBe(false);
 expect(myTurn({...row,kind:'leaveRequests'},'vinodpinjarkar')).toBe(false);
 expect(myTurn({...row,state:'APPROVED'},'vinodpinjarkar')).toBe(false);
});

it('pops up for Regional HR, approves and passes it to the Directors',async()=>{
 vi.mocked(api).mockImplementation(async(_g,path)=>path==='approvals'?[row]:path==='telegram/addition-bot'?{connected:false,configured:true,botUsername:'NagpurEmployeeAdditionBot'}:{state:'PENDING'});
 render(<AdditionApprovalPopup grant="g" actor="vinodpinjarkar"/>);
 expect(await screen.findByRole('dialog')).toBeTruthy();
 expect(screen.getByText(/Step 3 of 4:/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:/Get these on Telegram/})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'✅ Approve'}));
 await waitFor(()=>expect(api).toHaveBeenCalledWith('g','approvals/a1/decision','POST',{version:3,decision:'APPROVED',comments:''}));
 expect(await screen.findByText(/sent to Directors \(final\)/)).toBeTruthy();
});

it('needs a reason before rejecting',async()=>{
 vi.mocked(api).mockImplementation(async(_g,path)=>path==='approvals'?[row]:{connected:true,configured:true,botUsername:'b'});
 render(<AdditionApprovalPopup grant="g" actor="vinodpinjarkar"/>);
 await screen.findByRole('dialog');
 fireEvent.click(screen.getByRole('button',{name:'❌ Reject'}));
 fireEvent.change(screen.getByLabelText('Reason for rejecting'),{target:{value:'Wrong documents'}});
 fireEvent.click(screen.getByRole('button',{name:'❌ Reject'}));
 await waitFor(()=>expect(api).toHaveBeenCalledWith('g','approvals/a1/decision','POST',{version:3,decision:'REJECTED',comments:'Wrong documents'}));
});

it('shows nothing to someone with no approval waiting',async()=>{
 vi.mocked(api).mockResolvedValue([row]);
 const {container}=render(<AdditionApprovalPopup grant="g" actor="pm"/>);
 await waitFor(()=>expect(api).toHaveBeenCalled());
 expect(container.innerHTML).toBe('');
});

/* Owner, 5 Dec 2026: "Sometimes when I enter the OTP, it prints the wrong OTP." A box must hold only what was typed for
   that employee, and an OTP that no longer works (a new one was sent, it was refused, the pop-up was closed) is taken out. */
const otpSteps=[...steps.slice(0,3),{stage:4,label:'Directors — approve by OTP, any one',approvers:['mohitchadda','manishchadda','rahulchadda'],otp:true,otpBy:['vinodpinjarkar']}];
const amit:AdditionApproval={...row,id:'a1',code:'CMLL22536',name:'Amit Kumar',stage:3,approval_steps:otpSteps};
const sumit:AdditionApproval={...row,id:'a2',code:'CMLL22532',name:'Sumit Kumar Jha',stage:3,approval_steps:otpSteps};
const boxes=()=>screen.getAllByLabelText('OTP from a Director') as HTMLInputElement[];
const resends=(id:string)=>vi.mocked(api).mock.calls.filter(call=>call[1]===`approvals/${id}/otp`).length;

it('each OTP box holds only its own employee\'s number, and Resend OTP empties that employee\'s box',async()=>{
 vi.mocked(api).mockImplementation(async(_g,path)=>path==='approvals'?[amit,sumit]:{sentTo:['mohitchadda']});
 render(<AdditionApprovalPopup grant="g" actor="vinodpinjarkar"/>);
 await screen.findByRole('dialog');
 fireEvent.change(boxes()[1],{target:{value:'209415'}});
 expect(boxes().map(box=>box.value)).toEqual(['','209415']);
 expect(boxes().map(box=>box.name)).toEqual(['director-otp-a1','director-otp-a2']);
 expect(boxes().every(box=>box.getAttribute('autocomplete')==='off')).toBe(true);
 expect(screen.getByText('Sumit Kumar Jha (CMLL22532)')).toBeTruthy();
 fireEvent.click(screen.getAllByRole('button',{name:'Resend OTP'})[1]);
 expect(await screen.findByText(/Sumit Kumar Jha: new OTP sent to the Directors \(mohitchadda\)\. The earlier OTP no longer works\./)).toBeTruthy();
 await waitFor(()=>expect(boxes().map(box=>box.value)).toEqual(['','']));
 fireEvent.change(boxes()[0],{target:{value:'160712'}});
 fireEvent.click(screen.getAllByRole('button',{name:'Resend OTP'})[1]);
 await waitFor(()=>expect(resends('a2')).toBe(2));
 await waitFor(()=>expect(screen.getAllByRole('button',{name:'Resend OTP'})[0]).toHaveProperty('disabled',false));
 expect(boxes().map(box=>box.value)).toEqual(['160712','']);
});

it('a refused OTP is taken out of the box; when one employee is done the other box keeps its own number; closing empties them',async()=>{
 let list=[amit,sumit],wrong=true;
 vi.mocked(api).mockImplementation(async(_g,path)=>{
  if(path==='approvals')return list;
  if(path==='approvals/a1/otp-verify'){if(wrong){wrong=false;throw new Error('Wrong OTP (4 attempts left).');}list=[sumit];return {status:'APPROVED'};}
  return {};});
 render(<AdditionApprovalPopup grant="g" actor="vinodpinjarkar"/>);
 await screen.findByRole('dialog');
 fireEvent.change(boxes()[0],{target:{value:'111111'}});
 fireEvent.change(boxes()[1],{target:{value:'292625'}});
 fireEvent.click(screen.getAllByRole('button',{name:'Enter OTP'})[0]);
 expect((await screen.findByRole('alert')).textContent).toBe('Amit Kumar: Wrong OTP (4 attempts left).');
 expect(boxes().map(box=>box.value)).toEqual(['','292625']);
 fireEvent.change(boxes()[0],{target:{value:'160712'}});
 fireEvent.click(screen.getAllByRole('button',{name:'Enter OTP'})[0]);
 expect(await screen.findByText(/Amit Kumar: Directors' OTP accepted, employee is now Active\./)).toBeTruthy();
 await waitFor(()=>expect(boxes().map(box=>box.value)).toEqual(['292625']));
 expect(vi.mocked(api).mock.calls.filter(call=>call[1]==='approvals/a1/otp-verify').map(call=>call[3])).toEqual([{otp:'111111'},{otp:'160712'}]);
 fireEvent.click(screen.getByRole('button',{name:'Later'}));
 fireEvent.click(await screen.findByRole('button',{name:/1 employee addition waiting for you/}));
 expect(boxes().map(box=>box.value)).toEqual(['']);
});
