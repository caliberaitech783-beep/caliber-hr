import {it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import AdditionApprovalPopup,{myTurn,type AdditionApproval} from './AdditionApprovalPopup';
import type {WaitingTrial} from './approvalLines';
import {api} from './api';
vi.mock('./api',()=>({api:vi.fn()}));
const directors=['mohitchadda','manishchadda','rahulchadda'];
const steps=[{stage:1,label:'Project Manager',approvers:['pm']},{stage:2,label:'Office HR — either one',approvers:['ohr']},{stage:2,label:'HR Manager — either one',approvers:['vinodpinjarkar']},{stage:2,label:'Final approval — any one',approvers:directors}];
const row:AdditionApproval={id:'a1',code:'EMP-9',name:'Ravi Kumar',kind:'employees',state:'PENDING',stage:2,version:3,approvers:[],requested_by:'sitehr',approval_steps:steps,created_at:new Date().toISOString(),
 data:{siteId:'NCL-DUDE · Dudhichua OB East',officeData:{'Department *':'Mining','Designation *':'Helper','Reference Name':'Mahesh Tiwari','Reference Type':'Supervisor','Mobile *':'9000000000','Aadhaar (masked display)':'card.pdf'}}};
const second:AdditionApproval={...row,id:'a2',code:'EMP-10',name:'Imran Sheikh',version:5,data:{siteId:'WCL-MAJRI · Majri OB',officeData:{'Department *':'Maintenance','Designation *':'Mechanic','Reference Name':'Prakash'}}};
const otpSteps=[...steps.slice(0,3),{stage:4,label:'Directors — approve by OTP, any one',approvers:directors,otp:true,otpBy:['vinodpinjarkar']}];
const amit:AdditionApproval={...row,id:'b1',code:'CMLL22536',name:'Amit Kumar',stage:3,approval_steps:otpSteps};
const sumit:AdditionApproval={...row,id:'b2',code:'CMLL22532',name:'Sumit Kumar Jha',stage:3,approval_steps:otpSteps};
const trial=(formNo:string,name:string,role:WaitingTrial['role'],trainers?:string[]):WaitingTrial=>({formNo,role,site:'Sasti OB',department:'Driver',batchId:'B1',fields:{'Name of candidate':name,'Post applied for':'Driver','Referred by':'Santosh'},docs:{dl:'Yes'},since:new Date(Date.now()-4*86400_000).toISOString(),sentBy:'Site HR',trainers});

type Reply=unknown|((body:any)=>unknown);
function serve(replies:Record<string,Reply>){vi.mocked(api).mockImplementation(async(_grant,path,_method,body)=>{const reply=replies[path];if(reply===undefined)return {};return typeof reply==='function'?(reply as (body:unknown)=>unknown)(body):reply;});}
const calls=(path:string)=>vi.mocked(api).mock.calls.filter(call=>call[1]===path).map(call=>call[3]);
const click=(name:string|RegExp)=>fireEvent.click(screen.getByRole('button',{name}));
const box=()=>screen.getByLabelText('OTP from a Director') as HTMLInputElement;
const rhr=<AdditionApprovalPopup grant="g" actor="vinodpinjarkar"/>;
beforeEach(()=>{sessionStorage.clear();vi.mocked(api).mockReset();});

it('only the approver of the current step sees the request',()=>{
 expect(myTurn(row,'vinodpinjarkar')).toBe(true);
 expect(myTurn(row,'ohr')).toBe(false);
 expect(myTurn({...row,kind:'leaveRequests'},'vinodpinjarkar')).toBe(false);
 expect(myTurn({...row,state:'APPROVED'},'vinodpinjarkar')).toBe(false);
});

it('each line shows name, department, designation and reference, with the tick box first',async()=>{
 serve({approvals:[row,second]});render(rhr);
 const line=(await screen.findByRole('button',{name:'Ravi Kumar'})).closest('tr')!;
 expect(line.cells[0].querySelector('input[type=checkbox]')).toBeTruthy();
 expect(line.textContent).toMatch(/Ravi Kumar.*EMP-9.*Mining.*Helper.*Mahesh Tiwari.*Supervisor.*Dudhichua OB East.*Sent by sitehr/);
 expect(screen.getAllByText('Step 4 of 5: Regional HR')).toHaveLength(2);
 expect(document.querySelector('.apv header, .apv aside, .apv nav')).toBeNull();   /* the app colours these purple */
 click('View Ravi Kumar');
 const panel=screen.getByRole('dialog',{name:'Ravi Kumar'});
 expect(within(panel).getByText('9000000000')).toBeTruthy();
 expect(within(panel).getByText('Aadhaar (masked display)')).toBeTruthy();
});

it('tick all, then one Approve for everyone; a refused one stays in the list by name',async()=>{
 let list=[row,second];
 serve({approvals:()=>list,'approvals/a1/decision':()=>{list=[second];return {state:'PENDING'};},'approvals/a2/decision':()=>{throw new Error('Changed by someone else.');}});
 render(rhr);
 fireEvent.click(await screen.findByLabelText('Tick all shown'));
 click('Approve 2');
 expect(calls('approvals/a1/decision')).toHaveLength(0);   /* the names are shown first */
 fireEvent.click(within(screen.getByRole('dialog',{name:'Approve 2 people'})).getByRole('button',{name:'Approve 2'}));
 expect(await screen.findByText(/Ravi Kumar: approved, goes to Directors \(final\)/)).toBeTruthy();
 expect(calls('approvals/a1/decision')).toEqual([{version:3,decision:'APPROVED',comments:''}]);
 expect(calls('approvals/a2/decision')).toEqual([{version:5,decision:'APPROVED',comments:''}]);
 expect(screen.getByRole('alert').textContent).toBe('Not saved: Imran Sheikh – Changed by someone else.');
 expect(screen.queryByRole('button',{name:'Ravi Kumar'})).toBeNull();
 expect(screen.getByRole('button',{name:'Imran Sheikh'})).toBeTruthy();
});

it('needs a reason before rejecting',async()=>{
 serve({approvals:[row]});render(rhr);
 fireEvent.click(await screen.findByLabelText('Tick Ravi Kumar'));
 click('Reject 1');
 const dialog=within(screen.getByRole('dialog',{name:'Reject Ravi Kumar'}));
 /* Owner, 30 Dec 2026: a Reject is "Send back for correction" (where the box starts) or "Reject the candidate". */
 fireEvent.click(dialog.getByRole('button',{name:'Send back 1'}));
 expect(dialog.getByRole('alert').textContent).toBe('Write the reason first.');
 expect(calls('approvals/a1/decision')).toHaveLength(0);
 fireEvent.change(dialog.getByLabelText('Reason (sent to Site HR)'),{target:{value:'Wrong documents'}});
 fireEvent.click(dialog.getByRole('button',{name:'Send back 1'}));
 await waitFor(()=>expect(calls('approvals/a1/decision')).toEqual([{version:3,decision:'REJECTED',comments:'Wrong documents',rejectKind:'correction'}]));
});

it('Reject the candidate blocks for 3 months: the choice is sent with the reason',async()=>{
 serve({approvals:[row]});render(rhr);
 fireEvent.click(await screen.findByLabelText('Tick Ravi Kumar'));
 click('Reject 1');
 const dialog=within(screen.getByRole('dialog',{name:'Reject Ravi Kumar'}));
 fireEvent.change(dialog.getByLabelText('Reason (sent to Site HR)'),{target:{value:'Not to be taken'}});
 fireEvent.click(dialog.getByRole('radio',{name:/Reject the candidate/}));
 fireEvent.click(dialog.getByRole('button',{name:'Reject and block 1'}));
 await waitFor(()=>expect(calls('approvals/a1/decision')).toEqual([{version:3,decision:'REJECTED',comments:'Not to be taken',rejectKind:'candidate'}]));
});

it('searching or filtering clears the ticks, so nobody hidden is approved',async()=>{
 serve({approvals:[row,second]});render(rhr);
 fireEvent.click(await screen.findByLabelText('Tick all shown'));
 fireEvent.change(screen.getByLabelText('Search'),{target:{value:'prakash'}});
 expect(screen.queryByRole('button',{name:'Ravi Kumar'})).toBeNull();
 expect(screen.queryByText('2 ticked')).toBeNull();
 fireEvent.change(screen.getByLabelText('Search'),{target:{value:''}});
 fireEvent.change(screen.getByLabelText('Department'),{target:{value:'Mining'}});
 expect(screen.queryByRole('button',{name:'Imran Sheikh'})).toBeNull();
});

it('shows nothing to someone with no approval waiting',async()=>{
 serve({approvals:[row]});
 const {container}=render(<AdditionApprovalPopup grant="g" actor="pm"/>);
 await waitFor(()=>expect(api).toHaveBeenCalled());
 expect(container.innerHTML).toBe('');
});

/* Owner, 5 Dec 2026: "Sometimes when I enter the OTP, it prints the wrong OTP." The box must hold only what was typed for the
   names above it, and an OTP that no longer works (a new one was sent, it was refused, it was closed) is taken out. */
it('the OTP of one employee: emptied on Resend, when refused and when closed',async()=>{
 let list=[amit,sumit],wrong=true;
 serve({approvals:()=>list,'approvals/b2/otp':{sentTo:['mohitchadda'],expires:'2026-12-14T10:15:00.000Z'},'approvals/b2/otp-verify':()=>{if(wrong){wrong=false;throw new Error('Wrong OTP (4 attempts left).');}list=[amit];return {status:'APPROVED'};}});
 render(rhr);
 fireEvent.click(await screen.findByRole('button',{name:'Enter OTP for Sumit Kumar Jha'}));
 expect(calls('approvals/b2/otp')).toHaveLength(0);   /* the Directors have this employee's OTP already */
 expect([box().name,box().autocomplete,box().value]).toEqual(['director-otp-b2','off','']);
 expect(screen.getByText('Sumit Kumar Jha (CMLL22532)')).toBeTruthy();
 fireEvent.change(box(),{target:{value:'209415'}});
 click('Resend OTP');
 expect(await screen.findByText(/New OTP sent to the Directors \(mohitchadda\)\. Any earlier OTP no longer works\. Valid till 15:45 IST\./)).toBeTruthy();
 expect(box().value).toBe('');
 fireEvent.change(box(),{target:{value:'111111'}});
 click('Approve 1');
 expect((await screen.findByRole('alert')).textContent).toBe('Wrong OTP (4 attempts left).');
 await waitFor(()=>expect(box().value).toBe(''));
 fireEvent.change(box(),{target:{value:'222222'}});
 click('Cancel');
 click('Enter OTP for Amit Kumar');expect(box().value).toBe('');click('Cancel');
 click('Enter OTP for Sumit Kumar Jha');expect(box().value).toBe('');
 fireEvent.change(box(),{target:{value:'160712'}});
 click('Approve 1');
 expect(await screen.findByText(/Sumit Kumar Jha: Directors' OTP accepted, now Active\./)).toBeTruthy();
 expect(calls('approvals/b2/otp-verify')).toEqual([{otp:'111111'},{otp:'160712'}]);
 expect(calls('approvals/b1/otp-verify')).toHaveLength(0);
});

it('one OTP for all ticked employees, sent once',async()=>{
 let list=[amit,sumit];
 serve({approvals:()=>list,'approvals/employees/otp':{sentTo:directors,expires:new Date(Date.now()+900_000).toISOString()},'approvals/employees/otp-verify':()=>{list=[];return {status:'APPROVED',approved:['b1'],skipped:['Sumit Kumar Jha']};}});
 render(rhr);
 fireEvent.click(await screen.findByLabelText('Tick all shown'));
 expect(screen.queryByRole('button',{name:/^Reject/})).toBeNull();
 click('Send one OTP for 2');
 expect(await screen.findByText(/New OTP sent to the Directors/)).toBeTruthy();
 click('Cancel');click('Send one OTP for 2');
 expect(await screen.findByText(/already sent/)).toBeTruthy();
 expect(calls('approvals/employees/otp')).toEqual([{ids:['b1','b2']}]);   /* opened again: not sent a second time */
 fireEvent.change(box(),{target:{value:'654321'}});
 click('Approve 2');
 expect(await screen.findByText(/Amit Kumar: Directors' OTP accepted, now Active\. Not changed, already decided or sent a newer OTP: Sumit Kumar Jha\./)).toBeTruthy();
 expect(calls('approvals/employees/otp-verify')).toEqual([{ids:['b1','b2'],otp:'654321'}]);
});

it('a Director approves an OTP-step employee directly, without an OTP',async()=>{
 serve({approvals:[amit]});render(<AdditionApprovalPopup grant="g" actor="mohitchadda"/>);
 expect(await screen.findByRole('button',{name:'Approve Amit Kumar'})).toBeTruthy();
 expect(screen.queryByRole('button',{name:/Enter OTP/})).toBeNull();
 expect(screen.getByText('Director')).toBeTruthy();
});

it('vehicle trials are approved together, and only a login with Employee Master asks for them',async()=>{
 serve({'telegram/trial-awaiting':{rows:[trial('TF/1','Vikas Uikey','pm'),trial('TF/2','Harish Pal','pm')]}});
 render(<AdditionApprovalPopup grant="g" actor="pm" employees={false} trials/>);
 fireEvent.click(await screen.findByLabelText('Tick all shown'));
 expect(screen.getByText(/2 waiting, 2 for more than 2 days/)).toBeTruthy();
 click('Approve 2');
 fireEvent.click(within(screen.getByRole('dialog',{name:'Approve 2 people'})).getByRole('button',{name:'Approve 2'}));
 expect(await screen.findByText(/2 people: approved, goes to Office HR\./)).toBeTruthy();
 expect(calls('telegram/trial-decide')).toEqual([{reviewer:'pm',formNos:['TF/1','TF/2'],approved:true,note:''}]);
 expect(calls('approvals')).toHaveLength(0);
});

it('the Driver Trainer needs the result file first, and PASS a Yes from every trainer',async()=>{
 serve({'telegram/trial-awaiting':{rows:[trial('TF/1','Vikas Uikey','trainer',['Anil','Rohit'])]}});
 render(<AdditionApprovalPopup grant="g" actor="anil" employees={false} trials/>);
 const tickBox=await screen.findByLabelText('Tick Vikas Uikey') as HTMLInputElement;
 expect(tickBox.disabled).toBe(true);
 click('Upload result of Vikas Uikey');
 const choose=(type:string)=>fireEvent.change(screen.getByLabelText('Trial result file'),{target:{files:[new File(['ABC'],'result.pdf',{type})]}});
 choose('text/html');expect(screen.getByRole('alert').textContent).toBe('Choose a PDF, JPG or PNG file.');
 choose('application/pdf');
 expect(tickBox.disabled).toBe(false);
 click('Pass Vikas Uikey');
 const dialog=within(screen.getByRole('dialog',{name:'Pass Vikas Uikey'}));
 fireEvent.click(dialog.getByRole('button',{name:'Pass 1'}));
 expect(dialog.getByRole('alert').textContent).toMatch(/Yes from every Driver Trainer/);
 fireEvent.click(dialog.getByLabelText(/Every Driver Trainer said Yes: Anil, Rohit/));
 fireEvent.click(dialog.getByRole('button',{name:'Pass 1'}));
 await waitFor(()=>expect(calls('telegram/trial-popup-result')).toEqual([{formNo:'TF/1',result:'PASS',reason:'',allYes:true,no:[],file:{name:'result.pdf',mime:'application/pdf',data:'QUJD'}}]));
 expect(await screen.findByText(/Vikas Uikey: passed, goes to PM \/ HOD\./)).toBeTruthy();
});

it('Later keeps a small button to open it again',async()=>{
 serve({approvals:[row,second]});render(rhr);
 await screen.findByRole('dialog');click('Later');
 fireEvent.click(await screen.findByRole('button',{name:/2 approvals waiting for you/}));
 expect(screen.getByRole('dialog')).toBeTruthy();
});

/* Owner, 28 Dec 2026: Open full form went to a page only a PM login has, so every other login was thrown back to its
   first menu. It now names the approval, and Employee Verify opens that employee's review form. */
it('Open full form names the employee, and is not offered where Employee Verify cannot be opened',async()=>{
 const open=vi.fn();
 serve({approvals:[row,second]});
 const {unmount}=render(<AdditionApprovalPopup grant="g" actor="vinodpinjarkar" onOpenApprovals={open}/>);
 await screen.findByRole('button',{name:'Ravi Kumar'});
 click('View Imran Sheikh');click('Open full form');
 expect(open).toHaveBeenCalledWith('a2');
 unmount();sessionStorage.clear();
 render(rhr);
 await screen.findByRole('button',{name:'Ravi Kumar'});
 click('View Ravi Kumar');
 expect(screen.queryByRole('button',{name:'Open full form'})).toBeNull();
});
