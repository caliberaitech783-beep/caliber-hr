import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';

/* The employee's form on the person card (owner, 21 Dec 2026): it opens with the card, the missing boxes are marked,
   and only the boxes that changed are sent. Nothing is saved before the RHR's OTP: the form asks the OTP at once or
   keeps the change in the waiting list. Drawn through the real panel. The person is made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const values={designation:'TIPPER DRIVER',department:'',category:'',workingHours:'',resident:'',uan:'',pan:'',bankName:'',ifscCode:'',branch:'',accountNo:'',vtcNo:'',vtcTill:'',refType:'',refName:''};

function server({form=true,refuse='',licence=false,start=''}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];let saved=false,kept=start;
  const batch={id:'b1',sentTo:['Virat Singh'],count:1,requestedBy:'HR One',expires:'2026-12-21T06:15:00.000Z',triesLeft:5,mine:true};
  const bank={bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'};
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('dashboard/list'))return Response.json({title:'SAMPLE DRIVER',columns:[],rows:[],total:0,detail:{name:'SAMPLE DRIVER',sub:'CMLL90011 · TIPPER DRIVER · Dhoptala OC',chips:[{text:'Active',tone:'good'}],
      sections:[{title:'Identity and statutory',items:[{label:'Bank account',value:saved?'On record':'Missing',tone:saved?'good':'warn'}]}],...(form?{form:'p1'}:{})}});
    if(url.includes('person-form')&&method==='GET')return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',gone:false,source:'Excel import in HR'},
      values:saved?{...values,...bank}:values,line:3,form:null,referenceTypes:['Employee','Walk-in'],residentTypes:['CAMP','LOCAL','Non-local'],workingHours:['8 hours','12 hours'],today:'2026-12-21',rhr:['Virat Singh'],
      waiting:kept?{id:'r1',fields:['Bank name','IFSC code','Account no.'],values:bank,requestedBy:'HR One',at:'21-12-2026, 11:30',note:'',mayEdit:kept==='kept',batch:kept==='sent'?batch:null}:null,...(licence?{licence:{dlNo:'',dlTillLabel:'',expired:false}}:{})});
    if(url.includes('licence-updates')&&method==='GET'&&url.includes('person='))return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',designation:'TIPPER DRIVER',dlNo:'',dlTill:'',dlTillLabel:''},rhr:['Virat Singh'],pending:null,minutes:15,today:'2026-12-21',firstEntry:true});
    if(url.includes('licence-updates')&&body?.action==='request')return Response.json({saved:true,first:true,code:'CMLL90011',name:'SAMPLE DRIVER',dlNo:'MH34 20240091234',dlTill:'2046-12-20',dlTillLabel:'20-12-2046'});
    if(url.includes('person-form')){
      if(refuse)return Response.json({error:refuse},{status:400});
      if(body?.action==='verify'){saved=true;kept='';return Response.json({saved:[{code:'CMLL90011',name:'SAMPLE DRIVER'}],refused:[]});}
      if(body?.action==='remove'){kept='';return Response.json({removed:true});}
      if(body?.action==='send'){kept='sent';return Response.json({batches:[batch]});}
      kept=body?.send?'sent':'kept';
      return Response.json({waiting:true,id:'r1',code:'CMLL90011',name:'SAMPLE DRIVER',fields:['Bank name','IFSC code','Account no.'],rhr:['Virat Singh'],...(body?.send?{batch}:{})});}
    return Response.json({});
  }));
  return calls;
}
const panel=()=>render(<div className="dash"><Drill grant={grant} first={{k:'person',id:'p1'}} from="Overview" month="" site="" close={()=>{}}/></div>);

it('the form opens with the card, marks what is missing, and saves the changed boxes only after the RHR\'s OTP',async()=>{
  const calls=server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByLabelText(/^Designation/);
  expect(within(form).getByRole('alert').textContent).toContain('No bank details');
  expect((within(form).getByLabelText(/^Designation/) as HTMLInputElement).value).toBe('TIPPER DRIVER');
  expect(within(form).getAllByText('Missing: enter it here').length).toBe(10);
  // Added 21 Dec 2026: department, employee category, working hours (the master's hours) and resident are on the form.
  expect(within(form).getByLabelText(/^Department/)).toBeTruthy();expect(within(form).getByLabelText(/^Employee category/)).toBeTruthy();
  expect([...(within(form).getByLabelText(/^Working hours/) as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Not set','8 hours','12 hours']);
  expect([...(within(form).getByLabelText(/^Resident/) as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Not set','CAMP','LOCAL','Non-local']);
  const save=within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(form.textContent).toContain('Saved only after the OTP of Virat Singh');
  fireEvent.change(within(form).getByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  fireEvent.change(within(form).getByLabelText(/^IFSC code/),{target:{value:'sbin0001234'}});
  fireEvent.change(within(form).getByLabelText(/^Account no\./),{target:{value:'3012 3456789'}});
  expect((within(form).getByLabelText(/^IFSC code/) as HTMLInputElement).value).toBe('SBIN0001234');
  expect(form.textContent).toContain('3 boxes changed');
  fireEvent.click(save);
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('OTP sent to Virat Singh on Telegram for Bank name, IFSC code, Account no. of CMLL90011 SAMPLE DRIVER'));
  const sent=calls.find(call=>call.method==='POST')!;
  expect(sent.body).toEqual({person:'p1',line:3,form:null,fields:{bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'},send:true});
  // Nothing is saved yet: the card still says Missing, the form shows the change locked, with the OTP box.
  const wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  expect(screen.getByText('Missing')).toBeTruthy();
  expect(wait.textContent).toContain('Bank name, IFSC code, Account no. · asked by HR One');
  const locked=screen.getByRole('region',{name:'Employee form'});
  expect((within(locked).getByLabelText(/^Bank name/) as HTMLInputElement).disabled).toBe(true);
  expect((within(locked).getByLabelText(/^Bank name/) as HTMLInputElement).value).toBe('State Bank');
  expect(within(locked).queryByRole('button',{name:'Keep in waiting list'})).toBeNull();
  const go=within(wait).getByRole('button',{name:'Verify and save'}) as HTMLButtonElement;
  expect(go.disabled).toBe(true);
  fireEvent.change(within(wait).getByLabelText('OTP from the RHR'),{target:{value:'48 29 13'}});
  fireEvent.click(go);
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('RHR\'s OTP accepted: saved CMLL90011 SAMPLE DRIVER. Employee Master now shows it.'));
  expect(calls.find(call=>call.body?.action==='verify')!.body).toEqual({action:'verify',batch:'b1',otp:'482913'});
  // The card and the form are read again: the bank is on record and the warning is gone.
  await waitFor(()=>expect(screen.getByText('On record')).toBeTruthy());
  const again=await screen.findByRole('region',{name:'Employee form'});
  await within(again).findByLabelText(/^Designation/);
  expect(within(again).queryByRole('alert')).toBeNull();
});

it('a refusal of the server is shown in the form and nothing is said to be saved',async()=>{
  server({refuse:'UAN is 12 digits.'});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  fireEvent.change(await within(form).findByLabelText(/^UAN/),{target:{value:'123'}});
  fireEvent.click(within(form).getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(within(form).getAllByRole('alert').some(one=>one.textContent==='UAN is 12 digits.')).toBe(true));
  expect(screen.queryByText(/^Kept in the waiting list/)).toBeNull();
});

it('Keep in waiting list asks no OTP; the form then offers Send OTP to RHR, or to remove the change',async()=>{
  const calls=server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  fireEvent.change(await within(form).findByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  fireEvent.click(within(form).getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('Kept in the waiting list: Bank name, IFSC code, Account no. of CMLL90011 SAMPLE DRIVER. Nothing is saved until the OTP of Virat Singh.'));
  expect(calls.find(call=>call.method==='POST')!.body).not.toHaveProperty('send');
  const wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  expect(within(wait).queryByLabelText('OTP from the RHR')).toBeNull();
  fireEvent.click(within(wait).getByRole('button',{name:'Send OTP to RHR'}));
  await within(await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'})).findByLabelText('OTP from the RHR');
  expect(calls.find(call=>call.body?.action==='send')!.body).toEqual({action:'send',ids:['r1']});
  fireEvent.click(within(screen.getByRole('group',{name:'Waiting for RHR\'s OTP'})).getByRole('button',{name:'Remove this change'}));
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('Removed from the waiting list'));
  await waitFor(()=>expect(screen.queryByRole('group',{name:'Waiting for RHR\'s OTP'})).toBeNull());
  // After Remove the form is open for typing again, with the removed entry still in its boxes to correct and send.
  expect(screen.getByRole('status').textContent).toContain('The boxes below still hold what was entered');
  const again=await screen.findByRole('region',{name:'Employee form'});
  const bank=await within(again).findByLabelText(/^Bank name/) as HTMLInputElement;
  await waitFor(()=>expect(bank.value).toBe('State Bank'));expect(bank.disabled).toBe(false);
  expect((within(again).getByLabelText(/^Account no/) as HTMLInputElement).value).toBe('30123456789');
  fireEvent.change(bank,{target:{value:'Punjab National Bank'}});
  fireEvent.click(within(again).getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(calls.filter(call=>call.method==='POST'&&!call.body?.action).at(-1)!.body!.fields).toEqual({bankName:'Punjab National Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'}));
});

it('a login that may not edit Employee Master gets the card without the form, and no number is asked for',async()=>{
  const calls=server({form:false});panel();
  await screen.findByText('Missing');
  expect(screen.queryByRole('region',{name:'Employee form'})).toBeNull();
  expect(calls.some(call=>call.url.includes('person-form'))).toBe(false);
});

it('a driver\'s form shows the driving licence, and its button opens the one Update licence box',async()=>{
  const calls=server({licence:true});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByText('Driving licence');
  expect(within(form).queryByLabelText(/DL number/)).toBeNull();
  fireEvent.click(within(form).getByRole('button',{name:'Enter licence'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  await within(box).findByText(/First entry/);
  fireEvent.change(within(box).getByLabelText('New DL number'),{target:{value:'mh34 20240091234'}});
  fireEvent.change(within(box).getByLabelText('New DL valid upto'),{target:{value:'2046-12-20'}});
  fireEvent.click(within(box).getByRole('button',{name:'Save licence'}));
  expect((await screen.findByRole('status')).textContent).toContain('Saved, first entry: the licence of CMLL90011 SAMPLE DRIVER is now MH34 20240091234, valid upto 20-12-2046');
  expect(calls.some(call=>call.body?.action==='verify')).toBe(false);
});

it('boxes typed in the form are still there after a licence is saved from it, and are then sent for the OTP',async()=>{
  const calls=server({licence:true});panel();
  let form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByText('Driving licence');
  fireEvent.change(within(form).getByLabelText(/Reference name/),{target:{value:'TRANSFER FROM LALPET'}});
  fireEvent.click(within(form).getByRole('button',{name:'Enter licence'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  await within(box).findByText(/First entry/);
  fireEvent.change(within(box).getByLabelText('New DL number'),{target:{value:'mh34 20240091234'}});
  fireEvent.change(within(box).getByLabelText('New DL valid upto'),{target:{value:'2046-12-20'}});
  fireEvent.click(within(box).getByRole('button',{name:'Save licence'}));
  expect((await screen.findByRole('status')).textContent).toContain('Only the licence was saved: the 1 box changed in the employee form is still there and not saved yet');
  form=await screen.findByRole('region',{name:'Employee form'});
  await waitFor(()=>expect((within(form).getByLabelText(/Reference name/) as HTMLInputElement).value).toBe('TRANSFER FROM LALPET'));
  fireEvent.click(within(form).getByRole('button',{name:/Send OTP to/}));
  await waitFor(()=>expect(calls.some(call=>call.url.includes('person-form')&&(call.body?.fields as Record<string,string>|undefined)?.refName==='TRANSFER FROM LALPET')).toBe(true));
});

/* Owner, 25 Dec 2026: "before sending for otp user should be able to edit employee details - give edit button for each
   person - but after otp confirmation that button should not display". */
