import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';

/* The employee's form on the person card (owner, 21 Dec 2026): it opens with the card, the missing boxes are marked,
   and only the boxes that changed are sent. Nothing is saved before the RHR's OTP: the form asks the OTP at once or
   keeps the change in the waiting list. Drawn through the real panel. The person is made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const values={designation:'TIPPER DRIVER',department:'',category:'',workingHours:'',resident:'',uan:'',pan:'',bankName:'',ifscCode:'',branch:'',accountNo:'',vtcNo:'',vtcTill:'',refType:'',refName:''};

/* As the server sends them (person-form-fields.mjs): the 28 mandatory boxes and the lists. */
const MANDATORY=['fatherName','designation','joiningDate','dob','mobile','emergency','marital','address','district','state','pin','aadhaar','uan','bankName','accountNo','ifscCode','branch','nomineeName','nomineeRelation','identMark','refType','refName','accommodation','local','workingHours','category','caste','department'];
const LISTS={marital:['Married','Unmarried'],category:['Highly Skilled','Skilled','Semi-skilled','Unskilled'],accommodation:['Self','Camp'],local:['Local','Non-local'],caste:['General','OBC','SC','ST'],policeVerification:['Done','Applied','Not done'],cspRun:['Yes','No'],cspEligible:['Yes','No'],blood:['A+','O+']};
function server({form=true,refuse='',licence=false,start='',absent=0,more={},taken={}}:{form?:boolean;refuse?:string;licence?:boolean;start?:string;absent?:number;more?:Record<string,string>;taken?:Record<string,{value:string;stop:boolean;message:string}>}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];let licensed=false,saved=false,kept=start;
  const batch={id:'b1',sentTo:['Virat Singh'],count:1,requestedBy:'HR One',expires:'2026-12-21T06:15:00.000Z',triesLeft:5,mine:true};
  const bank={bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'};
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('person-scans'))return Response.json({missing:[],aadhaar:null,bank:null});
    if(url.includes('bank-accounts'))return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',gone:false},minutes:60,stage:'RHR',siteHr:null,rhr:['Virat Singh'],payroll:false,pending:null,
      accounts:[{id:'a1',bankName:'State Bank',accountNo:'30123456789',ifsc:'SBIN0001234',branch:'',active:true,used:[],file:false,fileName:'',origin:'RECORD',addedBy:'On record',at:'',approvedBy:[]}]});
    if(url.includes('dashboard/list'))return Response.json({title:'SAMPLE DRIVER',columns:[],rows:[],total:0,detail:{name:'SAMPLE DRIVER',sub:'CMLL90011 · TIPPER DRIVER · Dhoptala OC',chips:[{text:'Active',tone:'good'}],
      sections:[{title:'Identity and statutory',items:[{label:'Bank account',value:saved?'On record':'Missing',tone:saved?'good':'warn'}]}],...(form?{form:'p1'}:{})}});
    if(url.includes('person-form')&&url.includes('status=1'))return Response.json(absent>30?{status:'Leave',absent,lastPresent:'2026-11-10',note:absent+' days absent in a row, last at work on 10-11-2026.'}:{status:'Working',absent:0,lastPresent:'2026-12-20',note:'0 days absent in a row, last at work on 20-12-2026.'});
    if(url.includes('person-form')&&method==='GET')return Response.json({mandatory:absent||more.fatherName?MANDATORY:["designation"],lists:LISTS,person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',gone:false,source:'Excel import in HR'},
      bankLocked:more.accountNo?Object.keys(more).filter(key=>['bankName','ifscCode','accountNo','branch'].includes(key)):[],
      values:saved?{...values,...more,...bank}:{...values,...more},line:3,form:null,referenceTypes:['Regional HR Manager','Supervisor','Driver','Employee','Walk-in'],residentTypes:['CAMP','LOCAL','Non-local'],workingHours:['8 hours','12 hours'],today:'2026-12-21',rhr:['Virat Singh'],
      waiting:kept?{id:'r1',fields:['Bank name','IFSC code','Account no.'],values:bank,requestedBy:'HR One',at:'21-12-2026, 11:30',note:'',mayEdit:kept==='kept',batch:kept==='sent'?batch:null}:null,...(licence&&!licensed?{licence:{dlNo:'',dlTillLabel:'',expired:false}}:{})});
    if(url.includes('licence-updates')&&method==='GET'&&url.includes('person='))return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',designation:'TIPPER DRIVER',dlNo:'',dlTill:'',dlTillLabel:''},rhr:['Virat Singh'],pending:null,minutes:15,today:'2026-12-21',firstEntry:true});
    if(url.includes('licence-updates')&&body?.action==='request'&&(licensed=true))return Response.json({saved:true,first:true,code:'CMLL90011',name:'SAMPLE DRIVER',dlNo:'MH34 20240091234',dlTill:'2046-12-20',dlTillLabel:'20-12-2046'});
    if(url.includes('person-form')){
      // The numbers another employee already holds (29 Dec 2026): asked while they are typed, nothing is changed.
      if(body?.action==='check')return Response.json({duplicates:Object.fromEntries(Object.entries(taken).filter(([field,hit])=>(body.fields as Record<string,string>|undefined)?.[field]===hit.value).map(([field,{stop,message}])=>[field,{stop,message}]))});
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

/* 26 Dec 2026, "Employee Master Data: Column Status": every mandatory box carries a star, a blank one is orange and listed, the
   count moves as boxes are filled, Age comes from the date of birth, and the Employee Status is read apart and only shown. */
it('mandatory boxes are starred and listed, optional ones are not, and Age and Employee Status are automatic',async()=>{
  const calls=server({licence:true,absent:42,more:{dob:'1990-06-14',category:'Contract',joiningDate:'2023-04-01'}});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  const father=await within(form).findByLabelText(/^Father's name/) as HTMLInputElement;
  // 28 boxes, Employee ID, Name and the licence heading carry the star; PAN and VTC do not.
  expect(form.querySelectorAll('label b.req').length).toBe(30);
  expect(within(form).getByLabelText(/^Reference type/).closest('label')!.querySelector('b.req')).toBeTruthy();
  expect(father.closest('label')!.querySelector('b.req')).toBeTruthy();expect(father.className).toBe('miss');
  for(const optional of [/^PAN/,/^VT certificate no\./,/^VTC valid upto/,/^Blood group/,/^WUIN/])expect(within(form).getByLabelText(optional).closest('label')!.querySelector('b.req')).toBeNull();
  expect((within(form).getByLabelText(/^PAN/) as HTMLInputElement).className).toBe('');
  const need=within(form).getByRole('group',{name:'Mandatory boxes'});
  // Of 32 (28 + Employee ID + Name + the two licence boxes): ID, name, designation, date of joining and date of birth are on record.
  await waitFor(()=>expect(need.textContent).toContain('Mandatory filled 8 / 35'));expect(need.textContent).toContain('Father\'s name');expect(need.textContent).toContain('Licence number');expect(need.textContent).toContain('Licence validity');
  // A category that is not one of the four skills is shown and asked again.
  expect((within(form).getByLabelText(/^Category/) as HTMLSelectElement).value).toBe('Contract');expect(form.textContent).toContain('Choose the category from the list');
  fireEvent.change(father,{target:{value:'RAM SAMPLE'}});
  fireEvent.change(within(form).getByLabelText(/^Category/),{target:{value:'Skilled'}});
  expect(need.textContent).toContain('Mandatory filled 10 / 35');expect((within(form).getByLabelText(/^Father's name/) as HTMLInputElement).className).toBe('');
  expect((within(form).getByLabelText(/^Age/) as HTMLInputElement).value).toBe('36 years');
  // The date of joining on record is not changed here.
  expect((within(form).getByLabelText(/^Date of joining/) as HTMLInputElement).disabled).toBe(true);
  await waitFor(()=>expect((within(form).getByLabelText(/^Employee status/) as HTMLInputElement).value).toBe('Leave'));
  expect(form.textContent).toContain('42 days absent in a row');expect(form.textContent).toContain('the Status of the Employee Master is not changed');
  for(const name of ['Keep in waiting list','Send OTP to RHR'])expect((within(form).getByRole('button',{name}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(within(form).getByRole('button',{name:'Save as draft'}));
  await waitFor(()=>expect(calls.find(call=>call.method==='POST')?.body).toMatchObject({action:'draft',fields:{fatherName:'RAM SAMPLE',category:'Skilled'}}));

});

it('the form opens with the card, marks what is missing, and saves the changed boxes only after the RHR\'s OTP',async()=>{
  const calls=server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByLabelText(/^Designation/);
  expect(within(form).getByRole('alert').textContent).toContain('No bank details');
  expect((within(form).getByLabelText(/^Designation/) as HTMLInputElement).value).toBe('TIPPER DRIVER');
  // 26 Dec 2026: the boxes of "Employee Master Data: Column Status". Department, Category (the four skills) and Duty hours are on the
  // form; Accommodation type and Local / Non-local take the place of Resident.
  expect(within(form).getByLabelText(/^Department/)).toBeTruthy();
  expect([...(within(form).getByLabelText(/^Category/) as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Not set','Highly Skilled','Skilled','Semi-skilled','Unskilled']);
  expect([...(within(form).getByLabelText(/^Duty hours/) as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Not set','8 hours','12 hours']);
  expect([...(within(form).getByLabelText(/^Accommodation type/) as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Not set','Self','Camp']);
  expect([...(within(form).getByLabelText(/^Local \/ Non-local/) as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Not set','Local','Non-local']);
  expect(within(form).queryByLabelText(/^Resident/)).toBeNull();
  const save=within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(form.textContent).toContain('Saved only after the OTP of Virat Singh');
  fireEvent.change(within(form).getByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  fireEvent.change(within(form).getByLabelText(/^IFSC code/),{target:{value:'sbin0001234'}});
  fireEvent.change(within(form).getByLabelText(/^Account no\./),{target:{value:'3012 3456789'}});
  expect((within(form).getByLabelText(/^IFSC code/) as HTMLInputElement).value).toBe('SBIN0001234');
  expect(form.textContent).toContain('3 boxes changed');
  await waitFor(()=>expect((save as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(save);
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('OTP sent to Virat Singh on Telegram for Bank name, IFSC code, Account no. of CMLL90011 SAMPLE DRIVER'));
  const sent=calls.find(call=>call.method==='POST'&&!call.body?.action)!;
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
  await waitFor(()=>expect((go as HTMLButtonElement).disabled).toBe(false));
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
  server({refuse:'This employee was changed while the form was open. Close it and open it again.'});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  fireEvent.change(await within(form).findByLabelText(/^UAN/),{target:{value:'100200300400'}});
  await waitFor(()=>expect((within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(false));
  await waitFor(()=>expect((within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(form).getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(within(form).getAllByRole('alert').some(one=>one.textContent==='This employee was changed while the form was open. Close it and open it again.')).toBe(true));
  expect(screen.queryByText(/^Kept in the waiting list/)).toBeNull();
});

it('Keep in waiting list asks no OTP; the form then offers Send OTP to RHR, or to remove the change',async()=>{
  const calls=server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  fireEvent.change(await within(form).findByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  await waitFor(()=>expect((within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(false));
  await waitFor(()=>expect((within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(form).getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('Kept in the waiting list: Bank name, IFSC code, Account no. of CMLL90011 SAMPLE DRIVER. Nothing is saved until the OTP of Virat Singh.'));
  expect(calls.find(call=>call.method==='POST'&&!call.body?.action)!.body).not.toHaveProperty('send');
  const wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  expect(within(wait).queryByLabelText('OTP from the RHR')).toBeNull();
  await waitFor(()=>expect((within(wait).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false));
  await waitFor(()=>expect((within(wait).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false));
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
  await waitFor(()=>expect((within(again).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(false));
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
  await waitFor(()=>expect(screen.getAllByRole('status').map(x=>x.textContent).join(' ')).toContain('Saved, first entry: the licence of CMLL90011 SAMPLE DRIVER is now MH34 20240091234, valid upto 20-12-2046'));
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
  await waitFor(()=>expect(screen.getAllByRole('status').map(x=>x.textContent).join(' ')).toContain('Only the licence was saved: the 1 box changed in the employee form is still there and not saved yet'));
  form=await screen.findByRole('region',{name:'Employee form'});
  await waitFor(()=>expect((within(form).getByLabelText(/Reference name/) as HTMLInputElement).value).toBe('TRANSFER FROM LALPET'));
  await waitFor(()=>expect((within(form).getByRole('button',{name:/Send OTP to/}) as HTMLButtonElement).disabled).toBe(false));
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
  await waitFor(()=>expect((within(form).getByRole('button',{name:'Save changes'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(form).getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('Kept in the waiting list'));
  // The whole corrected change is sent: it takes the place of the one that waited.
  expect(calls.find(call=>call.method==='POST'&&!call.body?.action)!.body).toEqual({person:'p1',line:3,form:null,fields:{bankName:'Punjab National Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'}});
  wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  await waitFor(()=>expect((within(wait).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false));
  await waitFor(()=>expect((within(wait).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(wait).getByRole('button',{name:'Send OTP to RHR'}));
  await within(await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'})).findByLabelText('OTP from the RHR');
  expect(screen.queryByRole('button',{name:'Edit details'})).toBeNull();
});

/* 29 Dec 2026: "Live checks, duplicate check, section strip, review; wrong values stop the OTP". */
it('a wrong box is red as it is typed and stops Keep and Send OTP; corrected, the change is listed was → now and can go',async()=>{
  const calls=server({more:{mobile:'9000000001'}});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  const aadhaar=await within(form).findByLabelText(/^Aadhaar number/) as HTMLInputElement;
  const keep=()=>within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement,send=()=>within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement;
  fireEvent.change(aadhaar,{target:{value:'234567890125'}});
  expect(aadhaar.className).toBe('bad');expect(aadhaar.closest('label')!.textContent).toContain('not a valid Aadhaar number');
  expect(keep().disabled).toBe(true);expect(send().disabled).toBe(true);
  const review=within(form).getByRole('group',{name:'Changes to send'});
  expect(review.textContent).toContain('1 box changed, 1 to correct');expect(within(review).getByRole('alert').textContent).toContain('Correct the red box first: Aadhaar number');
  // The emergency contact cannot be the employee's own mobile.
  fireEvent.change(within(form).getByLabelText(/^Emergency contact number/),{target:{value:'9000000001'}});
  expect(within(form).getByLabelText(/^Emergency contact number/).closest('label')!.textContent).toContain('own mobile number');
  fireEvent.change(within(form).getByLabelText(/^Emergency contact number/),{target:{value:'9000000002'}});
  fireEvent.change(aadhaar,{target:{value:'234567890124'}});
  expect(aadhaar.className).toBe('');expect(aadhaar.closest('label')!.textContent).toContain('Changed · was blank');
  expect(within(review).queryByRole('alert')).toBeNull();expect(review.textContent).toContain('2 boxes changed');expect(review.textContent).toContain('Aadhaar number: blank → 234567890124');
  await waitFor(()=>expect(keep().disabled).toBe(false));
  fireEvent.click(keep());
  await waitFor(()=>expect(calls.some(call=>call.method==='POST'&&!call.body?.action)).toBe(true));
  expect(calls.find(call=>call.method==='POST'&&!call.body?.action)!.body!.fields).toEqual({aadhaar:'234567890124',emergency:'9000000002'});
});

it('a number another employee already holds stops the change; a shared mobile only warns',async()=>{
  const calls=server({taken:{accountNo:{value:'40555666777',stop:true,message:'Account no. is already on CMLL70001 OTHER ONE (Sasti OC).'},mobile:{value:'9000000009',stop:false,message:'Mobile number is already on CMLL70001 OTHER ONE (Sasti OC). Check that it is this employee\'s own number.'}}});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  fireEvent.change(await within(form).findByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  fireEvent.change(within(form).getByLabelText(/^IFSC code/),{target:{value:'SBIN0001234'}});
  const account=within(form).getByLabelText(/^Account no\./) as HTMLInputElement;
  fireEvent.change(account,{target:{value:'40555666777'}});
  await waitFor(()=>expect(account.className).toBe('bad'),{timeout:3000});
  expect(account.closest('label')!.textContent).toContain('already on CMLL70001 OTHER ONE');
  expect(calls.find(call=>call.body?.action==='check')!.body!.fields).toEqual({accountNo:'40555666777'});
  expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(true);
  expect(within(within(form).getByRole('group',{name:'Sections of the form'})).getByRole('button',{name:'Bank details · 1 to correct'}).className).toBe('bad');
  // Another account: the answer for the old number no longer counts.
  fireEvent.change(account,{target:{value:'40555666778'}});
  expect(account.className).toBe('');await waitFor(()=>expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false));
  const mobile=within(form).getByLabelText(/^Mobile number/) as HTMLInputElement;
  fireEvent.change(mobile,{target:{value:'9000000009'}});
  await waitFor(()=>expect(mobile.closest('label')!.textContent).toContain('own number'),{timeout:3000});
  expect(mobile.className).toBe('miss');expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false);
});

it('the strip says what each block still lacks, and Show only missing leaves the blank, wrong and changed boxes',async()=>{
  server({more:{dob:'1990-06-14',fatherName:'RAM SAMPLE',marital:'Married',identMark:'Mole on chin',caste:'OBC'}});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByLabelText(/^Father's name/);
  const strip=within(form).getByRole('group',{name:'Sections of the form'});
  // One line of short tabs, never a <nav>: the app stretches a nav's buttons to the full width (29 Dec 2026).
  expect(strip.tagName).toBe('DIV');expect(within(strip).getByRole('button',{name:'Personal ✓'}).textContent).toBe('Personal✓');
  expect(within(strip).getByRole('button',{name:'Personal ✓'}).className).toBe('ok');
  expect(within(strip).getByRole('button',{name:/^Bank details · 4 missing$/}).className).toBe('miss');
  fireEvent.click(within(strip).getByLabelText('Show only missing'));
  expect(within(form).queryByLabelText(/^Father's name/)).toBeNull();expect(within(form).queryByRole('heading',{name:'Personal'})).toBeNull();
  expect(within(form).queryByLabelText(/^PAN/)).toBeNull();expect(within(form).getByLabelText(/^Bank name/)).toBeTruthy();
  // A box that is filled stays while it is a change of this form.
  fireEvent.change(within(form).getByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  expect(within(form).getByLabelText(/^Bank name/)).toBeTruthy();expect(within(strip).getByRole('button',{name:/^Bank details · 3 missing$/})).toBeTruthy();
  fireEvent.click(within(strip).getByLabelText('Show only missing'));
  expect(within(form).getByLabelText(/^Father's name/)).toBeTruthy();
});

it.each(['Regional HR Manager','Site manager'])('accepts the joining reference type %s and lists it as missing when cleared',async refType=>{
  server({more:{fatherName:'Sample Parent',refName:'Sample Referrer',refType}});panel();
  const type=await screen.findByLabelText(/^Reference type/) as HTMLSelectElement;
  const mandatory=screen.getByRole('group',{name:'Mandatory boxes'});
  expect(type.value).toBe(refType);
  expect(type.className).toBe('');
  expect(mandatory.textContent).not.toContain('Reference type');
  fireEvent.change(type,{target:{value:''}});
  expect(mandatory.textContent).toContain('Reference type');
  expect(type.className).toBe('miss');
  for(const name of ['Keep in waiting list','Send OTP to RHR'])expect((screen.getByRole('button',{name}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(type,{target:{value:'Supervisor'}});
  expect(mandatory.textContent).not.toContain('Reference type');
});

/* Bank accounts (owner, 30 Dec 2026): a bank on record is read only on the form; it is changed under Bank accounts, with
   the OTPs. A bank box that is still blank is filled on the form as before. */
it('the bank on record is read only on the form, a blank bank box is still filled, and Bank accounts opens the accounts',async()=>{
  const calls=server({more:{bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'}});panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByLabelText(/^Bank name/);
  for(const label of [/^Bank name/,/^Account no\./,/^IFSC code/])expect((within(form).getByLabelText(label) as HTMLInputElement).disabled).toBe(true);
  expect(within(form).getAllByText('On record: changed under Bank accounts (OTP)')).toHaveLength(3);
  expect((within(form).getByLabelText(/^Branch/) as HTMLInputElement).disabled).toBe(false);
  fireEvent.click(within(form).getByRole('button',{name:'Bank accounts'}));
  const box=await screen.findByRole('dialog',{name:'Bank accounts'});
  await within(box).findByRole('cell',{name:'State Bank'});
  expect(within(box).getByText('Active')).toBeTruthy();
  expect(calls.some(call=>call.url.includes('bank-accounts?person=p1'))).toBe(true);
  fireEvent.click(within(box).getByRole('button',{name:'Close bank accounts'}));
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Bank accounts'})).toBeNull());
  // 30 Dec 2026: Add second bank account opens the same window with Add bank account already open (passbook and OTPs as ever).
  fireEvent.click(within(form).getByRole('button',{name:'Add second bank account'}));
  const adding=await screen.findByRole('dialog',{name:'Bank accounts'});
  expect(await within(adding).findByRole('group',{name:'Add bank account'})).toBeTruthy();
});

it('with no bank on record the form offers no second bank account: the first is typed in the boxes',async()=>{
  server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByLabelText(/^Bank name/);
  expect(within(form).getByRole('button',{name:'Bank accounts'})).toBeTruthy();
  expect(within(form).queryByRole('button',{name:'Add second bank account'})).toBeNull();
});
