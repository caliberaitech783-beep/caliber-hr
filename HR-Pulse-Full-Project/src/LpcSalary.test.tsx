import {render,screen,fireEvent,within} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import LpcSalary from './LpcSalary';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn()}));
const days=Array.from({length:30},(_,i)=>i===4?'A':[0,7,14,21,28].includes(i)?'WO':'P');
const person={number:'101',code:'CMLL101',name:'Ramesh Yadav',designation:'Fitter',scheme:'Non-HPC',skill:'C',rateFrom:'HPC rate of the category',days,
  counts:{present:24,wo:5,absent:1,notLocked:0},paidDays:29,payableDays:29,monthDays:30,fixedSalary:30000,rate:1409,earning:29000,unitDays:20.58,lpcDays:20,
  basic:28180,incentive:820,pfWage:28180,pfFixed:true,epf:3000,phWorked:0,phExGratia:0,problems:[],
  heads:[{sn:1,head:'TOTAL DAYS',value:30},{sn:2,head:'LPC DAYS',value:20},{sn:3,head:'EARNED BASIC',value:28180},{sn:4,head:'PERFORMANCE INCENTIVE',value:820}]};

it('shows the LPC split, the attendance roster and the LPC sheet of a site and month',async()=>{
  const query=vi.mocked(api);
  query.mockImplementation(async(_grant,path)=>{
    if(path==='payroll?sites=1')return [{id:'s1',name:'Majri OC'}];
    if(path.startsWith('lpc-salary?site=s1&month='))return {site:'Majri OC',month:'2026-11',monthDays:30,people:[person],others:{hpc:3,notSet:2},
      rates:{from:'2026-10-01',rates:{A:1341,B:1375,C:1409,D:1443}},lpcDaysMax:26};
    throw new Error('unexpected '+path);
  });
  render(<LpcSalary grant="g"/>);
  const row=(await screen.findByRole('button',{name:'CMLL101'})).closest('tr')!;
  const cells=[...row.querySelectorAll("td")].map(td=>td.textContent);
  for(const text of ["₹29,000","20.58","20","₹28,180","₹820","₹3,000 *"])expect(cells).toContain(text);
  expect(screen.getByText(/not in LPC: 3 HPC, 2 with no salary scheme/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab',{name:'Attendance Roster'}));
  const roster=screen.getByRole('button',{name:'CMLL101'}).closest('tr')!;
  expect(within(roster).getAllByText('A')).toHaveLength(1);
  expect(within(roster).getByText('29')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button',{name:'CMLL101'}));
  const sheet=screen.getByRole('dialog',{name:/Ramesh Yadav/});
  expect(within(sheet).getByText('PERFORMANCE INCENTIVE')).toBeInTheDocument();
  expect(within(sheet).getByText('₹28,180')).toBeInTheDocument();
  fireEvent.click(within(sheet).getByRole('button',{name:'Close'}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab',{name:'Wage rates'}));
  expect(screen.getByText('C · Skilled')).toBeInTheDocument();
  expect(screen.getByText('₹1,409')).toBeInTheDocument();
});