it('a kept change is edited with Edit details before its OTP is asked; the button is gone once an OTP is out',async()=>{
  const calls=server({start:'kept'});panel();
  let wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  const form=screen.getByRole('region',{name:'Employee form'});
  expect((within(form).getByLabelText(/^Bank name/) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(within(wait).getByRole('button',{name:'Edit details'}));
  expect(wait.textContent).toContain('Editing this change.');
  const bank=within(form).getByLabelText(/^Bank name/) as HTMLInputElement;
  expect(bank.disabled).toBe(false);expect(bank.value).toBe('State Bank');
  // Cancel edit puts the kept change back and locks the boxes.
  fireEvent.change(bank,{target:{value:'Wrong Bank'}});
  fireEvent.click(within(form).getByRole('button',{name:'Cancel edit'}));
  expect((within(form).getByLabelText(/^Bank name/) as HTMLInputElement).value).toBe('State Bank');
  expect((within(form).getByLabelText(/^Bank name/) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(within(wait).getByRole('button',{name:'Edit details'}));
  fireEvent.change(within(form).getByLabelText(/^Bank name/),{target:{value:'Punjab National Bank'}});
  fireEvent.click(within(form).getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('Kept in the waiting list'));
  // The whole corrected change is sent: it takes the place of the one that waited.
  expect(calls.find(call=>call.method==='POST')!.body).toEqual({person:'p1',line:3,form:null,fields:{bankName:'Punjab National Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'}});
  wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  fireEvent.click(within(wait).getByRole('button',{name:'Send OTP to RHR'}));
  await within(await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'})).findByLabelText('OTP from the RHR');
  expect(screen.queryByRole('button',{name:'Edit details'})).toBeNull();
});
