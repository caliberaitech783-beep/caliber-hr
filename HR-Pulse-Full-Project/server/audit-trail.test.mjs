// Audit Trail without a database (owner, 15 Dec 2026): who may see it, the system details read from a request, the
// login sent before every write, masking, flags and alerts. audit-trail-postgres.test.mjs checks it on PostgreSQL.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {describeAgent,clientAddress,requestContext,withLogin,installAuditContext,auditRun} from './audit-context.mjs';
import {auditViewer,mask,sensitiveKey,lineFlags,alertTypes,alertMessage,moduleName,afterHours,istText,sealOf,DEFAULT_RULES,promotionLine} from './audit-trail.mjs';

test('only the Directors and a login of every site at Admin level see the Audit Trail',()=>{
  assert.equal(auditViewer({actor:'MohitChadda'}),true);
  assert.equal(auditViewer({actor:'rahulchadda'}),true);
  assert.equal(auditViewer({actor:'itadmin',role:'super',permissions:{adminLevel:'Admin'}}),true);
  assert.equal(auditViewer({actor:'majrihr',permissions:{adminLevel:'Admin',site:'WCL-MAJRI'}}),false,'a site login, even at Admin level');
  assert.equal(auditViewer({actor:'vinodpinjarkar'}),false,'Regional HR');
  assert.equal(auditViewer({actor:'ANOOP',role:'normal',permissions:{adminLevel:''}}),true,'a login named to see it (16 Dec 2026)');
  assert.equal(auditViewer(null),false);
});

