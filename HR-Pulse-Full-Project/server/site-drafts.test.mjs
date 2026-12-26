import {createTelegram} from './telegram.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {siteDrafts,finishDraft,trialSharing} from './site-drafts.mjs';

const user=(actor,site='NCL-JAYANT')=>({actor,permissions:{application:'HR',site,hrDesktopAccess:['Employee Master']}});
const q=id=>new URLSearchParams(id?{id}:{});
test('personal, trainer, PM and denied logins cannot access shared forms',async()=>{
 for(const kind of ['trial','joining']){
  for(const profile of [{actor:'trainer',permissions:{...user('trainer').permissions,hrTrialAssignments:[{role:'Driver Trainer'}]}}, {...user('a'),loginType:'trainer'},{...user('a'),loginType:'pm'},{...user('a'),loginType:'employee'},{...user('a'),userAccess:{cells:{}}}]){
   await assert.rejects(siteDrafts(null,profile,kind,q()),{status:403});
  }
 }
});

export async function scenario(db){
 const schema=await readFile(new URL('attendance-schema.sql',import.meta.url),'utf8');
 await db.exec((await readFile(new URL('schema.sql',import.meta.url),'utf8')).split('CREATE INDEX')[0]);
 await db.exec(schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS hr_site_drafts (')).split(';',3).join(';'));
 await db.exec('CREATE TABLE hr_approvals(record_id uuid)');
 const east=randomUUID(),other=randomUUID();
 await db.query("INSERT INTO hr_records(id,kind,code,name,status,data,created_by,updated_by) VALUES ($1,'sites','NCL-JAYANT','Jayant OB East','ACTIVE','{}','a','a'),($2,'sites','WCL-SASTI','Sasti OB','ACTIVE','{}','a','a')",[east,other]);
 const a=user('A'),b=user('B',east),c=user('C','WCL-SASTI');
 assert.deepEqual(await trialSharing(db,b,'Jayant OC'),{edit:true});
 assert.equal(await trialSharing(db,c,'Jayant OC'),null);
 const sample={site:'Jayant OB East',formNo:'TF/2026-27/001',stage:'PART1',fields:{'Name of candidate':'Example'},attachments:[{data:'private'}]};
 await db.query("INSERT INTO hr_records(id,kind,code,name,status,data,created_by,updated_by) VALUES ($1,'trialForms',$2,'Example','ACTIVE',$3,'A','A')",[randomUUID(),sample.formNo,sample]);
 const service=createTelegram(db);
 const review=who=>service.telegramApi(who,'trial-review-queue','POST',{site:sample.site});
 const visible=await review(b);
 assert.equal(visible.rows[0].activity.creator,'A');
 assert.equal(visible.rows[0].attachments,undefined);
 assert.deepEqual((await review(c)).rows,[]);
 await assert.rejects(service.telegramApi(b,'trial-part1','POST',{site:sample.site}),{status:403});
 for(const kind of ['trial','joining']){
  const id=randomUUID(),site='Jayant OB East',payload={id,name:'Sample',defaults:{site},fields:{'Full Name':[{value:'Sample'}]},files:{test:'example'}};
  const save=(who,version,location=site)=>siteDrafts(db,who,kind,q(),{id,site:location,payload,version});
  await save(a,0);
  const list=(await siteDrafts(db,b,kind,q())).drafts;
  assert.equal(list.length,1);
  assert.equal(list[0].createdBy,'A');
  assert.equal(list[0].payload,undefined);
  assert.deepEqual((await siteDrafts(db,b,kind,q(id))).payload,payload);
  assert.equal((await siteDrafts(db,c,kind,q())).drafts.length,0);
  await assert.rejects(siteDrafts(db,c,kind,q(id)),{status:409});
  await assert.rejects(save(c,1),{status:403});
  assert.equal((await save(b,1)).updatedBy,'B');
  await assert.rejects(save(a,1),{status:409});
  await assert.rejects(finishDraft(db,a,kind,{id,version:1},east,'x'),{status:409});
  await db.exec('BEGIN');
  await finishDraft(db,b,kind,{id,version:2},east,'x');
  await db.exec('ROLLBACK');
  assert.equal((await siteDrafts(db,a,kind,q(id))).version,2);
  await finishDraft(db,b,kind,{id,version:2},east,'x');
  await assert.rejects(save(a,2),{status:409});
  await assert.rejects(save(a,0),{status:409});
  assert.equal((await siteDrafts(db,a,kind,q())).drafts.length,0);
 }
}
test('site drafts on disposable PostgreSQL',{skip:!process.env.DRAFT_PGLITE},async()=>{
 const {PGlite}=await import(process.env.DRAFT_PGLITE);
 const db=new PGlite();
 try{await scenario(db);}finally{await db.close();}
});
