import {fireEvent,render,screen} from '@testing-library/react';
import {describe,expect,it} from 'vitest';
import VtcModule from './VtcModule';

describe('VTC Module options',()=>{
 it('keeps the batch planner and opens the supplied employee VTC form',()=>{
  render(<VtcModule/>);
  expect(screen.getByRole('button',{name:'VTC Batch Planner'})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByTitle('VTC Module')).toHaveAttribute('src','./vtc-batch-module.html');
  fireEvent.click(screen.getByRole('button',{name:'Employee VTC Form'}));
  expect(screen.getByRole('button',{name:'Employee VTC Form'})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByTitle('Employee VTC Form')).toHaveAttribute('src','./employee-vtc-form.html');
 });
 it('says VTC reaches the roster only as an approved OD of Duty type VTC training, and opens the OD form',()=>{
  // Owner, 1 Dec 2026: VTC must reach the roster and salary after final approval.
  let opened=0;
  render(<VtcModule onApply={()=>{opened++;}}/>);
  expect(screen.getByText(/Duty type: VTC training/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Apply VTC training (OD form)'}));
  expect(opened).toBe(1);
 });
});
