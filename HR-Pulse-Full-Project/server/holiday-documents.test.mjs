import {test} from 'node:test';
import assert from 'node:assert/strict';
import {holidayAliases,validateDocument,createHolidayDocuments} from './holiday-documents.mjs';
test('holiday group and site aliases are separate',()=>{assert.ok(holidayAliases('DCH-E','NCL').includes('NCL-DUDE'));assert.deepEqual(holidayAliases('NGP','NCL'),[]);assert.ok(!holidayAliases(null,'WCL').includes('NGP'));assert.ok(holidayAliases(null,'Corporate Office').includes('CHP'));assert.deepEqual(holidayAliases(null,'Corporate Office'),holidayAliases(null,'CO/HO'));});
test('document validates content and limits',()=>{assert.equal(validateDocument({name:'notice.pdf',content:Buffer.from('%PDF-1.7 test').toString('base64')}).mime,'application/pdf');assert.throws(()=>validateDocument({name:'notice.pdf',content:Buffer.from('<html>').toString('base64')}));assert.throws(()=>validateDocument({name:'notice.html',content:'YWJj'}));assert.throws(()=>validateDocument({name:'notice.pdf',content:Buffer.alloc(1000001).toString('base64')}));});
test('document APIs require holiday permission',async()=>{const service=createHolidayDocuments({query(){throw Error('Must not query');}});await assert.rejects(service.holidayDocuments({permissions:{}},new URLSearchParams({site:'NGP'})),e=>e.status===403);});
test('deleting a holiday document removes only the selected file and writes an audit entry',async()=>{
 const id='12345678-1234-1234-1234-123456789abc',queries=[];
 const client={async query(sql,args){queries.push({sql,args});if(sql.startsWith('SELECT name'))return {rows:[{name:'notice.pdf'}]};return {rows:[]};},release(){queries.push({sql:'RELEASE'});}};
 const service=createHolidayDocuments({connect:async()=>client});
 const result=await service.holidayDocuments({actor:'hr',permissions:{hrDesktopAccess:['Holiday & Leave'],sites:['all']}},new URLSearchParams({site:'Sasti',id}),{action:'delete'});
 assert.deepEqual(result,{deleted:true,id,name:'notice.pdf'});
 const deletion=queries.find(x=>x.sql.startsWith('DELETE FROM hr_records'));assert.deepEqual(deletion.args,[id,'Sasti']);
 const audit=queries.find(x=>x.sql.includes("'DELETE','holidayDocuments'"));assert.deepEqual(audit.args,['hr',id,{site:'Sasti',name:'notice.pdf'}]);
 assert.equal(queries.filter(x=>x.sql==='COMMIT').length,1);
});
test('holiday document deletion needs write permission',async()=>{
 const service=createHolidayDocuments({query(){throw Error('Must not query');}});
 await assert.rejects(service.holidayDocuments({permissions:{hrDesktopAccess:['Dashboard'],sites:['all']}},new URLSearchParams({site:'Sasti',id:'12345678-1234-1234-1234-123456789abc'}),{action:'delete'}),e=>e.status===403);
});
