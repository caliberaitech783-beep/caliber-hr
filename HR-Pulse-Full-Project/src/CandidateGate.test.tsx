import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import CandidateGate,{RejectKindChoice} from './CandidateGate';
import RejectedCandidates from './RejectedCandidates';

/* A rejected candidate waits 3 months, then is taken again only with the Directors' or Regional HR's OTP (owner, 30 Dec 2026). The gate
   under the Aadhaar number says where the person stands and asks the OTP; the list names everybody. The people are made up. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const last={name:'Sample Driver',day:'14-12-2026',site:'Majri OB',form:'Vehicle trial',code:'TF/2026-27/014',step:'Directors',reason:'Rash driving'};
function server(first:Record<string,unknown>,more:Record<string,(body:Record<string,unknown>)=>unknown>={}){
 const posts:Record<string,unknown>[]=[];let state=first;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):{};posts.push(body);
  const answer=body.action==='check'?state:more[body.action]?.(body);
  if(answer instanceof Error)return new Response(JSON.stringify({error:answer.message}),{status:409,headers:{'Content-Type':'application/json'}});
  return new Response(JSON.stringify(answer??{}),{status:200,headers:{'Content-Type':'application/json'}});
 }));
 return {posts,set:(next:Record<string,unknown>)=>{state=next;}};
}

it('asks nothing until the Aadhaar is twelve digits, and shows nothing for a person never rejected',async()=>{
 const {posts}=server({state:'free'});
 const view=render(<CandidateGate grant="g" aadhaar="1234 5678" formKind="joining"/>);
 await new Promise(done=>setTimeout(done,450));
 expect(posts).toHaveLength(0);
 view.rerender(<CandidateGate grant="g" aadhaar="1234 5678 9012" formKind="joining"/>);
 await waitFor(()=>expect(posts).toHaveLength(1));
 expect(posts[0]).toEqual({action:'check',aadhaar:'123456789012'});
 expect(view.container.textContent).toBe('');
});

it('inside the 3 months says how many days are left, and the Directors\' OTP can be asked there too',async()=>{
 server({state:'blocked',times:2,aadhaar:'XXXX XXXX 9012',untilText:'14-03-2027',daysLeft:74,last});
 const told=vi.fn();
 render(<CandidateGate grant="g" aadhaar="123456789012" formKind="trial" onState={told}/>);
 const box=await screen.findByRole('alert');
 expect(box.textContent).toContain('rejected less than 3 months ago (74 days left, till 14-03-2027)');
 expect(box.textContent).toContain('Rejected 2 times');
 expect(box.textContent).not.toContain('123456789012');
 expect(within(box).getByRole('button',{name:"Ask Directors' OTP"})).toBeDisabled();
 fireEvent.change(within(box).getByRole('textbox'),{target:{value:'Shortage of operators'}});
 expect(within(box).getByRole('button',{name:"Ask Directors' OTP"})).toBeEnabled();
 expect(told).toHaveBeenLastCalledWith('blocked');
});

it('after 3 months asks the Directors\' OTP with a reason, and a right OTP opens the form',async()=>{
 const request={id:'r-1',expires:'2027-03-20T06:30:00Z',triesLeft:5,sentTo:['Manish Chadda','Mohit Chadda'],notOnBot:['Rahul Chadda']};
 const api=server({state:'otp',otpFrom:'Regional HR',times:1,aadhaar:'XXXX XXXX 9012',untilText:'14-03-2027',canAsk:true,last},{
  request:()=>({request}),
  verify:body=>{if(body.otp!=='654321')return new Error('Wrong OTP. 4 tries left.');api.set({state:'open',aadhaar:'XXXX XXXX 9012',last,clearance:{openedDay:'20-03-2027',validTill:'19-04-2027',site:'Majri OB',usedForm:'',from:'Regional HR'}});return {ok:true};},
 });
 render(<CandidateGate grant="g" aadhaar="123456789012" name="Sample Driver" site="Majri OB" formKind="joining"/>);
 const ask=await screen.findByRole('button',{name:"Ask Regional HR's OTP"});
 expect(ask).toBeDisabled();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'Needed for the new Volvo fleet'}});
 fireEvent.click(ask);
 const otp=await screen.findByLabelText("Regional HR's OTP");
 expect(api.posts.at(-1)).toMatchObject({action:'request',aadhaar:'123456789012',site:'Majri OB',formKind:'joining',reason:'Needed for the new Volvo fleet'});
 expect(screen.getByText(/Not on CMLLHRBOT, so not told: Rahul Chadda/)).toBeInTheDocument();
 /* A refused OTP never stays in the box. */
 fireEvent.change(otp,{target:{value:'111111'}});
 fireEvent.click(screen.getByRole('button',{name:'Verify and open the form'}));
 await screen.findByText(/Wrong OTP/);
 fireEvent.change(await screen.findByRole('textbox',{name:/Why is this person/}),{target:{value:'Needed for the new Volvo fleet'}});
 fireEvent.click(screen.getByRole('button',{name:"Ask Regional HR's OTP"}));
 fireEvent.change(await screen.findByLabelText("Regional HR's OTP"),{target:{value:'654321'}});
 fireEvent.click(screen.getByRole('button',{name:'Verify and open the form'}));
 const open=await screen.findByRole('status');
 expect(open.textContent).toContain("The Regional HR's OTP opened a form for this candidate on 20-03-2027");
 expect(open.textContent).toContain('to be started by 19-04-2027');
});

