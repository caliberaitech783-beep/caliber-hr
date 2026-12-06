import test from 'node:test';
import assert from 'node:assert/strict';
import {holidayAliases,holidayGroups} from './holiday-documents.mjs';

test('WCL Holiday Master exposes the requested OC labels and Gauri Pauni',()=>{
 const wcl=holidayGroups.find(group=>group.name==='WCL');
 assert.deepEqual(wcl.sites.map(site=>site.displayName),['Sasti OC','Majri OC','Dhoptala OC','Gauri Pauni OC']);
 assert.ok(holidayAliases('Gauri Pauni OC','WCL').includes('WCL-GAURI'));
 assert.ok(holidayAliases('Sasti','WCL').includes('Sasti OC'));
});
