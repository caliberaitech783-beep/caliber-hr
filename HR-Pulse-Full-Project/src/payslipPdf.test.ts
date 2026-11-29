// @vitest-environment node
import {it,expect} from 'vitest';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {payslipPdf} from '../server/payslip-pdf.mjs';

/** The server's payslip PDF, opened by a real PDF reader (pdf.js): only with the employee's PAN. */
const day=(n:number)=>'2026-11-'+String(n).padStart(2,'0');
const slip={month:'2026-11',days:30,paidDays:28,hours:12,issuedAt:'2026-11-29T05:12:00Z',ref:'PSL/2026-11/CMLL00000',verifyCode:'7KQ2M9XD4P',signature:'3f9a1c0be47d22aa9013c4d5e6f70812',
  employee:{name:'Sample Employee',code:'CMLL00000',site:'Majri OC',designation:'Dumper Operator',department:'Operations'},
  rates:{basic:15000,hra:6000,fixedAllowance:3000},earnings:{basic:14000,hra:5600,fixedAllowance:2800,allowance:500,overtime:1200,bonus:0,incentive:0},
  deductions:{deduction:0,pf:1680,esic:0,pt:200,tds:0},gross:24100,withheld:1880,net:22220,
  attendance:{days:Array.from({length:30},(_,i)=>({date:day(i+1),code:[11,19].includes(i+1)?'A':'P'})),paidDays:28,locked:30,counts:{present:28,half:0,leave:0,od:0,ph:0,wo:0,absent:2,check:0,notLocked:0}},
  statutory:{uan:'101234567845',pfNo:'',esicNo:'',pan:'ABCPX****K',bank:'SBI',account:'XXXX4521',ifsc:'SBIN0001234',joiningDate:'2022-03-12'},
  employer:{pf:1680,esic:0,gratuity:673.4,ctc:26453.4},ytd:{from:'2026-04',to:'2026-11',months:8,gross:192800,net:177760,pf:13440,esic:0,pt:1600,tds:0}};
const read=async(data:Uint8Array,password?:string)=>{
  const doc=await getDocument({data,password,verbosity:0}).promise;
  const content=await (await doc.getPage(1)).getTextContent();
  return content.items.map(i=>'str' in i?i.str:'').join(' ');
};

it('opens only with the PAN and shows the payslip',async()=>{
  const pdf=payslipPdf(slip,{password:'abcpx1234k'});
  expect(new TextDecoder('latin1').decode(pdf).includes('22,220.00')).toBe(false);
  const text=await read(new Uint8Array(pdf),'ABCPX1234K');
  for(const part of ['CALIBER','PAYSLIP','November 2026','Sample Employee','ABCPX****K','Rs. 22,220.00','Rupees twenty-two thousand two hundred twenty only',
    'Monthly CTC','26,453.40','Absent on 11, 19 November 2026','Verification code 7KQ2M-9XD4P','Digitally signed by Caliber HR (HR Pulse) - signature 3F9A1C0BE47D22AA'])
    expect(text).toContain(part);
  await expect(read(new Uint8Array(pdf))).rejects.toThrow(/password/i);
  await expect(read(new Uint8Array(pdf),'ABCPX1234Q')).rejects.toThrow(/password/i);
});

it('a payslip without a password is an open PDF (only for tests)',async()=>{
  expect(await read(new Uint8Array(payslipPdf(slip)))).toContain('Rs. 22,220.00');
});
