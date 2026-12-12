import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import OtherIncomeDeductions from './OtherIncomeDeductions';
import {pulsePath} from './bridge';

/* Other Income & Deductions as HR Pulse's own page: Pulse-II's entries, read and changed through HR Pulse's server. */
const people=[{number:'9001',employeeId:'CMPL9001',name:'Asha Rao',department:'Operations',scheme:'HPC'},{number:'9002',employeeId:'CMPL9002',name:'Bina Das',department:'Office',scheme:'FIX'}];
let entries=[{number:'9001',name:'Asha Rao',otherIncome:2500,otherDeduction:0,remark:'Arrears',date:'2026-12-10',by:'Office HR',deleteId:'7'}];
const calls:{path:string;body:any}[]=[];
beforeEach(()=>{
 calls.length=0;entries=[{number:'9001',name:'Asha Rao',otherIncome:2500,otherDeduction:0,remark:'Arrears',date:'2026-12-10',by:'Office HR',deleteId:'7'}];
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=new URL(String(input)),path=url.pathname.replace(/^.*\/api\/pulse-salary/,''),body=init?.body?JSON.parse(String(init.body)):null;
  calls.push({path,body});
  expect((init?.headers as Record<string,string>).Authorization).toBe('Bearer grant');
  const answer=path===''?{sites:[{site:'Majri OC',role:{prepare:true},runs:{}},{site:'View Only',role:{view:true}}]}
   :path==='/master'?{people}:path==='/adjustments'?{entries}
   :path==='/other-adjustments'?(body.remark==='refuse'?null:(entries=[...entries,{number:body.number,name:'Bina Das',otherIncome:Number(body.otherIncome),otherDeduction:0,remark:body.remark,date:body.date,by:'You',deleteId:'8'}],{number:body.number,name:'Bina Das'}))
   :path==='/other-adjustments/delete'?{}:null;
  return answer?new Response(JSON.stringify(answer),{status:200}):new Response(JSON.stringify({error:'SC-0042 is saved: send it back to Office HR first.'}),{status:409});
 }));
});
afterEach(()=>vi.unstubAllGlobals());

test('the screen\'s salary addresses are HR Pulse\'s own',()=>{
 expect(pulsePath('/api/salary?month=2026-12')).toMatch(/\/api\/pulse-salary\?month=2026-12$/);
 expect(pulsePath('/api/salary/review/otp')).toMatch(/\/api\/pulse-salary\/review\/otp$/);
});

test('shows the location\'s entries with totals, saves one and deletes one',async()=>{
 render(<OtherIncomeDeductions grant="grant"/>);
 // Only a location the login prepares salary for is offered; the only one is opened by itself.
 const table=await screen.findByRole('table');
 expect(screen.queryByRole('option',{name:'View Only'})).toBeNull();
 expect(within(table).getByText('Asha Rao')).toBeTruthy();
 expect(within(table).getByText('Total · 1 entry')).toBeTruthy();
 expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(1);

 fireEvent.change(screen.getByLabelText(/Employee \(name or ID\)/),{target:{value:'Bina Das · CMPL9002'}});
 expect(screen.getByLabelText('Salary scheme')).toHaveValue('Non-HPC (Fixed)');
 fireEvent.change(screen.getByLabelText('Other income (₹)'),{target:{value:'900'}});
 fireEvent.change(screen.getByLabelText('Remark *'),{target:{value:'Night duty'}});
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 expect(await screen.findByText('Bina Das was saved for '+new Date().toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'Asia/Kolkata'})+'.')).toBeTruthy();
 const saved=calls.find(call=>call.path==='/other-adjustments')!;
 expect(saved.body).toMatchObject({site:'Majri OC',number:'9002',otherIncome:'900',remark:'Night duty'});
 expect(await screen.findByText('Total · 2 entries')).toBeTruthy();

 fireEvent.click(screen.getByRole('button',{name:'Delete entry for Asha Rao'}));
 fireEvent.click(screen.getByRole('button',{name:'Confirm delete'}));
 await waitFor(()=>expect(calls.find(call=>call.path==='/other-adjustments/delete')?.body).toMatchObject({site:'Majri OC',number:'9001',deleteId:'7'}));
 expect(await screen.findByText(/Entry for Asha Rao was deleted/)).toBeTruthy();
});

test('Pulse-II\'s refusal is shown in its own words',async()=>{
 render(<OtherIncomeDeductions grant="grant"/>);
 await screen.findByRole('table');
 fireEvent.change(screen.getByLabelText(/Employee \(name or ID\)/),{target:{value:'Bina Das · CMPL9002'}});
 fireEvent.change(screen.getByLabelText('Other income (₹)'),{target:{value:'5'}});
 fireEvent.change(screen.getByLabelText('Remark *'),{target:{value:'refuse'}});
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('SC-0042 is saved: send it back to Office HR first.');
});
