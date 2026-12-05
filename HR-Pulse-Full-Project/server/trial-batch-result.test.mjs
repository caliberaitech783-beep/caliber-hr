import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegram} from './telegram.mjs';

const profile={actor:'trainer',permissions:{hrDesktopAccess:['Employee Master'],hrTrialAssignments:[{role:'Driver Trainer',allSites:true}]}};
const attachments=[
 {name:'result.jpg',mime:'image/jpeg',kind:'trialResult',data:'YQ=='},
 {name:'video.mp4',mime:'video/mp4',kind:'drivingVideo',data:'Yg=='},
];

for(const selected of [['TF/2026-27/0016'],['TF/2026-27/0016','TF/2026-27/0017']]){
 test(`batch results update ${selected.length} selected existing forms across batch IDs`,async()=>{
  const records=new Map(['0016','0017','0018'].map((suffix,index)=>{
   const code=`TF/2026-27/${suffix}`;
   return [code,{id:`id-${suffix}`,code,data:{formNo:code,batchId:`original-${index}`,site:'Jayant OB East',fields:{'Name of candidate':`Candidate ${index}`},attachments:[{name:'aadhaar.jpg',kind:'aadhaar',data:'Yw=='}]}}];
  }));
  const updated=[];
  const db={release(){},async query(sql,args){
   if(sql.startsWith('SELECT id,code,data')){
    // Emulate the real uniqueness conflict if the lookup uses the submitted batch.
    if(sql.includes("data->>'batchId'"))return {rows:[]};
    assert.deepEqual(args,[selected]);
    return {rows:args[0].map(code=>records.get(code)).filter(Boolean)};
   }
   if(sql.startsWith('INSERT INTO hr_records')&&sql.includes("'trialForms'"))throw Object.assign(Error('duplicate form code'),{code:'23505'});
   if(sql.startsWith('UPDATE hr_records SET data='))updated.push({data:args[0],id:args[2]});
   return {rows:sql.startsWith('INSERT INTO hr_telegram_files')?[{id:1}]:[],rowCount:1};
  }};
  const service=createTelegram({query:db.query,connect:async()=>db});
  const out=await service.telegramApi(profile,'trial-batch-result','POST',{
   batchId:'combined-result-batch',site:'Jayant OB East',
   rows:selected.map(formNo=>({formNo,fields:{'Name of candidate':formNo},attachments})),
   results:selected.map(formNo=>({formNo,result:'FAIL',reason:'Trial failed'})),
  });
  assert.equal(out.saved,true);
  assert.deepEqual(updated.map(row=>row.id),selected.map(code=>records.get(code).id));
  for(const {data} of updated){
   assert.equal(data.fields.Result,'FAIL');
   assert.equal(data.batchId,records.get(data.formNo).data.batchId);
   assert.ok(data.attachments.some(file=>file.kind==='aadhaar'));
  }
 });
}
