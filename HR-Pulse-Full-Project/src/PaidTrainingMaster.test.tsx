import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import PaidTrainingMaster from './PaidTrainingMaster';

afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('finds a driver in Employee Master, saves a Paid Training form and cancels it with a reason',async()=>{
  let forms:Record<string,unknown>[] = [];
  const posts:{url:string;body:Record<string,unknown>}[] = [];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='POST') {
      const body = JSON.parse(String(options.body));
      posts.push({url,body});
      if (url.endsWith('/cancel')) { forms = []; return Response.json({cancelled:true}); }
      forms = [{id:'50000000-0000-4000-8000-000000000001',employeeId:'CMLL101',name:'DRIVER ONE',site:'Majri OB',department:'',designation:'TIPPER DRIVER',
        trainingType:body.trainingType,vehicle:body.vehicle,trainer:body.trainer,fromDate:body.fromDate,toDate:body.toDate,days:5,rate:500,amount:2500,remarks:'',
        addedBy:'hr-admin',addedAt:'2026-12-01T10:00:00Z',cancelledBy:'',cancelledAt:null,cancelReason:''}];
      return Response.json({added:true,id:forms[0].id,employeeId:'CMLL101',name:'DRIVER ONE',fromDate:body.fromDate,toDate:body.toDate,days:5,amount:2500});
    }
    if (url.includes('find=')) return Response.json({employees:[
      {employeeId:'CMLL101',name:'DRIVER ONE',site:'Majri OB',department:'',designation:'TIPPER DRIVER',status:'ACTIVE',driverOrOperator:true},
      {employeeId:'CMLL102',name:'STORE ONE',site:'Majri OB',department:'STORE',designation:'STORE KEEPER',status:'ACTIVE',driverOrOperator:false}]});
    return Response.json({forms,today:'2026-12-01'});
  }));
  render(<PaidTrainingMaster grant={'a'.repeat(43)}/>);
  expect(await screen.findByText('No paid training form yet.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'New Paid Training form'}));
  fireEvent.change(screen.getByLabelText('Employee ID or name'),{target:{value:'one'}});
  fireEvent.click(screen.getByRole('button',{name:/Find in Employee Master/}));
  const found = await screen.findByRole('list',{name:'Employees found'});
  // Staff are shown and cannot be chosen.
  expect(found).toHaveTextContent('Not a driver or operator');
  expect(within(found).queryByRole('button',{name:/STORE ONE/})).toBeNull();
  fireEvent.click(within(found).getByRole('button',{name:'Select DRIVER ONE (CMLL101)'}));
  expect(screen.getByLabelText('From')).toHaveValue('2026-12-01');
  fireEvent.change(screen.getByLabelText('Training type'),{target:{value:'New vehicle / equipment'}});
  fireEvent.change(screen.getByLabelText('Vehicle / equipment'),{target:{value:'Dumper'}});
  fireEvent.change(screen.getByLabelText('Trainer'),{target:{value:'R. Kumar'}});
  fireEvent.change(screen.getByLabelText('From'),{target:{value:'2026-11-25'}});
  fireEvent.change(screen.getByLabelText('To'),{target:{value:'2026-11-29'}});
  fireEvent.change(screen.getByLabelText('Rate per day (₹)'),{target:{value:'500'}});
  expect(screen.getByText('5 days · Amount ₹2,500.00')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Save Paid Training form/}));
  expect(await screen.findByText('Paid training saved for DRIVER ONE (CMLL101): 25-11-2026 to 29-11-2026, 5 days, ₹2,500.00.')).toBeInTheDocument();
  expect(posts[0]).toEqual({url:expect.stringMatching(/\/api\/paid-trainings$/),body:{employeeId:'CMLL101',trainingType:'New vehicle / equipment',vehicle:'Dumper',trainer:'R. Kumar',
    fromDate:'2026-11-25',toDate:'2026-11-29',rate:500,remarks:''}});
  const table = within(screen.getByRole('region',{name:'Paid training list'}));
  expect(await table.findByText('CMLL101')).toBeInTheDocument();
  const totals=within(screen.getByLabelText('Totals of the lines shown'));
  expect(totals.getByText('Training forms').nextElementSibling).toHaveTextContent('1');
  expect(totals.getByText('Amount').nextElementSibling).toHaveTextContent('₹2,500.00');
  fireEvent.click(table.getByRole('button',{name:'Cancel the paid training of DRIVER ONE'}));
  const confirm = screen.getByRole('button',{name:'Confirm cancel'});
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText('Reason for cancelling'),{target:{value:'Training postponed'}});
  fireEvent.click(confirm);
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toEqual({url:expect.stringMatching(/\/api\/paid-trainings\/50000000-0000-4000-8000-000000000001\/cancel$/),body:{reason:'Training postponed'}});
  expect(await screen.findByText(/is cancelled\. It stays under With cancelled\./)).toBeInTheDocument();
});
