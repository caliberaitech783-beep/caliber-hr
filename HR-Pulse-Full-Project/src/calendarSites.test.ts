import {it,expect} from 'vitest';
import {calendarSite} from './calendarSites';
it('matches holiday codes, old aliases and site IDs without mixing east and west',()=>{
 const sites=[{id:'east-id',code:'NCL-DUDE',name:'Dudichua OB East',kind:'sites'}];
 expect(calendarSite('east-id',sites)).toBe('Dudhichua OB East');
 expect(calendarSite('DCH-E',sites)).toBe('Dudhichua OB East');
 expect(calendarSite('NCL-DUDW',sites)).toBe('Dudhichua OB West');
 expect(calendarSite('WCL-GAURI',sites)).toBe('Gauri Pauni OB 2nd');
 expect(calendarSite('Majri OC',sites)).toBe('Majri OB');
 expect(calendarSite('',sites)).toBe('All sites');
 expect(calendarSite('Other location',sites)).toBe('Other location');
});
