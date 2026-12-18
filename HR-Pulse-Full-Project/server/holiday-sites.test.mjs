import test from 'node:test';
import assert from 'node:assert/strict';
import {holidayAliases,holidayGroups} from './holiday-documents.mjs';

test('WCL Holiday Master shows the final site names (owner, 18 Dec 2026) and keeps the saved filter values',()=>{
 const wcl=holidayGroups.find(group=>group.name==='WCL');
 assert.deepEqual(wcl.sites.map(site=>site.displayName),['Sasti OB','Majri OB','Dhoptala OB 2nd','Gauri Pauni OB 2nd']);
 assert.deepEqual(wcl.sites.map(site=>site.name),['Sasti','Majri','Dhoptala','Gauri Pauni OC']);
 assert.deepEqual(holidayGroups.find(group=>group.name==='NCL').sites.map(site=>site.displayName||site.name),['Dudhichua OB East','Dudhichua OB West','Jayant OB']);
 assert.ok(holidayAliases('Gauri Pauni OC','WCL').includes('WCL-GAURI'));
 assert.ok(holidayAliases('Sasti','WCL').includes('Sasti OC'));
});
