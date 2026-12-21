// Update licence (licence-update.mjs): the rules that need no database. Every person below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanLicenceNumber,cleanLicenceDate,licenceRhr,licenceOtpMessages,isFirstEntry,LICENCE_OTP_MINUTES} from './licence-update.mjs';
import {licenceOnRecord} from './dashboard-data.mjs';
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

const change=n=>({employee_code:'CMLL'+n,employee_name:'Made Up '+n,site_name:'Dudhichua OB West',old_no:'UP64 '+n,old_till:'2026-11-30',new_no:'UP64 NEW'+n,new_till:'2031-11-29'});
test('the RHR is told each person, the licence on record, the new one, who asked and one OTP',()=>{
  const [text,...more]=licenceOtpMessages({rows:[change(1),{...change(2),old_no:'',old_till:''}],otp:'123456',requestedBy:'Asker'});
  assert.equal(more.length,0);
  for(const part of ['2 employees · asked by Asker','1. CMLL1 · Made Up 1 · Dudhichua OB West','Now: UP64 1, valid upto 30-11-2026','New: UP64 NEW1, valid upto 29-11-2031','2. CMLL2','Now: number not entered, valid upto not entered','OTP: 123456',`${LICENCE_OTP_MINUTES} minutes`])assert.ok(text.includes(part),part);
  const parts=licenceOtpMessages({rows:Array.from({length:60},(_,n)=>change(n+1)),otp:'123456',requestedBy:'Asker'});
  assert.ok(parts.length>1&&parts.every(one=>one.length<4096));
  assert.deepEqual(parts.map(one=>one.includes('OTP: 123456')),parts.map((_,index)=>index===parts.length-1),'the OTP is in the last part only');
});

test('one licence read from the records: the joining form, an Edit of the line, then the workbook',()=>{
  const line={data:{status:'ACTIVE',sources:[{fields:[['DL NUMBER','A1'],['DL Valid Upto','05-01-2026']]}]}};
  assert.deepEqual(licenceOnRecord(line,null),{dlNo:'A1',dlTill:'2026-01-05',gone:false});
  const edited={data:{...line.data,status:'LEFT',sourceOverrides:{DLNUMBER:'B2'}}};
  assert.deepEqual(licenceOnRecord(edited,null),{dlNo:'B2',dlTill:'2026-01-05',gone:true});
  assert.deepEqual(licenceOnRecord(edited,{status:'ACTIVE',data:{officeData:{'Driving Licence No.':'C3'}}}),{dlNo:'C3',dlTill:'2026-01-05',gone:false});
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
