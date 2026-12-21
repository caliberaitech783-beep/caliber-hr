import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';

/* The employee's form on the person card (owner, 21 Dec 2026): it opens with the card, the missing boxes are marked,
   Save sends only the boxes that changed and the card is read again. Drawn through the real panel. The person is made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const values={designation:'TIPPER DRIVER',uan:'',pan:'',bankName:'',ifscCode:'',branch:'',accountNo:'',vtcNo:'',vtcTill:'',refType:'',refName:''};

function server({form=true,refuse='',licence=false}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];let saved=false;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('dashboard/list'))return Response.json({title:'SAMPLE DRIVER',columns:[],rows:[],total:0,detail:{name:'SAMPLE DRIVER',sub:'CMLL90011 · TIPPER DRIVER · Dhoptala OC',chips:[{text:'Active',tone:'good'}],
      sections:[{title:'Identity and statutory',items:[{label:'Bank account',value:saved?'On record':'Missing',tone:saved?'good':'warn'}]}],...(form?{form:'p1'}:{})}});
    if(url.includes('person-form')&&method==='GET')return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',gone:false,source:'Imported from Excel'},
      values:saved?{...values,bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'}:values,line:3,form:null,referenceTypes:['Employee','Walk-in'],today:'2026-12-21',...(licence?{licence:{dlNo:'',dlTillLabel:'',expired:false}}:{})});
    if(url.includes('licence-updates')&&method==='GET'&&url.includes('person='))return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',designation:'TIPPER DRIVER',dlNo:'',dlTill:'',dlTillLabel:''},rhr:['Virat Singh'],pending:null,minutes:15,today:'2026-12-21',firstEntry:true});
    if(url.includes('licence-updates')&&body?.action==='request')return Response.json({saved:true,first:true,code:'CMLL90011',name:'SAMPLE DRIVER',dlNo:'MH34 20240091234',dlTill:'2046-12-20',dlTillLabel:'20-12-2046'});
    if(url.includes('person-form')){if(refuse)return Response.json({error:refuse},{status:400});saved=true;return Response.json({saved:true,code:'CMLL90011',name:'SAMPLE DRIVER',fields:['Bank name','IFSC code','Account no.']});}
    return Response.json({});
  }));
  return calls;
}
const panel=()=>render(<div className="dash"><Drill grant={grant} first={{k:'person',id:'p1'}} from="Overview" month="" site="" close={()=>{}}/></div>);

it('the form opens with the card, marks what is missing, and saves only the changed boxes to Employee Master',async()=>{
  const calls=server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'});
  await within(form).findByLabelText(/^Designation/);
  expect(within(form).getByRole('alert').textContent).toContain('No bank details');
  expect((within(form).getByLabelText(/^Designation/) as HTMLInputElement).value).toBe('TIPPER DRIVER');
  expect(within(form).getAllByText('Missing: enter it here').length).toBe(8);
  const save=within(form).getByRole('button',{name:'Save to Employee Master'}) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(within(form).getByLabelText(/^Bank name/),{target:{value:'State Bank'}});
  fireEvent.change(within(form).getByLabelText(/^IFSC code/),{target:{value:'sbin0001234'}});
  fireEvent.change(within(form).getByLabelText(/^Account no\./),{target:{value:'3012 3456789'}});
  expect((within(form).getByLabelText(/^IFSC code/) as HTMLInputElement).value).toBe('SBIN0001234');
  expect(form.textContent).toContain('3 boxes changed');
  fireEvent.click(save);
  await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('Saved: Bank name, IFSC code, Account no. of CMLL90011 SAMPLE DRIVER'));
  const sent=calls.find(call=>call.method==='POST')!;
  expect(sent.body).toEqual({person:'p1',line:3,form:null,fields:{bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789'}});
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
  fireEvent.click(within(form).getByRole('button',{name:'Save to Employee Master'}));
  await waitFor(()=>expect(within(form).getAllByRole('alert').some(one=>one.textContent==='UAN is 12 digits.')).toBe(true));
  expect(screen.queryByText(/^Saved:/)).toBeNull();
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
