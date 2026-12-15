import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import Compliance from './Compliance';
import * as api from './api';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const pf={code:'PF_ECR',name:'PF ECR and challan',law:'Code on Social Security',frequency:'monthly',makes:'ECR',registration:'PF',confirm:false,prepares:'Office HR',checks:'Regional HR',sort:2};
const reg={id:'r1',kind:'PF',number:'NGNAG0012345',title:'',siteIds:[]};
const overview={month:'2026-11',today:'2026-12-12',headOffice:true,payroll:true,rhr:false,sites:[{id:'s1',name:'Jayant OB',code:'NCL-JAYANT',coal:true}],kinds:{PF:'PF establishment code'},gratuity:[],
 tiles:{over:1,due:0,done:0,wait:0,setup:0,ending:2,gaps:5,overLicence:1},
 lines:[{key:'PF_ECR|r1|2026-11',task:pf,registration:reg,period:'2026-11',periodLabel:'Nov 2026',due:'2026-12-15',status:'due',steps:1,of:6,filing:null}]};
let filing:Record<string,unknown>|null=null;
const filingView=()=>({task:{...pf,rateNote:'12%',rates:{}},registration:reg,period:'2026-11',periodLabel:'Nov 2026',due:'2026-12-15',status:'due',today:'2026-12-12',payroll:true,filing,
 live:{sites:['Jayant OB'],sources:[{site:'Jayant OB',sheets:[{scheme:'HPC',calcNo:'SC-1',stage:'Approved',lines:2,approved:true,error:'',missing:false}],slips:0,lockedDays:30,monthDays:30}],
  ready:{ready:true,approved:true,locked:true},twice:[],people:1,employee:1800,employer:1800,amount:3600,leftOut:[{code:'CMPL102',name:'B',site:'Jayant OB',reason:'No UAN on Employee Master',amount:900}]}});

it('shows the tiles, opens a filing and walks it through its steps',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.spyOn(api,'downloadBlob').mockImplementation(()=>{});
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);
      if(body.action==='checkPeople')filing={id:'f1',status:'OPEN',peopleCheckedBy:'officehr',peopleCheckedAt:'2026-12-12T05:00:00Z',figures:null,history:[],version:2,hasFile:false};
      if(body.action==='makeFile'){filing={...filing,fileMadeBy:'officehr',fileMadeAt:'2026-12-12T05:10:00Z',figures:{people:1,employee:1800,employer:1800,amount:3600,leftOut:[],twice:0},version:3};
        return Response.json({filing,file:{name:'ECR.txt',kind:'text',text:'100123456789#~#A'},figures:filing.figures});}
      if(body.action==='record')filing={...filing,status:'WITH_RHR',reference:body.reference,paidOn:body.paidOn,amount:body.amount,recordedBy:'officehr',recordedAt:'2026-12-12T06:00:00Z',hasFile:true,fileName:'c.pdf',version:4};
      return Response.json({filing});}
    if(url.includes('view=filing'))return Response.json(filingView());
    return Response.json(overview);
  }));
  render(<Compliance grant={'a'.repeat(43)} profile={{actor:'officehr'} as never} modules={{}} notice={()=>{}}/>);
  expect(await screen.findByRole('button',{name:/Licences ending within 60 days/})).toHaveTextContent('2');
  expect(screen.getByRole('tab',{name:/Employee checks/})).toHaveTextContent('5');
  fireEvent.click(screen.getByText('PF ECR and challan'));
  const panel=await screen.findByRole('dialog',{name:'PF ECR and challan'});
  expect(await within(panel).findByText('No UAN on Employee Master')).toBeInTheDocument();
  // The file cannot be made before the people are checked.
  expect(within(panel).getByRole('button',{name:/Download PF ECR/})).toBeDisabled();
  fireEvent.click(within(panel).getByRole('button',{name:'Checked: go on'}));
  await waitFor(()=>expect(within(panel).getByRole('button',{name:/Download PF ECR/})).toBeEnabled());
  fireEvent.click(within(panel).getByRole('button',{name:/Download PF ECR/}));
  await waitFor(()=>expect(api.downloadBlob).toHaveBeenCalledWith('ECR.txt',expect.any(Blob)));
  fireEvent.change(within(panel).getByLabelText('TRRN'),{target:{value:'TRRN123'}});
  fireEvent.change(within(panel).getByLabelText('Paid / filed on'),{target:{value:'2026-12-11'}});
  fireEvent.change(within(panel).getByLabelText('Amount paid (₹)'),{target:{value:'3500'}});
  expect(within(panel).getByLabelText(/Why it differs from ₹3,600/)).toBeInTheDocument();
  fireEvent.change(within(panel).getByLabelText('Amount paid (₹)'),{target:{value:'3600'}});
  const file=new File(['%PDF-1.4'],'c.pdf',{type:'application/pdf'});
  fireEvent.change(within(panel).getByLabelText('Challan PDF'),{target:{files:[file]}});
  fireEvent.click(within(panel).getByRole('button',{name:'Save and send to Regional HR'}));
  expect(await within(panel).findByText('Recorded and sent to Regional HR.')).toBeInTheDocument();
  const record=posts.find(p=>p.action==='record') as {reference:string;amount:number;file:{name:string;data:string}};
  expect([record.reference,record.amount,record.file.name]).toEqual(['TRRN123',3600,'c.pdf']);
  expect(atob(record.file.data)).toBe('%PDF-1.4');
  expect(posts.map(p=>p.action)).toEqual(['checkPeople','makeFile','record']);
});
