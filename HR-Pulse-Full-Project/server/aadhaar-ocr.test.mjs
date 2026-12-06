import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAadhaarReader,cleanAadhaarResult,cleanDrivingLicenceResult} from './aadhaar-ocr.mjs';
const profile={actor:'tester',permissions:{hrDesktopAccess:['Employee Master']}};
const input={mime:'image/jpeg',content:Buffer.from([255,216,255,224]).toString('base64')};
const fields={name:'Test Person',dob:'2000-02-29',gender:'Female',uid:'',address:'D/O: Test Parent',relationName:'Test Parent',relationType:'D/O'};
const success=()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(fields)}]}}]}));
test('sends PDF bytes through native document understanding',async()=>{
 const read=createAadhaarReader({apiKey:'test',fetchImpl:async(url,options)=>{const part=JSON.parse(options.body).contents[0].parts[0].inlineData;assert.equal(part.mimeType,'application/pdf');assert.ok(Buffer.from(part.data,'base64').toString().startsWith('%PDF-'));return success();}});
 assert.equal((await read(profile,{mime:'application/pdf',content:Buffer.from('%PDF-1.7\nexample').toString('base64')})).details.name,fields.name);
});
test('uses a server-only key and structured extraction in one request',async()=>{
 let calls=0;
 const read=createAadhaarReader({apiKey:'test-secret',fetchImpl:async(url,options)=>{calls++;assert.ok(url.endsWith(':generateContent'));assert.ok(!url.includes('test-secret'));assert.equal(options.headers['x-goog-api-key'],'test-secret');const body=JSON.parse(options.body);assert.equal(body.generationConfig.responseMimeType,'application/json');assert.equal(body.contents[0].parts[0].inlineData.data,input.content);return success();}});
 assert.deepEqual((await read(profile,input)).details,fields);assert.equal(calls,1);
});
test('rejects unauthorized callers and invalid files before contacting Gemini',async()=>{
 const read=createAadhaarReader({apiKey:'test',fetchImpl:()=>{throw Error('must not call');}});
 await assert.rejects(read({...profile,permissions:{}},input),{status:403});
 await assert.rejects(read(profile,{...input,content:'abcd'}),{status:400});
 await assert.rejects(read(profile,{...input,mime:'application/pdf'}),{status:400});
});
test('does not expose upstream errors or automatically retry paid requests',async()=>{
 let calls=0;const read=createAadhaarReader({apiKey:'secret',fetchImpl:async()=>{calls++;return new Response('secret upstream details',{status:403});}});
 await assert.rejects(read(profile,input),error=>error.status===503&&!error.message.includes('secret'));assert.equal(calls,1);
});
test('limits repeated scans and resets the limit after one minute',async()=>{
 let time=100;const read=createAadhaarReader({apiKey:'test',fetchImpl:async()=>success(),now:()=>time});
 for(let i=0;i<6;i++)await read(profile,input);
 await assert.rejects(read(profile,input),{status:429});time+=60001;assert.ok(await read(profile,input));
});
test('rejects concurrent scans by one account and releases slot after failure',async()=>{
 let release;const read=createAadhaarReader({apiKey:'test',fetchImpl:()=>new Promise(resolve=>{release=resolve;})});
 const pending=read(profile,input);await assert.rejects(read(profile,input),{status:429});release(new Response('',{status:429}));await assert.rejects(pending,{status:429});
});
test('does not infer parent from care-of and clears malformed fields',()=>{
 const value=cleanAadhaarResult({...fields,dob:'2001-02-29',uid:'123456789012',gender:'unknown',relationType:'C/O'});
 assert.equal(value.dob,'');assert.equal(value.uid,'');assert.equal(value.gender,'');assert.equal(value.relationName,'');assert.equal(value.name,fields.name);
});
test('reads both driving licence sides and preserves every class and validity date',async()=>{
 const details={name:'Sample Candidate',dob:'2000-01-02',licenceNumber:'DL-123',classDetails:[
  {code:'HMV',issuedBy:'MH29',dateOfIssue:'2020-01-02',vehicleCategory:'TR',badgeNumber:'298/PSV/12',badgeIssuedDate:'2021-03-04',badgeIssuedBy:'MH29'},
  {code:'LMV',issuedBy:'MH29',dateOfIssue:'2020-02-03',vehicleCategory:'NT',badgeNumber:'',badgeIssuedDate:'',badgeIssuedBy:''},
 ],issueDate:'2020-01-02',validUptoTR:'2027-01-02',validUptoNT:'2030-01-02'};
 const read=createAadhaarReader({apiKey:'test',fetchImpl:async(url,options)=>{const body=JSON.parse(options.body);assert.equal(body.contents[0].parts.length,2);assert.match(JSON.stringify(body),/Validity \(TR\)/);return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(details)}]}}]}));}});
 const result=await read(profile,{document:'drivingLicence',images:[input,input]});
 assert.deepEqual(result.details,{...details,validUpto:['2027-01-02','2030-01-02']});
 assert.deepEqual(cleanDrivingLicenceResult(details).classDetails,details.classDetails);
});
test('keeps TR and NT validity apart and drops a validity date that is not after the issue date',()=>{
 // UP licence: Issue Date 31-10-2026, Validity (NT) 09-04-2034, Validity (TR) 08-11-2031. The issue date was once read as TR.
 const base={name:'Sample',dob:'1995-08-12',licenceNumber:'UP35 1',classDetails:[],issueDate:'2026-10-31'};
 assert.deepEqual(cleanDrivingLicenceResult({...base,validUptoTR:'2031-11-08',validUptoNT:'2034-04-09'}),{...base,validUptoTR:'2031-11-08',validUptoNT:'2034-04-09',validUpto:['2031-11-08','2034-04-09']});
 const misread=cleanDrivingLicenceResult({...base,validUptoTR:'2026-10-31',validUptoNT:'2034-04-09'});
 assert.equal(misread.validUptoTR,'');assert.equal(misread.validUptoNT,'2034-04-09');assert.deepEqual(misread.validUpto,['2034-04-09']);
 assert.equal(cleanDrivingLicenceResult({...base,validUptoTR:'1995-08-12',issueDate:'',validUptoNT:'not a date'}).validUptoTR,'');
 assert.equal(cleanDrivingLicenceResult({...base,validUpto:['2031-11-08']}).validUptoTR,'');
});
test('rejects truncated or invalid model output',async()=>{
 const read=createAadhaarReader({apiKey:'test',fetchImpl:async()=>new Response(JSON.stringify({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'{}'}]}}]}))});
 await assert.rejects(read(profile,input),{status:502});
});
test('accepts a single combined licence only when marked complete',async()=>{
 const read=createAadhaarReader({apiKey:'test',fetchImpl:async(url,options)=>{
  assert.equal(JSON.parse(options.body).contents[0].parts.length,1);
  return success();
 }});
 await assert.rejects(read(profile,{document:'drivingLicence',images:[input]}),{status:400});
 await read(profile,{document:'drivingLicence',complete:true,images:[input]});
});
