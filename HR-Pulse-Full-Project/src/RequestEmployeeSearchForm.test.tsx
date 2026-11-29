import '@testing-library/jest-dom/vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {Records} from './Modules';
// @ts-expect-error The runtime module schema is shared JavaScript.
import {modules} from '../server/modules.mjs';

afterEach(()=>vi.unstubAllGlobals());

for(const kind of ['leaveRequests','outDutyRequests'])it(`searches site employees and autofills ${kind} after a real selection`,async()=>{
  const employees=[
    {id:'employee-a',kind:'requestEmployees',code:'CMLL1002',name:'Apurva Kopulwar',site_id:'site-a'},
    {id:'employee-b',kind:'requestEmployees',code:'CMLL2003',name:'Bansh Patel',site_id:'site-b'},
  ];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if(url.includes('request-preview')){
      const employee=employees.find(e=>e.id===new URL(url).searchParams.get('employeeId'))!;
      return Response.json({employee:{name:employee.name,siteId:employee.site_id,companyId:'company',department:'Workshop',designation:'Mechanic'},route:[],routeNote:''});
    }
    return Response.json(url.endsWith('/lookups')?[...employees,
      {id:'site-a',kind:'sites',code:'SITE-A',name:'Majri OC'},
      {id:'site-b',kind:'sites',code:'SITE-B',name:'Sasti OC'},
      {id:'company',kind:'companies',code:'CMLL',name:'Caliber'},
    ]:{rows:[],total:0,page:1,pageSize:50});
  }));
  const module={...modules[kind],canWrite:true,fields:modules[kind].fields.map((field:{key:string})=>field.key==='employeeId'?{...field,reference:'requestEmployees'}:field)};
  render(<Records grant="test" kind={kind} module={module} actionLabel="Apply" notice={()=>{}}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Apply'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Apply'}));
  const input=screen.getByRole('combobox',{name:'Employee ID'});
  fireEvent.change(input,{target:{value:'cMpL 01002'}});fireEvent.keyDown(input,{key:'Enter'});
  const name=screen.getByLabelText(kind==='leaveRequests'?'Name':/Employee name/);
  await waitFor(()=>expect(name).toHaveValue('Apurva Kopulwar'));
  const location=screen.getByLabelText(kind==='leaveRequests'?'Location':/Site \/ Location/);
  expect(location).toHaveValue('site-a');
  fireEvent.change(location,{target:{value:'site-b'}});
  expect(input).toHaveValue('');expect(name).toHaveValue('');
  fireEvent.change(input,{target:{value:'1002'}});
  expect(screen.getByText('No matches')).toBeTruthy();
  fireEvent.change(input,{target:{value:'patel bansh'}});fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(name).toHaveValue('Bansh Patel'));
  expect(input).toHaveValue('CMLL2003 · Bansh Patel');expect(location).toHaveValue('site-b');
});
