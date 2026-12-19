import {describe,expect,it} from 'vitest';
import {pulseTrialSites} from './TrialForm';

describe('Pulse Trial Form site scope',()=>{
 it('maps a site-specific Pulse assignment to its Trial Form region and site',()=>{
  expect(pulseTrialSites('WCL-SASTI','Site')).toEqual([{region:'WCL',site:'Sasti OB'}]);
  expect(pulseTrialSites('Sasti OB','Location')).toEqual([{region:'WCL',site:'Sasti OB'}]);
 });

 it('keeps every Trial Form site available for unrestricted admins',()=>{
  expect(pulseTrialSites('All Sites','Admin')).toBeNull();
  expect(pulseTrialSites(undefined,'Administrator')).toBeNull();
 });

 it('limits multi-site users to their Pulse assignments',()=>{
  expect(pulseTrialSites('NCL-JAYANT|NCL-JAYANT-W','Regional')).toEqual([
   {region:'NCL',site:'Jayant OB East'},
  ]);
  // Owner, 18 Dec 2026: Jayant OB is one site; a login given only Jayant OB West in Pulse has it.
  expect(pulseTrialSites('NCL-JAYANT-W','Regional')).toEqual([{region:'NCL',site:'Jayant OB East'}]);
  expect(pulseTrialSites('Majri OC|Dhoptala OB 2nd','Site')).toEqual([{region:'WCL',site:'Dhoptala OB'},{region:'WCL',site:'Majri OB'}]);
 });
});
