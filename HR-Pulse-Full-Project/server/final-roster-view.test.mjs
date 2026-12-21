// HR Pulse's view-only Final Attendance Roster: Pulse-II is asked with the shared key and the signed-in login.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalRosterView} from './final-roster-view.mjs';

const profile={actor:'Office.HR',permissions:{hrDesktopAccess:['Payroll Management']}};
const view=(response,calls=[])=>createFinalRosterView({key:()=>'k',request:async(url,options)=>{calls.push({url:String(url),options});return response;}});

test('asks Pulse-II with the key and the login, and only reads',async()=>{
 const calls=[];
 await view(Response.json({people:[]}),calls).finalRosterApi(profile,'site',new URLSearchParams({site:'Majri OC',month:'2026-12',extra:'x'}));
 assert.equal(calls[0].url,'https://pulse-ll.cmll.in/api/integrations/hr/final-roster/site?site=Majri+OC&month=2026-12');
 assert.equal(calls[0].options.headers['X-HR-Pulse-Login'],'office.hr');
 assert.equal(calls[0].options.method,undefined);
});

test('passes a lock panel step on with only its own fields, and no other address',async()=>{
 const calls=[],api=view(Response.json({locked:true}),calls).finalRosterApi;
 await api(profile,'lock',new URLSearchParams(),'POST',{site:'Majri OC',month:'2026-11',login:'someone.else'});
 assert.equal(calls[0].url,'https://pulse-ll.cmll.in/api/integrations/hr/final-roster/lock');
 assert.equal(calls[0].options.method,'POST');
 assert.deepEqual(JSON.parse(calls[0].options.body),{site:'Majri OC',month:'2026-11'});
 assert.equal(calls[0].options.headers['X-HR-Pulse-Login'],'office.hr');
 await assert.rejects(api(profile,'lock',new URLSearchParams()),error=>error.status===404);
 await assert.rejects(api(profile,'sites',new URLSearchParams(),'POST',{}),error=>error.status===404);
 assert.equal(calls.length,1);
});

test('needs Payroll Management, and never passes a key refusal on as a sign-out',async()=>{
 await assert.rejects(view(Response.json({})).finalRosterApi({actor:'a',permissions:{}},'sites',new URLSearchParams()),error=>error.status===403);
 await assert.rejects(view(Response.json({error:'x'},{status:401})).finalRosterApi(profile,'sites',new URLSearchParams()),error=>error.status===503);
 await assert.rejects(view(Response.json({error:'Open Pulse-II once'},{status:403})).finalRosterApi(profile,'sites',new URLSearchParams()),
  error=>error.status===403&&error.message==='Open Pulse-II once');
});

test('Refresh asks Pulse-II for a fresh roster; a site that is still being worked out says so',async()=>{
 const calls=[];
 await view(Response.json({people:[]}),calls).finalRosterApi(profile,'site',new URLSearchParams({site:'Majri OC',month:'2026-12',fresh:'1'}));
 assert.equal(calls[0].url,'https://pulse-ll.cmll.in/api/integrations/hr/final-roster/site?site=Majri+OC&month=2026-12&fresh=1');
 const late=createFinalRosterView({key:()=>'k',request:async()=>{throw new Error('timeout');}});
 await assert.rejects(late.finalRosterApi(profile,'site',new URLSearchParams({site:'Majri OC',month:'2026-12'})),error=>error.status===503&&/still working this roster out/.test(error.message));
 await assert.rejects(late.finalRosterApi(profile,'sites',new URLSearchParams({month:'2026-12'})),error=>error.status===503&&/did not answer in time/.test(error.message));
});
