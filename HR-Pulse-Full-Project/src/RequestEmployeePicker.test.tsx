import '@testing-library/jest-dom/vitest';
import {useState} from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import type {Lookup} from './api';
import RequestEmployeePicker from './RequestEmployeePicker';

const employees:Lookup[]=Array.from({length:2000},(_,i)=>({
  id:`employee-${i}`,kind:'requestEmployees',code:`CMLL${i+1000}`,name:`Employee ${i} Kumar`,site_id:i<1800?'site-a':'site-b',
}));

function Picker({onChange=()=>{}}:{onChange?:(employee:Lookup|undefined)=>void}){
  const[value,setValue]=useState('');
  return <RequestEmployeePicker label="Employee ID" reference="requestEmployees" value={value} siteId="site-a"
    lookups={employees} disabled={false} required onChange={employee=>{setValue(employee?.id||'');onChange(employee);}}/>;
}

it('searches every permitted employee by partial name and ID without rendering thousands of options',()=>{
  const chosen=vi.fn();render(<Picker onChange={chosen}/>);
  const input=screen.getByRole('combobox',{name:'Employee ID'});
  fireEvent.focus(input);
  expect(screen.getAllByRole('option')).toHaveLength(30);
  expect(screen.getByText('Showing 30 of 1800 matches. Type to narrow your search.')).toBeTruthy();
  fireEvent.change(input,{target:{value:'kumar 1642'}});
  fireEvent.click(screen.getByRole('option',{name:'CMLL2642 · Employee 1642 Kumar'}));
  expect(chosen).toHaveBeenCalledWith(employees[1642]);
  expect(input).toHaveValue('CMLL2642 · Employee 1642 Kumar');
  fireEvent.click(screen.getByRole('button',{name:'Clear selection'}));
  expect(chosen).toHaveBeenLastCalledWith(undefined);
  fireEvent.change(input,{target:{value:'cmpl02642'}});
  fireEvent.keyDown(input,{key:'ArrowDown'});fireEvent.keyDown(input,{key:'Enter'});
  expect(chosen).toHaveBeenLastCalledWith(employees[1642]);
});

it('does not accept unlisted text or an employee of another site, and Escape keeps the previous selection',()=>{
  const chosen=vi.fn();render(<Picker onChange={chosen}/>);
  const input=screen.getByRole('combobox',{name:'Employee ID'});
  fireEvent.change(input,{target:{value:'CMLL2999'}});
  expect(screen.getByText('No matches')).toBeTruthy();
  fireEvent.keyDown(input,{key:'Enter'});expect(chosen).not.toHaveBeenCalled();
  fireEvent.blur(input);expect(input).toHaveValue('');
  fireEvent.change(input,{target:{value:'2642'}});fireEvent.keyDown(input,{key:'Enter'});
  fireEvent.change(input,{target:{value:'someone else'}});fireEvent.keyDown(input,{key:'Escape'});
  expect(input).toHaveValue('CMLL2642 · Employee 1642 Kumar');
  expect(input).toHaveAttribute('aria-expanded','false');
});
