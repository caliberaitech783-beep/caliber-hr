// Serial No. 4, License Compliance – Category Wise (licence-compliance.mjs). Every person below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLicenceCompliance,addMonths,bucketOf,periodOf} from './licence-compliance.mjs';
import {groupOf} from './dashboard-data.mjs';

const TODAY='2026-12-21';
const SITES=[{id:'m',code:'WCL-MAJRI',name:'Majri OC'},{id:'s',code:'WCL-SASTI',name:'Sasti OC'}];
let serial=0;
const person=(siteId,designation,dlTill,more={})=>{const one={id:'p'+(++serial),siteId,site:'',code:'CMLL'+serial,name:'Person '+serial,gone:false,designation,category:'',dlNo:'DL'+serial,dlTill,...more};one.group=groupOf(one);return one;};
const PEOPLE=[
  person('m','VOLVO DRIVER','2026-12-01'),          // expired
  person('m','Volvo Driver','2027-01-05'),          // within 15 days
  person('m','DOZER OPERATOR','2027-01-21'),        // 1 month exactly: 16 days to 1 month
  person('m','DOZER OPERATOR','2027-03-10'),        // 1 to 3 months
  person('m','VOLVO DRIVER','2027-06-21'),          // 6 months exactly: 3 to 6 months
  person('m','VOLVO DRIVER','2027-06-22'),          // valid beyond 6 months
  person('m','VOLVO DRIVER',''),                    // not entered
  person('m','HELPER',''),                          // no DL and not a driver: not counted
  person('m','CLERK','2026-12-30'),                 // anybody with a DL date counts
  person('s','SCANIA DRIVER','2026-12-21'),         // today: within 15 days, not expired
  person('s','SCANIA DRIVER','2026-11-30',{gone:true}), // left: not counted
];
function make(){
  const ctx={today:TODAY,base:{sites:SITES},active:PEOPLE.filter(one=>!one.gone)};
  const board=createLicenceCompliance({showDay:day=>day,fail:message=>{throw new Error(message);},answer:(title,columns,rows,note)=>({title,columns,rows,note})});
  return {report:(more={})=>board.report(ctx,'licence-compliance',new URLSearchParams(more)),list:spec=>board.list(ctx,spec)};
}
const sum=(cells,key,site)=>cells.filter(cell=>!site||cell.site===site).reduce((total,cell)=>total+cell[key],0);

test('months are added as dates, the 31st becoming the last day of a short month',()=>{
  assert.equal(addMonths('2026-12-21',6),'2027-06-21');
  assert.equal(addMonths('2027-01-31',1),'2027-02-28');
  assert.equal(addMonths('2026-11-30',3),'2027-02-28');
});

test('the standard buckets: one bucket a person, expired on its own, and they add up to the total',()=>{
  const got=make().report(),cells=got.cells;
  assert.deepEqual(got.columns.map(one=>one.key),['expired','d15','m1','m3','m6','valid','none']);
  const of=key=>sum(cells,key);
  assert.deepEqual(Object.fromEntries(got.columns.map(one=>[one.key,of(one.key)])),{expired:1,d15:3,m1:1,m3:1,m6:1,valid:1,none:1});
  assert.equal(got.columns.reduce((total,one)=>total+of(one.key),0),9,'the helper with no DL and the person who left are not counted');
  assert.deepEqual([...new Set(cells.map(cell=>cell.site))].sort(),['Majri OB','Sasti OB'],'final site names');
  const volvo=cells.find(cell=>cell.site==='Majri OB'&&cell.category==='Volvo Driver');
  assert.deepEqual([volvo.group,volvo.expired,volvo.d15,volvo.m6,volvo.valid,volvo.none],['Drivers',1,1,1,1,1]);
});

test('next N months and a custom date range: expired, due in the period, valid beyond it',()=>{
  const three=make().report({period:'3'});
  assert.deepEqual(three.columns.map(one=>one.key),['expired','due','later','none']);
  assert.deepEqual([three.period.from,three.period.to],[TODAY,'2027-03-21']);
  assert.deepEqual(['expired','due','later','none'].map(key=>sum(three.cells,key)),[1,5,2,1]);
  const one=make().report({period:'1'});
  assert.deepEqual(['expired','due','later'].map(key=>sum(one.cells,key)),[1,4,3]);
  const custom=make().report({period:'custom',from:'2027-02-01',to:'2027-06-30'});
  assert.deepEqual(custom.columns.map(one=>one.key),['expired','valid','due','later','none'],'a From after today leaves licences valid until it');
  assert.deepEqual(['expired','valid','due','later','none'].map(key=>sum(custom.cells,key)),[1,4,3,0,1]);
  assert.equal(make().report({period:'custom',from:'2027-06-30',to:'2027-02-01'}).period.kind,'standard','a From after To is not taken');
  assert.equal(periodOf(TODAY,new URLSearchParams({period:'9'})).kind,'standard');
});

test('a number opens the names, soonest first, with days left',async()=>{
  const {list}=make();
  const d15=await list({k:'licenceCompliance',what:'d15'});
  assert.deepEqual(d15.rows.map(row=>[row.site,row.till,row.left]),[['Sasti OB','2026-12-21','Expires today'],['Majri OB','2026-12-30','9 days left'],['Majri OB','2027-01-05','15 days left']]);
  assert.deepEqual((await list({k:'licenceCompliance',what:'expired',place:'Majri OB'})).rows.map(row=>row.left),['Expired 20 days ago']);
  assert.equal((await list({k:'licenceCompliance',what:'due',period:'3',place:'Majri OB',category:'Dozer Operator'})).rows.length,2);
  assert.equal((await list({k:'licenceCompliance',drivers:'no'})).rows.length,3);
  assert.equal((await list({k:'licenceCompliance',what:'none'})).rows[0].till,'Not entered');
  await assert.rejects(list({k:'licenceCompliance',what:'due'}),/not known/,'due is not a standard bucket');
  // Data came from: with no Audit Trail in this stand-in every person is an Excel line.
  assert.deepEqual([d15.columns.at(-1),d15.rows[0].from],[['from','Data came from'],'Excel import in HR'],'the owner\'s names (22 Dec 2026), as Serial No. 1 shows them');
  assert.equal(await list({k:'driverMaster'}),null);
  assert.equal(bucketOf('',TODAY,{kind:'standard'}),'none');
});