test('the system details are read from the request, never guessed',()=>{
  assert.deepEqual(describeAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'),{browser:'Edge 131',os:'Windows 10 / 11',device:'Desktop'});
  assert.deepEqual(describeAgent('Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36'),{browser:'Chrome 130',os:'Android 14',device:'Phone'});
  assert.deepEqual(describeAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'),{browser:'Safari 17',os:'iPhone (iOS 17)',device:'Phone'});
  assert.deepEqual(describeAgent(''),{browser:'',os:'',device:''});
  assert.equal(clientAddress({headers:{'x-client-ip':'49.36.10.2:51234'}}),'49.36.10.2');
  assert.equal(clientAddress({headers:{'x-forwarded-for':'49.36.10.3, 10.0.0.1'}}),'49.36.10.3');
  assert.equal(clientAddress({headers:{},socket:{remoteAddress:'::ffff:127.0.0.1'}}),'127.0.0.1');
  const context=requestContext({headers:{'user-agent':'TelegramBot (like TwitterBot)','x-hr-screen':'<script>'}},'/api/telegram/webhook');
  assert.equal(context.via,'Telegram button');assert.equal(context.screen,undefined,'only a size like 1920x1080 is kept');
  assert.match(context.rid,/^[0-9a-f-]{36}$/);
  assert.equal(requestContext({headers:{}},'/api/integrations/mis/site-move').via,'Pulse-II');
  withLogin(context,{actor:'majrihr',name:'Majri HR',assignedRole:'Site HR',permissions:{site:['WCL-MAJRI','WCL-SASTI'],adminLevel:'Site'}});
  assert.equal(context.actor,'majrihr');assert.equal(context.role,'Site HR');assert.equal(context.sites,'WCL-MAJRI, WCL-SASTI');
});

test('the login is sent once before a write on a connection, and again after a rollback',async()=>{
  const sent=[];
  class Client{query(config,values){sent.push(typeof config==='string'?config:config.text);return Promise.resolve({rows:[]});}}
  class Base{connect(cb){if(cb)setImmediate(()=>cb(null,{}));return Promise.resolve({});}}
  class Pool extends Base{}
  const pg={Client,Pool};
  installAuditContext(pg);installAuditContext(pg); // twice: once only
  const c=new Client();
  await c.query('SELECT 1');
  assert.deepEqual(sent,['SELECT 1'],'a read sends nothing');
  await auditRun({rid:'a',actor:'majrihr'},async()=>{
    await c.query("UPDATE hr_records SET name='x'");
    await c.query('INSERT INTO hr_audit(actor) VALUES($1)',['majrihr']);
    await c.query({text:'DELETE FROM hr_loans WHERE id=$1'},[1]);
  });
  assert.equal(sent.filter(s=>s.includes('set_config')).length,1,'one set_config for the request');
  assert.ok(sent[1].includes('set_config')&&sent[2].startsWith('UPDATE'),'sent before the first write');
  await c.query('ROLLBACK');
  await c.query("UPDATE hr_records SET name='y'");
  assert.equal(sent.filter(s=>s.includes('set_config')).length,2,'after a rollback the setting is sent again (cleared to no login)');
  // A pool callback runs in the context of the one who asked, not of the one who released the connection.
  const seen=await new Promise(resolve=>auditRun({rid:'b'},()=>new Pool().connect(()=>resolve(import('./audit-context.mjs').then(m=>m.auditContext()?.rid)))));
  assert.equal(await seen,'b');
});

test('identity and account numbers show their last four figures',()=>{
  assert.equal(sensitiveKey('data.officeData.Aadhaar No.'),true);
  assert.equal(sensitiveKey('Bank Account No'),true);
  assert.equal(sensitiveKey('PAN No.'),true);
  assert.equal(sensitiveKey('IFSC Code'),false);
  assert.equal(sensitiveKey('company'),false);
  assert.deepEqual(mask({name:'Ram','Aadhaar No.':'1234 5678 9012',nested:{'Account No':['111122223333','444455556666']},pan:'ABCDE1234F'}),
    {name:'Ram','Aadhaar No.':'XXXX9012',nested:{'Account No':['XXXX3333','XXXX6666']},pan:'XXXX234F'});
});

test('flags: after hours, mass action, approved data and bank details',()=>{
  const at='2026-12-15T16:00:00Z'; // 21:30 India time
  assert.equal(afterHours(at),true);assert.equal(afterHours('2026-12-15T05:00:00Z'),false);
  assert.equal(istText(at),'15-12-2026, 21:30:00');
  const edit={cls:'Edit',action:'UPDATE',at};
  assert.deepEqual(lineFlags(edit,[{op:'UPDATE',tbl:'hr_records',changes:{'data.officeData.Bank Account No.':['A','B']}}]),['After hours','Bank details']);
  assert.deepEqual(lineFlags({cls:'Approve',action:'APPROVE',at},[]),[],'an approval at night is not flagged');
  assert.deepEqual(lineFlags({cls:'Delete',action:'DELETE',at:'2026-12-15T06:00:00Z'},[],11),['Mass action']);
  assert.deepEqual(lineFlags({cls:'Cancel',action:'UPDATE',at:'2026-12-15T06:00:00Z'},[{op:'UPDATE',tbl:'hr_records',before:null,changes:{status:['APPROVED','CANCELLED']}}]),['Approved data']);
  assert.deepEqual(lineFlags({cls:'Other',action:'UNLOCK_ATTENDANCE',at:'2026-12-15T06:00:00Z'},[{op:'DELETE',tbl:'hr_dat_locks',before:{site:'x'}}]),['Approved data']);
});

test('alerts follow the switches, and name who, what and from where',()=>{
  const group={at:'2026-12-15T06:00:00Z',client:{actor:'majrihr',name:'Majri HR',role:'Site HR',ip:'10.0.0.1',browser:'Chrome 131',os:'Windows 10 / 11',via:'HR Pulse web page'},
    lines:Array.from({length:12},()=>({cls:'Delete',action:'DELETE',kind:'leaveRequests',detail:{}})),changes:[]};
  assert.deepEqual(alertTypes(group,DEFAULT_RULES),['mass']);
  assert.deepEqual(alertTypes(group,{...DEFAULT_RULES,mass:false}),[]);
  assert.deepEqual(alertTypes({...group,at:'2026-12-15T16:00:00Z',newDevice:true},{...DEFAULT_RULES,hours:true,device:true}),['mass','hours','device']);
  assert.deepEqual(alertTypes({...group,at:'2026-12-15T16:00:00Z',newDevice:true},DEFAULT_RULES),['mass'],'after hours and new device are off to start');
  const message=alertMessage('mass',group,new Date());
  assert.match(message,/mass delete \/ cancel\nMajri HR \(majrihr, Site HR\)\n12 × DELETE · Leave Request/);
  assert.match(message,/15-12-2026, 11:30:00 IST\nWindows 10 \/ 11 · Chrome 131 · 10\.0\.0\.1 · HR Pulse web page/);
});

test('module names, seals and the line for a change no screen recorded',()=>{
  assert.equal(moduleName('employeeMasterRegister'),'Employee Master');
  assert.equal(moduleName('hr_dat_locks'),'Final Report locks');
  assert.equal(moduleName('someNewThing'),'Some New Thing');
  assert.notEqual(sealOf('','a'),sealOf('x','a'),'each seal depends on the one before');
  assert.equal(sealOf('p','a'),sealOf('p','a'));
  const line=promotionLine([{tbl:'hr_loans',rowKey:'11111111-1111-4111-8111-111111111111',op:'UPDATE',kind:null,changes:{amount:[1,2]},actor:'majrihr',client:{rid:'r'}},
    {tbl:'hr_loans',rowKey:'11111111-1111-4111-8111-111111111111',op:'UPDATE',kind:null,changes:{emi:[1,2]},actor:'majrihr',client:{rid:'r'}}]);
  assert.equal(line.action,'DB_UPDATE');assert.equal(line.record,'11111111-1111-4111-8111-111111111111');assert.equal(line.kind,'hr_loans');assert.equal(line.detail.rows,1);
  assert.equal(promotionLine([{tbl:'hr_records',rowKey:'k',op:'DELETE',actor:'system',before:{}}]).action,'DB_DELETE');
});
