import {act,fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import EmployeeLocation from './EmployeeLocation';
import {api} from './api';
import {rejoinFormFields,tooEarlyMessage} from './RejoinStep';

vi.mock('./paddleOcr',()=>({readPaddlePasses:vi.fn(async()=>({text:'',warning:''})),readPaddleText:vi.fn(async()=>'')}));
vi.mock('./api',async importOriginal=>({...await importOriginal<typeof import('./api')>(),api:vi.fn()}));

const previous={id:'employee-1',kind:'employees',code:'CMLL21001',name:'Sample Kumar',status:'ACTIVE',version:2,updated_at:'',data:{officeData:{'Full Name *':'Sample Kumar','Mobile *':'9000000001','Bank Account No':'123456789012','IFSC Code':'SBIN0001234','Family Member Name':'Parent One | Child Two','Relationship':'Mother | Son','Exit Date':'2026-01-31','Reason for Exit':'Resigned','Monthly Gross Salary':'21000'}}};
beforeEach(()=>{vi.mocked(api).mockReset();vi.mocked(api).mockImplementation(async(_grant,path)=>(String(path).startsWith('records/employees?')?{rows:[previous]}:{}) as never);});

const box=(name:string)=>document.querySelector(`[name="${name}"]`) as HTMLInputElement;

it('rejoins step by step: previous record, 3-month rule, then the joining steps with salary',async()=>{
 render(<EmployeeLocation/>);
 fireEvent.click(screen.getByRole('button',{name:'Rejoining Form'}));
 for(const [index,step] of ['Upload Aadhaar Card','Previous Service','Joining & Personal Details','Educational Details','Family Details','Previous Work Experience','Assets','Document Checklist'].entries())expect(screen.getByRole('button',{name:new RegExp(`^${index+1}\\s*${step}`)})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:/^2\s*Previous Service/}));
 fireEvent.change(screen.getByLabelText('Old Employee ID or Aadhaar'),{target:{value:'cmll21001'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Find'}));});
 expect(screen.getByLabelText('Previous exit date')).toHaveValue('2026-01-31');
 expect(screen.getByLabelText('Reason for exit')).toHaveValue('Resigned');
 expect(screen.getByLabelText('Previous monthly gross')).toHaveValue('21000');
 expect(box('Mobile').value).toBe('9000000001');
 expect(box('Account No').value).toBe('123456789012');
 expect(box('Family Member Name 2').value).toBe('Child Two');
 expect(box('Employee Code').value).toBe('');
 expect(box('Monthly Gross Salary').value).toBe('');
 expect(screen.getByRole('heading',{name:'Salary Details',hidden:true})).toBeTruthy();

 fireEvent.change(screen.getByLabelText('New joining date'),{target:{value:'2026-04-29'}});
 expect(screen.getByText('Not eligible yet – 3 months not completed')).toBeTruthy();
 expect(box('Joining Date').value).toBe('2026-04-29');
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 expect(screen.getByRole('alert')).toHaveTextContent('This employee can rejoin only from 30-04-2026');
 fireEvent.change(screen.getByLabelText('New joining date'),{target:{value:'2026-04-30'}});
 expect(screen.getByText('3 months completed – eligible to re-join')).toBeTruthy();
});

it('counts 3 calendar months and copies only what belongs to the person',()=>{
 expect(tooEarlyMessage('2026-03-15','2026-06-14')).toContain('15-06-2026');
 expect(tooEarlyMessage('2026-03-15','2026-06-15')).toBe('');
 const fields=rejoinFormFields({'Employee Code':'CMLL1','Site *':'Majri OB','Joining Date *':'2020-01-01','Monthly Gross Salary':'1','PAN No.':'ABCDE1234F'});
 expect(fields).toEqual({'PAN No.':'ABCDE1234F'});
});
