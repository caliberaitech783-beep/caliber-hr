// Update licence (licence-update.mjs): the rules that need no database. Every person below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanLicenceNumber,cleanLicenceDate,licenceRhr,licenceOtpMessage,isFirstEntry,LICENCE_OTP_MINUTES} from './licence-update.mjs';
import {createLicenceCompliance} from './licence-compliance.mjs';

test('a DL number is kept in capitals with single spaces, and what cannot be one is refused',()=>{
  assert.equal(cleanLicenceNumber('  mp66  20210012345 '),'MP66 20210012345');
  assert.equal(cleanLicenceNumber('UP64/2019-0031207'),'UP64/2019-0031207');
  for(const bad of ['','   ','AB12','ABCDEFGH','MP66*2021','X'.repeat(26)+'1'])assert.throws(()=>cleanLicenceNumber(bad),/DL number/);
});

test('the new DL Valid Upto is a real date that is not over',()=>{
  assert.equal(cleanLicenceDate('2031-12-20','2026-12-21'),'2031-12-20');
  assert.equal(cleanLicenceDate('2026-12-21','2026-12-21'),'2026-12-21');
  assert.throws(()=>cleanLicenceDate('2026-12-20','2026-12-21'),/already over/);
  assert.throws(()=>cleanLicenceDate('2027-02-30','2026-12-21'),/DL Valid Upto/);
  assert.throws(()=>cleanLicenceDate('20-12-2031','2026-12-21'),/DL Valid Upto/);
  assert.throws(()=>cleanLicenceDate('2062-01-01','2026-12-21'),/25 years/);
});

test('the OTP goes to the RHR of the site\'s region, and to both where a site has none',()=>{
  assert.deepEqual(licenceRhr('NCL-DUDW').map(one=>one.username),['vinodpinjarkar']);
  assert.deepEqual(licenceRhr('WCL-MAJRI').map(one=>one.username),['viratsingh']);
  assert.deepEqual(licenceRhr('HO-NAGPUR').map(one=>one.username).sort(),['vinodpinjarkar','viratsingh']);
});

test('the RHR is told the person, the licence on record, the new one, who asked and the OTP',()=>{
  const text=licenceOtpMessage({person:{code:'CMLL1',name:'Made Up',designation:'VOLVO DRIVER'},site:'Dudhichua OB West',oldNo:'UP64 1',oldTill:'2026-11-30',dlNo:'UP64 2',dlTill:'2031-11-29',otp:'123456',requestedBy:'Asker'});
  for(const part of ['CMLL1 · Made Up','VOLVO DRIVER · Dudhichua OB West','DL number now: UP64 1','DL valid upto now: 30-11-2026','New DL number: UP64 2','New DL valid upto: 29-11-2031','Asked by: Asker','OTP: 123456',`${LICENCE_OTP_MINUTES} minutes`])assert.ok(text.includes(part),part);
  assert.ok(licenceOtpMessage({person:{code:'C',name:'N'},site:'S',oldNo:'',oldTill:'',dlNo:'UP64 2',dlTill:'2031-11-29',otp:'1',requestedBy:'A'}).includes('DL number now: not entered'));
});

test('every line of a licence list is marked for Update licence, in every bucket and period',async()=>{
  const person=(n,dlTill)=>({id:'p'+n,siteId:'m',site:'',code:'C'+n,name:'P'+n,gone:false,designation:'VOLVO DRIVER',category:'',group:'Drivers',dlNo:'D'+n,dlTill});
  const ctx={today:'2026-12-21',base:{sites:[{id:'m',code:'WCL-MAJRI',name:'Majri OC'}]},active:[person(1,'2026-12-01'),person(2,'2027-01-05'),person(3,'2027-04-20'),person(4,'2028-01-01'),person(5,'')]};
  const board=createLicenceCompliance({showDay:day=>day,fail:message=>{throw new Error(message);},answer:(title,columns,rows)=>({title,columns,rows})});
  for(const spec of [{k:'licenceCompliance'},{k:'licenceCompliance',what:'expired'},{k:'licenceCompliance',period:'6',what:'due'},{k:'licenceCompliance',period:'4',what:'due'},{k:'licenceCompliance',what:'none'}]){
    const rows=(await board.list(ctx,spec)).rows;
    assert.ok(rows.length>0,JSON.stringify(spec));
    for(const row of rows){assert.equal(row.licence,1);assert.equal(row.open.k,'person');}
  }
});

test('a first entry changes nothing on record: no DL date held, and the DL number held is left as it is',()=>{
  assert.equal(isFirstEntry({dlNo:'',dlTill:''},'MH34 2024'),true);
  assert.equal(isFirstEntry({dlNo:'mh34-2024',dlTill:''},'MH34 2024'),true,'the same number written another way');
  assert.equal(isFirstEntry({dlNo:'MH34 2011',dlTill:''},'MH34 2024'),false,'a number on record is not changed without the OTP');
  assert.equal(isFirstEntry({dlNo:'',dlTill:'2020-01-01'},'MH34 2024'),false,'an expired date is on record');
});
