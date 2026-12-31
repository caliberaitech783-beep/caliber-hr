// Document Checklist › Upload documents: what each page is (document-reader.mjs). Every person and number below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDocumentReader,cleanPage,PAGES_PER_CALL} from './document-reader.mjs';
import {routeNeed} from './user-access-catalog.mjs';

const hr={actor:'hr1',name:'HR One',permissions:{site:'Majri OC',hrDesktopAccess:['Employee Master','Master Configuration']}};
const jpg={mime:'image/jpeg',content:Buffer.from([255,216,255,224,1,2]).toString('base64')};
const raw=(page,document,more={})=>({page,document,certain:true,side:'none',holder:'',dob:'',uid:'',address:'',relationName:'',relationType:'',pan:'',licenceNumber:'',issueDate:'',validUptoTR:'',validUptoNT:'',...more});
const answer=list=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(list)}]}}]}));

test('one paid call for the pages; the employee\'s name never leaves the server, and the key is not in the address',async()=>{
  const sent=[],read=createDocumentReader({apiKey:'secret-key',fetchImpl:async(url,options)=>{sent.push([url,options]);return answer([raw(2,'PAN',{holder:'SURESH PATEL',pan:'abcpx1234k'}),raw(1,'Aadhaar (masked display)',{side:'front',holder:'Ramesh Kumar Sahu',dob:'1988-06-14',uid:'2345 6789 0124'})]);}});
  const {pages}=await read(hr,{name:'RAMESH KUMAR SAHU',previous:'Driving licence',pages:[jpg,jpg]});
  assert.equal(sent.length,1);assert.ok(!sent[0][0].includes('secret-key'));assert.equal(sent[0][1].headers['x-goog-api-key'],'secret-key');
  assert.ok(!/ramesh/i.test(sent[0][1].body));assert.ok(sent[0][1].body.includes('just before page 1 was: Driving licence'));
  // By the page's own number, not the order of the answer.
  assert.deepEqual([pages[0].document,pages[0].sure,pages[0].other,pages[0].details.uid],['Aadhaar (masked display)',true,false,'234567890124']);
  assert.deepEqual([pages[1].document,pages[1].other,pages[1].holder,pages[1].details],['PAN',true,'SURESH PATEL',{pan:'ABCPX1234K'}]);
});

test('a page is never guessed: an unknown name, an unsure page, a number missing or given twice',async()=>{
  assert.deepEqual([cleanPage(raw(1,'Passport'),'A B').document,cleanPage(raw(1,'Passport'),'A B').sure],['Unknown',false]);
  assert.equal(cleanPage(raw(1,'PAN',{certain:false}),'A B').sure,false);
  const read=createDocumentReader({apiKey:'k',fetchImpl:async()=>answer([raw(1,'PAN'),raw(1,'ESIC details')])});
  assert.deepEqual((await read(hr,{name:'A B',pages:[jpg,jpg]})).pages.map(page=>[page.document,page.sure]),[['Unknown',false],['Unknown',false]]);
});

test('bank details are never handed on, and a wrong or masked number is left out',()=>{
  assert.deepEqual(cleanPage(raw(1,'Bank proof / cancelled cheque',{holder:'A B',uid:'234567890124',accountNo:'123456789012',ifsc:'SBIN0001234'}),'A B').details,{});
  assert.equal(cleanPage(raw(1,'Aadhaar (masked display)',{uid:'XXXX XXXX 1234'}),'A B').details.uid,undefined);
  assert.equal(cleanPage(raw(1,'PAN',{pan:'12345'}),'A B').details.pan,undefined);
  // A validity on or before the issue date was misread.
  assert.equal(cleanPage(raw(1,'Driving licence',{licenceNumber:'MP66 20210012345',issueDate:'2021-01-01',validUptoNT:'2021-01-01'}),'A B').details.validUptoNT,undefined);
});

test('who and how much: Edit on Employee Master, JPEG pages, a few at a time, and a limit a minute',async()=>{
  let calls=0,time=0;const read=createDocumentReader({apiKey:'k',now:()=>time,fetchImpl:async()=>{calls++;return answer([raw(1,'PAN')]);}});
  const one={name:'A B',pages:[jpg]};
  await assert.rejects(read({...hr,permissions:{hrDesktopAccess:['Employee Master']}},one),{status:403});
  await assert.rejects(read(hr,{pages:[]}),{status:400});
  await assert.rejects(read(hr,{pages:Array(PAGES_PER_CALL+1).fill(jpg)}),{status:400});
  await assert.rejects(read(hr,{pages:[{mime:'image/jpeg',content:Buffer.from('%PDF-1.4').toString('base64')}]}),{status:400});
  assert.equal(calls,0);
  for(let i=0;i<20;i++)await read(hr,one);
  await assert.rejects(read(hr,one),{status:429});time=60_001;await read(hr,one);
  assert.equal(routeNeed('POST','/api/documents/read',{}).need,'edit');
  assert.deepEqual(routeNeed('POST','/api/documents/read',{}),routeNeed('POST','/api/person-scans',{}));
});

test('a refusal of Gemini is said without its words, is not asked again, and frees the login',async()=>{
  let calls=0;const read=createDocumentReader({apiKey:'k',fetchImpl:async()=>{calls++;return calls===1?new Response('secret words',{status:403}):answer([raw(1,'PAN')]);}});
  await assert.rejects(read(hr,{pages:[jpg]}),error=>error.status===503&&!error.message.includes('secret'));
  assert.equal(calls,1);assert.equal((await read(hr,{pages:[jpg]})).pages[0].document,'PAN');
  await assert.rejects(createDocumentReader({apiKey:''})(hr,{pages:[jpg]}),{status:503});
});
