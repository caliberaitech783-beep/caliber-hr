import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import ApprovalMaster from './ApprovalMaster';

/* Approval Master › Loan (owner, 15 Dec 2026): Office HR → RHR → Director for every site. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const grant='a'.repeat(43);
const sites=[
 {id:'1',code:'CMLL-HO',name:'Chandrapur HO',route:{officeHr:[],rhr:[],directors:['mohitchadda','manishchadda','rahulchadda']},source:'suggested',ready:false,updatedBy:'',updatedAt:null},
 {id:'2',code:'NCL-JAYANT',name:'Jayant OB',route:{officeHr:['jayanthr'],rhr:['vinodpinjarkar'],directors:['mohitchadda','manishchadda','rahulchadda']},source:'suggested',ready:true,updatedBy:'',updatedAt:null},
 {id:'3',code:'WCL-MAJRI',name:'Majri OC',route:{officeHr:['majrihr'],rhr:['viratsingh'],directors:['manishchadda']},source:'saved',ready:true,updatedBy:'hrhead',updatedAt:'2026-12-15T05:00:00Z'},
];
it('the Loan tab lists every site with its Office HR, RHR and Director, and saves a site',async()=>{
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(String(url).includes('loan-flows')){
      if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({saved:true});}
      return Response.json({canWrite:true,sites});
    }
    return Response.json({});
  }));
  render(<ApprovalMaster grant={grant}/>);
  fireEvent.click(screen.getByRole('button',{name:'Loan'}));
  const table=within(await screen.findByRole('table',{name:'Loan approvers by site'}));
  expect(screen.getByText('2 of 3 ready')).toBeInTheDocument();
  expect(screen.getByRole('list',{name:'Loan approval route'})).toHaveTextContent('Office HR (of the site)RHRDirector – final, any one');
  expect(table.getByLabelText('RHR for Jayant OB')).toHaveValue('vinodpinjarkar');
  expect(table.getByText('Not set')).toBeInTheDocument();
  expect(table.getByRole('button',{name:'Save Chandrapur HO'})).toBeDisabled();
  expect(table.getByRole('button',{name:'Save Majri OC'})).toBeDisabled();
  fireEvent.change(table.getByLabelText('Office HR for Chandrapur HO'),{target:{value:'hohr'}});
  fireEvent.change(table.getByLabelText('RHR for Chandrapur HO'),{target:{value:'viratsingh'}});
  fireEvent.click(table.getByRole('button',{name:'Save Chandrapur HO'}));
  await waitFor(()=>expect(posts).toEqual([{code:'CMLL-HO',officeHr:'hohr',rhr:'viratsingh',directors:'mohitchadda, manishchadda, rahulchadda'}]));
  expect(await screen.findByText('Chandrapur HO: loan approvers saved.')).toBeInTheDocument();
});
