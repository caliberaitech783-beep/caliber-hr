import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import BiometricExceptionMaster from './BiometricExceptionMaster';

afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('finds an employee in Employee Master, adds them to the exception list and takes them off again',async()=>{
  let entries:Record<string,unknown>[] = [];
  const posts:{url:string;body:Record<string,unknown>}[] = [];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='POST') {
      const body = JSON.parse(String(options.body));
      posts.push({url,body});
      if (url.endsWith('/remove')) { entries = []; return Response.json({removed:true,lastDay:'2026-11-27'}); }
      entries = [{id:'40000000-0000-4000-8000-000000000001',employeeId:'CMLL101',name:'STORE KEEPER ONE',site:'Majri OB',department:'STORE',designation:'STORE KEEPER',
        fromDate:body.fromDate,toDate:'',reason:body.reason,addedBy:'hr-admin',addedAt:'2026-11-28T10:00:00Z',removedBy:'',removedAt:null,removeReason:''}];
      return Response.json({added:true,id:entries[0].id,employeeId:'CMLL101',name:'STORE KEEPER ONE',fromDate:body.fromDate});
    }
    if (url.includes('find=')) return Response.json({employees:[
      {employeeId:'CMLL101',name:'STORE KEEPER ONE',site:'Majri OB',department:'STORE',designation:'STORE KEEPER',status:'ACTIVE',onList:false,driver:false},
      {employeeId:'CMLL102',name:'DRIVER ONE',site:'Majri OB',department:'',designation:'TIPPER DRIVER',status:'',onList:false,driver:true}]});
    return Response.json({entries,today:'2026-11-28',canEdit:true});
  }));
  render(<BiometricExceptionMaster grant={'a'.repeat(43)}/>);
  expect(await screen.findByText('No employee is on the exception list. Everyone follows the biometric process.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Add employee'}));
  fireEvent.change(screen.getByLabelText('Employee ID or name'),{target:{value:'one'}});
  fireEvent.click(screen.getByRole('button',{name:/Find in Employee Master/}));
  const found = await screen.findByRole('list',{name:'Employees found'});
  // A driver is shown and cannot be chosen: attendance comes from the trip card.
  expect(found).toHaveTextContent('CMLL102 DRIVER ONE');
  expect(found).toHaveTextContent('Driver: attendance from trip card');
  expect(within(found).queryByRole('button',{name:/DRIVER ONE/})).toBeNull();
  fireEvent.click(within(found).getByRole('button',{name:'Select STORE KEEPER ONE (CMLL101)'}));
  expect(screen.getByLabelText('From date')).toHaveValue('2026-11-28');
  expect(screen.getByLabelText('To date')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('From date'),{target:{value:'2026-11-24'}});
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Works from the stores office'}});
  fireEvent.click(screen.getByRole('button',{name:/Add to exception list/}));
  expect(await screen.findByText(/STORE KEEPER ONE \(CMLL101\) is exempt from biometric punching from 24-11-2026\. Attendance will be marked present by the system\./)).toBeInTheDocument();
  expect(posts[0]).toEqual({url:expect.stringMatching(/\/api\/biometric-exceptions$/),body:{employeeId:'CMLL101',fromDate:'2026-11-24',toDate:'',reason:'Works from the stores office'}});
  const table = within(screen.getByRole('region',{name:'Biometric exception list'}));
  expect(await table.findByText('CMLL101')).toBeInTheDocument();
  expect(table.getByText('On the list')).toBeInTheDocument();
  expect(screen.getByText('1 employee on the list')).toBeInTheDocument();
  // Removing asks why first.
  fireEvent.click(table.getByRole('button',{name:'Remove STORE KEEPER ONE from the exception list'}));
  const confirm = screen.getByRole('button',{name:'Confirm removal'});
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText('Reason for removing'),{target:{value:'Back on site duty'}});
  fireEvent.click(confirm);
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toEqual({url:expect.stringMatching(/\/api\/biometric-exceptions\/40000000-0000-4000-8000-000000000001\/remove$/),body:{reason:'Back on site duty'}});
  expect(await screen.findByText(/is off the exception list\. Exempt up to 27-11-2026; from today biometric punching applies again\./)).toBeInTheDocument();
});

it('sends the To date, shows it as Exempt up to, and counts an entry whose To date has passed as ended',async()=>{
  const entry=(id:string,employeeId:string,name:string,toDate:string)=>({id,employeeId,name,site:'Majri OB',department:'STORE',designation:'STORE KEEPER',
    fromDate:'2026-11-01',toDate,reason:'Works from the stores office',addedBy:'hr-admin',addedAt:'2026-11-01T10:00:00Z',removedBy:'',removedAt:null,removeReason:''});
  const posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='POST') {
      const body=JSON.parse(String(options.body));posts.push(body);
      return Response.json({added:true,id:'x',employeeId:'CMLL103',name:'THREE',fromDate:body.fromDate,toDate:body.toDate});
    }
    if (url.includes('find=')) return Response.json({employees:[{employeeId:'CMLL103',name:'THREE',site:'Majri OB',department:'STORE',designation:'CLERK',status:'ACTIVE',onList:false,driver:false}]});
    return Response.json({entries:[entry('1','CMLL101','RUNNING','2026-12-10'),entry('2','CMLL102','ENDED','2026-11-20')],today:'2026-11-28',canEdit:true});
  }));
  render(<BiometricExceptionMaster grant={'a'.repeat(43)}/>);
  const table=within(await screen.findByRole('region',{name:'Biometric exception list'}));
  expect(await table.findByText('10-12-2026')).toBeInTheDocument();
  expect(table.queryByText('20-11-2026')).toBeNull();
  expect(screen.getByText('1 employee on the list')).toBeInTheDocument();
  // An entry whose To date has passed is under Ended, with its status on the line.
  fireEvent.click(screen.getByRole('button',{name:'Ended · 1'}));
  expect(table.getByText('20-11-2026')).toBeInTheDocument();
  expect(table.getByText('Ended')).toBeInTheDocument();
  expect(table.queryByText('10-12-2026')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'On the list · 1'}));
  fireEvent.click(screen.getByRole('button',{name:'Add employee'}));
  fireEvent.change(screen.getByLabelText('Employee ID or name'),{target:{value:'three'}});
  fireEvent.click(screen.getByRole('button',{name:/Find in Employee Master/}));
  fireEvent.click(await screen.findByRole('button',{name:'Select THREE (CMLL103)'}));
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Works from the office'}});
  fireEvent.change(screen.getByLabelText('To date'),{target:{value:'2026-11-27'}});
  expect(screen.getByRole('button',{name:/Add to exception list/})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('To date'),{target:{value:'2026-12-15'}});
  fireEvent.click(screen.getByRole('button',{name:/Add to exception list/}));
  expect(await screen.findByText(/exempt from biometric punching from 28-11-2026 to 15-12-2026\. .*after that day biometric punching applies again\./)).toBeInTheDocument();
  expect(posts[0]).toEqual({employeeId:'CMLL103',fromDate:'2026-11-28',toDate:'2026-12-15',reason:'Works from the office'});
});