it('a Reject offers the two kinds and starts on Send back for correction',()=>{
 const change=vi.fn();
 render(<RejectKindChoice name="k" value="correction" onChange={change}/>);
 expect(screen.getByRole('radio',{name:/Send back for correction/})).toBeChecked();
 fireEvent.click(screen.getByRole('radio',{name:/Reject the candidate/}));
 expect(change).toHaveBeenCalledWith('candidate');
 expect(screen.getByText(/blocked at every site and taken again only with the Directors' or Regional HR's OTP/)).toBeInTheDocument();
});

it('the list names each rejected candidate with the status, and only a Director or Regional HR marks one',async()=>{
 const rows=[
  {key:'a',name:'Sample Driver',aadhaar:'XXXX XXXX 9012',site:'Majri OB',form:'Vehicle trial',code:'TF/2026-27/014',at:'2026-12-14T06:00:00Z',step:'Directors',by:'Mohit Chadda',reason:'Rash driving',times:2,until:'2027-03-14',untilText:'14-03-2027',status:'blocked',daysLeft:74},
  {key:'b',name:'Sample Helper',aadhaar:'XXXX XXXX 4455',site:'Sasti OB',form:'Joining form',code:'CMLL22999',at:'2026-08-01T06:00:00Z',step:'Site PM',by:'pm.one',reason:'Documents',times:1,until:'2026-11-01',untilText:'01-11-2026',status:'otp',daysLeft:0},
  {key:'c',id:'rec-3',name:'Sample Fitter',aadhaar:'XXXX XXXX 7788',site:'Majri OB',form:'Joining form',code:'CMLL22998',at:'2026-12-20T06:00:00Z',step:'Office HR',by:'hr.one',reason:'Wrong bank',times:0,until:'',untilText:'',status:'notblocked',daysLeft:0},
 ];
 const posts:Record<string,unknown>[]=[];let canMark=false;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
  if(init?.body){posts.push(JSON.parse(String(init.body)));return new Response(JSON.stringify({untilText:'20-03-2027'}),{status:200,headers:{'Content-Type':'application/json'}});}
  return new Response(JSON.stringify({rows,canMark}),{status:200,headers:{'Content-Type':'application/json'}});
 }));
 const notice=vi.fn();
 const view=render(<RejectedCandidates grant="g" notice={notice}/>);
 const table=await screen.findByRole('table');
 expect(within(table).getAllByRole('row')).toHaveLength(4);
 expect(within(table).getByText("Inside 3 months · 74 days left · Directors' OTP")).toBeInTheDocument();
 expect(within(table).getByText("3 months over · Regional HR's OTP")).toBeInTheDocument();
 expect(within(table).queryByRole('button',{name:/Mark/})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Inside 3 months 1'}));
 expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
 view.unmount();
 canMark=true;
 render(<RejectedCandidates grant="g" notice={notice}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Mark "Candidate rejected"'}));
 fireEvent.click(screen.getByRole('button',{name:'Yes, block the candidate'}));
 await waitFor(()=>expect(posts).toEqual([{action:'mark',id:'rec-3'}]));
 await waitFor(()=>expect(notice).toHaveBeenCalledWith(expect.stringContaining('3 months end on 20-03-2027')));
});
