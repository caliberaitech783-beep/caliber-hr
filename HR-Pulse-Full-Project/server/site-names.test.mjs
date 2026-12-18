import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FINAL_SITE_NAMES,siteDisplayName,siteNamesInText} from './site-names.mjs';

// Owner, 18 Dec 2026: the seven final site names.
test('every other name or code of a mine is shown under its final name',()=>{
 assert.deepEqual(Object.keys(FINAL_SITE_NAMES).sort(),['Dhoptala OB 2nd','Dudhichua OB East','Dudhichua OB West','Gauri Pauni OB 2nd','Jayant OB','Majri OB','Sasti OB']);
 for(const [name,final] of [['Dhoptala OC','Dhoptala OB 2nd'],['Dhoptala OB','Dhoptala OB 2nd'],['Gauri Pauni OC','Gauri Pauni OB 2nd'],['Gouri Pauni OB','Gauri Pauni OB 2nd'],
  ['Gauri Pauni OB','Gauri Pauni OB 2nd'],['Majri OC','Majri OB'],['Sasti OC','Sasti OB'],['Jayant OB East','Jayant OB'],['Jayant OB West','Jayant OB'],['Jayant OC','Jayant OB'],
  ['Dudhichua East OC','Dudhichua OB East'],['Dhudhichua OB West','Dudhichua OB West'],['Dudhichua OC','Dudhichua OB West'],['DCH-E','Dudhichua OB East']])assert.equal(siteDisplayName(name),final,name);
 assert.equal(siteDisplayName('anything','WCL-GAURI-PAUNI'),'Gauri Pauni OB 2nd');
 assert.equal(siteDisplayName('anything','NCL-JAYANT-W'),'Jayant OB');
 for(const final of Object.keys(FINAL_SITE_NAMES))assert.equal(siteDisplayName(final),final);
 for(const other of ['Corporate','KSR FREIGHT CARRIERS','Lalpeth OB','Chandrapur HO',''])assert.equal(siteDisplayName(other),other);
});

test('a Telegram message names a mine the final way and changes nothing else',()=>{
 assert.equal(siteNamesInText('Site: DHOPTALA OB\nOTP: 482913'),'Site: Dhoptala OB 2nd\nOTP: 482913');
 assert.equal(siteNamesInText('Majri OC · Sasti OC. Jayant OB East, NCL'),'Majri OB · Sasti OB. Jayant OB, NCL');
 assert.equal(siteNamesInText('Gauri Pauni OC (2nd) and Gauri Pauni OB 2nd'),'Gauri Pauni OB 2nd and Gauri Pauni OB 2nd');
 for(const same of ['Dudhichua OB East','Dhoptala OB 2nd','Majri weighbridge PC','Sasti','WCL-MAJRI','Jayant OB'])assert.equal(siteNamesInText(same),same);
 assert.equal(siteNamesInText(null),null);
});

test('the screen and the server hold the same names',()=>{
 const screen=readFileSync(new URL('../src/siteNames.ts',import.meta.url),'utf8');
 for(const [final,old] of Object.entries(FINAL_SITE_NAMES))assert.ok(screen.includes(` '${final}':[${old.map(name=>`'${name}'`).join(',')}],`),final);
});
