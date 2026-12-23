import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import ProbationEvaluation from './ProbationEvaluation';
import {api} from './api';

/* Employee Master › Probation Evaluation (owner, 23 Dec 2026): the form in a frame and the register. */
vi.mock('./api',()=>({api:vi.fn()}));
const row=(extra:object={})=>({id:'e1',no:'PE/26-27/0001',employeeId:'CMLL1001',name:'Ramesh Kumar',site:'Majri OB',department:'Operations',designation:'Dumper Operator',status:'OPEN',statusText:'In progress',
 total:19,recommendation:'Confirm',finalDecision:'',finalStatus:'Pending HOD approval',dueDate:'2026-11-24',effectiveDate:'',addedBy:'sitehr',savedBy:'sitehr',savedAt:'2026-12-23T06:00:00Z',submittedBy:'sitehr',version:2,waiting:'hod',waitingWith:['majripm'],canDecide:false,office:false,approval:null,...extra});
const ALL=[row(),row({id:'e2',no:'PE/26-27/0002',employeeId:'CMLL1002',name:'Sunil Das',status:'DRAFT',statusText:'Draft',total:0,recommendation:'',finalStatus:'Draft',dueDate:'',waiting:'',waitingWith:[]}),
 row({id:'e3',no:'PE/26-27/0003',employeeId:'CMLL1003',name:'Anita Rao',status:'CLOSED',statusText:'Closed',finalDecision:'Extend',finalStatus:'Ready for HR',effectiveDate:'2026-11-25',waiting:'',waitingWith:[]})];
let rows=[...ALL],posts:Record<string,unknown>[]=[],gets:string[]=[];
beforeEach(()=>{posts=[];gets=[];rows=[...ALL];vi.restoreAllMocks();vi.mocked(api).mockImplementation(async(_g,path,method,body)=>{
 if(method==='POST'){const b=body as Record<string,unknown>;posts.push(b);
  if(b.action==='delete'){rows=rows.filter(r=>r.id!==b.id);return {deleted:true};}
  return {saved:true,evaluation:{...row(),fields:b.fields}};}
 gets.push(path);
 if(path==='probation')return {today:'2026-12-23',evaluations:rows};
 if(path.startsWith('probation?id='))return {evaluation:{...row(),fields:{employeeId:'CMLL1001'}}};
 if(path.startsWith('probation?find='))return {found:true,person:{employeeId:'CMLL1001',name:'Ramesh Kumar'}};
 throw new Error('unexpected '+path);});});

it('shows the form in a frame and gives it the rules, the lookup and the save',async()=>{
 render(<ProbationEvaluation grant="g"/>);
 expect(await screen.findByTitle('Probation evaluation form')).toHaveAttribute('src','./probation-evaluation-form.html');
 await waitFor(()=>expect(screen.getByRole('button',{name:'2 · Register (3)'})).toBeInTheDocument());
 const bridge=window.hrProbation!;
 expect(bridge.rules.derive({progressInWork:'4'}).total).toBe(4);
 await bridge.find('CMLL 1001','employee');
 expect(gets).toContain('probation?find=CMLL%201001&kind=employee');
 const saved=await bridge.save({id:'',version:0,submit:true,fields:{employeeId:'CMLL1001'}});
 expect(saved.evaluation.no).toBe('PE/26-27/0001');
 expect(posts[0]).toEqual({action:'save',id:undefined,version:0,submit:true,fields:{employeeId:'CMLL1001'}});
 await bridge.decide({id:'e1',version:2,step:'hod',decision:'Approved',recommendation:'',extensionPeriod:'',remarks:''});
 expect(posts[1]).toEqual({action:'decide',id:'e1',version:2,step:'hod',decision:'Approved',recommendation:'',extensionPeriod:'',remarks:''});
 await waitFor(()=>expect(gets.filter(p=>p==='probation').length).toBe(3));   // the register is read again after a save
});

it('lists every evaluation with its stage; a draft can be deleted, a closed one only viewed',async()=>{
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ProbationEvaluation grant="g"/>);
 fireEvent.click(await screen.findByRole('button',{name:'2 · Register (3)'}));
 const list=screen.getByRole('region',{name:'Register of probation evaluations'});
 expect(within(list).getByText('Pending HOD approval')).toBeInTheDocument();
 expect(within(list).getByText('with majripm')).toBeInTheDocument();
 expect(within(list).getAllByText('19 / 24')).toHaveLength(2);   // a draft with no rating shows none
 expect(within(list).getByText('Extend probation')).toBeInTheDocument();
 expect(within(list).getByRole('button',{name:'Open PE/26-27/0003'})).toHaveTextContent('View');
 expect(within(list).queryByRole('button',{name:'Delete draft PE/26-27/0001'})).toBeNull();
 fireEvent.change(screen.getByRole('searchbox',{name:'Search probation evaluations'}),{target:{value:'sunil'}});
 expect(within(list).queryByText('Ramesh Kumar')).toBeNull();
 fireEvent.click(within(list).getByRole('button',{name:'Delete draft PE/26-27/0002'}));
 await screen.findByText('Draft PE/26-27/0002 of Sunil Das deleted.');
 expect(posts).toEqual([{action:'delete',id:'e2'}]);
});

it('opens an evaluation from the register on the form',async()=>{
 render(<ProbationEvaluation grant="g"/>);
 fireEvent.click(await screen.findByRole('button',{name:'2 · Register (3)'}));
 fireEvent.click(screen.getByRole('button',{name:'Open PE/26-27/0001'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'1 · Evaluation form'})).toHaveAttribute('aria-pressed','true'));
 expect(gets).toContain('probation?id=e1');
 expect((await window.hrProbation!.start())?.no).toBe('PE/26-27/0001');   // handed to the form once
 expect(await window.hrProbation!.start()).toBeNull();
});

it('a login that only approves (a PM as HOD) sees the register of what waits for it, and no New evaluation',async()=>{
 vi.mocked(api).mockImplementation(async(_g,path)=>{if(path==='probation')return {approverOnly:true,evaluations:[row({canDecide:true})]};throw new Error('unexpected '+path);});
 render(<ProbationEvaluation grant="g"/>);
 const list=await screen.findByRole('region',{name:'Register of probation evaluations'});
 expect(within(list).getByRole('button',{name:'Open PE/26-27/0001'})).toHaveTextContent('Decide');
 expect(screen.queryByRole('button',{name:/New evaluation/})).toBeNull();
 expect(screen.getByRole('button',{name:'2 · Register (1) · 1 for you'})).toHaveAttribute('aria-pressed','true');
 expect(window.hrProbation!.approverOnly).toBe(true);
});
