// Bank accounts of an employee (bank-accounts.mjs) on a real database, through the Dashboard's own parts. The people and numbers are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createDashboard} from './dashboard.mjs';
import {BANK_OTP_TRIES} from './bank-accounts.mjs';
import {createEmployeeMasterUpdate} from './employee-master-update.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const MENUS=['Dashboard','Employee Master','Master Configuration'];
const junior={actor:'majri.hr',name:'Majri HR',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-MAJRI',hrDesktopAccess:[...MENUS,'Payroll Management']}};
const siteHr={actor:'manoharsheshraodeoke',name:'Manohar Sheshrao Deoke',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-MAJRI',hrDesktopAccess:MENUS}};
const rhr={actor:'viratsingh',name:'Virat Singh',role:'super',permissions:{application:'HR',adminLevel:'Super Admin',hrDesktopAccess:MENUS}};
const other={actor:'someone.else',name:'Someone Else',role:'super',permissions:{application:'HR',adminLevel:'Super Admin',hrDesktopAccess:MENUS}};
const sastiHr={actor:'sasti.hr',name:'Sasti HR',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-SASTI',hrDesktopAccess:MENUS}};
const noEdit={actor:'viewer',permissions:{application:'HR',hrDesktopAccess:['Dashboard']}};
// A tiny PNG: the passbook is read from its first bytes.
const PNG='data:image/png;base64,'+Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(40,1)]).toString('base64');

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function bankAccountsScenario(pool){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  for(const file of ['attendance-schema.sql','employee-changes-schema.sql'])await pool.query(await schema(file));
  await pool.query((await schema('employee-register-query-schema.sql')).split(/CREATE INDEX/)[0]);
  const majri=(await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code='WCL-MAJRI'")).rows[0];
  assert.ok(majri,'the seeded site');
  let clock=Date.parse('2026-12-30T06:00:00Z');
  const now=()=>clock;
  const line=(n,name,data)=>pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$2,$3,'WCL-MAJRI',$4,$5,$6,'test')`,
    [id(n),'k'+n,majri.id,majri.name,name,JSON.stringify(data)]);
  // Ramesh: the bank only in his workbook columns, no branch. Mahesh: another account. Sunil: no bank yet.
  await line(201,'Ramesh Yadav',{employeeId:'CMPL201',status:'ACTIVE',designation:'Volvo Driver',sources:[{label:'Sheet / row 2',fields:[['Bank Name','State Bank of India'],['IFSC Code','SBIN0003360'],['Account No','39996200001']]}]});
  await line(202,'Mahesh Sahu',{employeeId:'CMPL202',status:'ACTIVE',designation:'Tipper Driver',accountNo:'30111222333',bankName:'Union Bank',ifscCode:'UBIN0548341',sources:[]});
  await line(203,'Sunil Baiga',{employeeId:'CMPL203',status:'ACTIVE',designation:'Tyre Helper',sources:[]});
  const ramesh=id(201),sunil=id(203);

  // Pulse-II's saved sheets, as a stand-in: Ramesh was paid in Nov 2026 (HPC, approved); nothing is saved for Dec yet.
  const asked=[];
  const salarySheet=async(site,month,scheme)=>{asked.push(site+'|'+month+'|'+scheme);
    return month==='2026-11'&&scheme==='HPC'?{run:{calcNo:'SC-0009',status:'approved'},lines:[{employeeId:'CMPL201',number:'201',name:'Ramesh Yadav',payableDays:26,net:44180,toPay:44180}]}:{run:null,lines:[]};};
  const service=createDashboard(pool,{now,salarySheet});
  const view=(profile,person,more={})=>service.bankAccounts(profile,new URLSearchParams({person,...more}));
  const act=(profile,input)=>service.bankAccountsAction(profile,input);
  const otpOf=async(request,actor)=>{const {rows}=await pool.query("SELECT actor,message FROM hr_telegram_outbox WHERE event_key LIKE $1 ORDER BY event_key DESC",['bank-account-otp:'+request+':%']);
    const mine=rows.filter(row=>row.actor===actor);assert.ok(mine.length>0,'the OTP message is queued for '+actor);return {otp:mine[0].message.match(/OTP: (\d{6})/)[1],message:mine[0].message};};
  const wrongOf=otp=>otp==='000000'?'111111':'000000';
  const dataOf=async n=>(await pool.query('SELECT data FROM hr_employee_master_register WHERE id=$1',[id(n)])).rows[0].data;
  const both=async(asker,request)=>{   // the Site HR's OTP, then the RHR's
    const first=await act(asker,{action:'verify',request,otp:(await otpOf(request,'manoharsheshraodeoke')).otp});
    assert.equal(first.forwarded,true);assert.equal(first.pending.stage,'RHR');assert.deepEqual(first.pending.sentTo,['Virat Singh']);
    return act(rhr,{action:'verify',request,otp:(await otpOf(request,'viratsingh')).otp});
  };

  // 1. The bank on record becomes account 1, Active, by itself. Who may open it: Edit on Employee Master, own site.
  await assert.rejects(view(noEdit,ramesh),error=>error.status===403);
  await assert.rejects(view(sastiHr,ramesh),/not at a site assigned/);
  const first=await view(junior,ramesh);
  assert.deepEqual(first.accounts.map(a=>[a.bankName,a.accountNo,a.ifsc,a.branch,a.active,a.origin]),[['State Bank of India','39996200001','SBIN0003360','',true,'RECORD']]);
  assert.equal(first.pending,null);assert.equal(first.stage,'SITE');assert.equal(first.siteHr,'Manohar Sheshrao Deoke');assert.deepEqual(first.rhr,['Virat Singh']);
  assert.equal(first.accounts[0].used.length,1);assert.equal(first.accounts[0].used[0].from,'','used from: not known');
  // Opening it again adds nothing.
  await view(junior,ramesh);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bank_accounts')).rows[0].n,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bank_account_periods')).rows[0].n,1);
  // A branch filled later on the employee form completes account 1; it is not a new account.
  await pool.query(`UPDATE hr_employee_master_register SET data=data||'{"branch":"Chainpur"}'::jsonb WHERE id=$1`,[ramesh]);
  const pnb={bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'punb0413000',branch:'Singrauli'};

  // 2. What an added account must hold; nobody else's account.
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,accountNo:'123',file:{name:'p.png',data:PNG}}),/9 to 18 digits/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,ifsc:'PUNB1413000',file:{name:'p.png',data:PNG}}),/IFSC is 11 characters/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,branch:'',file:{name:'p.png',data:PNG}}),/Enter the branch/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb}),/Upload the first page of the passbook/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,accountNo:'30111222333',file:{name:'p.png',data:PNG}}),error=>error.status===409&&/already the bank account of CMPL202 Mahesh Sahu/.test(error.message));
  await assert.rejects(act(junior,{action:'add',person:ramesh,bankName:'State Bank of India',accountNo:'39996200001',ifsc:'SBIN0003360',branch:'Chainpur',file:{name:'p.png',data:PNG}}),/already in the list/);

  // 3. Add: the Site HR's OTP first (a junior asks), then the RHR's. Nothing is added before both.
  const adding=await act(junior,{action:'add',person:ramesh,...pnb,file:{name:'pnb passbook.png',data:PNG}});
  assert.equal(adding.waiting,true);assert.equal(adding.pending.kind,'ADD');assert.equal(adding.pending.stage,'SITE');assert.deepEqual(adding.pending.sentTo,['Manohar Sheshrao Deoke']);
  const request=adding.pending.id,toSiteHr=await otpOf(request,'manoharsheshraodeoke');
  assert.match(toSiteHr.message,/your OTP as Site HR is needed \(1st OTP\)/);assert.match(toSiteHr.message,/CMPL201 · Ramesh Yadav/);assert.match(toSiteHr.message,/ADD a bank account/);
  assert.match(toSiteHr.message,/a\/c ••••0098/);assert.ok(!toSiteHr.message.includes('60512340098'),'the account no. is told by its last 4 digits');
  assert.equal((await view(junior,ramesh)).accounts.length,1);
  // A wrong OTP stays counted; somebody else cannot enter it.
  await assert.rejects(act(junior,{action:'verify',request,otp:wrongOf(toSiteHr.otp)}),new RegExp(`Wrong OTP. ${BANK_OTP_TRIES-1} attempts left`));
  await assert.rejects(act(other,{action:'verify',request,otp:toSiteHr.otp}),/Only the person who asked/);
  assert.equal((await view(junior,ramesh)).pending.triesLeft,BANK_OTP_TRIES-1);
  // One OTP a minute for a login.
  await assert.rejects(act(junior,{action:'resend',request}),error=>error.status===429);
  assert.deepEqual(await both(junior,request),{done:'ADD',changed:false,fromMonth:undefined});
  await assert.rejects(act(rhr,{action:'verify',request,otp:toSiteHr.otp}),/already used/);
  const two=await view(junior,ramesh);
  assert.deepEqual(two.accounts.map(a=>[a.bankName,a.active,a.file,a.branch]),[['State Bank of India',true,false,'Chainpur'],['Punjab National Bank',false,true,'Singrauli']]);
  assert.deepEqual(two.accounts[1].approvedBy,['Manohar Sheshrao Deoke','Virat Singh']);assert.equal(two.pending,null);
  assert.equal((await dataOf(201)).accountNo,undefined,'adding moves no salary: the Employee Master is as it was');
  const pnbId=two.accounts[1].id,sbiId=two.accounts[0].id;
  // The passbook is kept with the account.
  const file=await view(junior,ramesh,{file:pnbId});
  assert.equal(file.mime,'image/png');assert.equal(file.name,'pnb passbook.png');
  await assert.rejects(view(junior,ramesh,{file:sbiId}),/No passbook was uploaded with this account/);

  // 4. Make Active: both OTPs, then the Employee Master holds the new bank and the old one stays as Inactive.
  clock+=61_000;
  await assert.rejects(act(junior,{action:'activate',person:ramesh,account:sbiId,reason:'Employee asked'}),/Active one already/);
  await assert.rejects(act(junior,{action:'activate',person:ramesh,account:pnbId,reason:'x'}),/Give the reason/);
  const moving=await act(junior,{action:'activate',person:ramesh,account:pnbId,reason:'Old account closed'});
  assert.equal(moving.pending.kind,'ACTIVATE');assert.equal(moving.pending.detail.fromMonth,'2026-12','Nov is on a saved sheet, so the new bank counts from Dec');
  const toHr=await otpOf(moving.pending.id,'manoharsheshraodeoke');
  assert.match(toHr.message,/MAKE ACTIVE for salary/);assert.match(toHr.message,/Salary from: State Bank of India · a\/c ••••0001/);assert.match(toHr.message,/Salary to: Punjab National Bank · a\/c ••••0098/);assert.match(toHr.message,/From: Dec 2026 salary/);
  // While it waits, the account cannot be removed.
  await assert.rejects(act(junior,{action:'remove',person:ramesh,account:pnbId,reason:'Entered by mistake'}),/waits for its OTP/);
  assert.equal((await dataOf(201)).accountNo,undefined);
  assert.deepEqual(await both(junior,moving.pending.id),{done:'ACTIVATE',changed:true,fromMonth:'2026-12'});
  const saved=await dataOf(201);
  assert.deepEqual([saved.bankName,saved.accountNo,saved.ifscCode,saved.branch],['Punjab National Bank','60512340098','PUNB0413000','Singrauli']);
  const after=await view(junior,ramesh);
  assert.deepEqual(after.accounts.map(a=>[a.bankName,a.active]),[['State Bank of India',false],['Punjab National Bank',true]]);
  assert.deepEqual(after.accounts[0].used.map(u=>[u.from,u.to]),[['','Nov 2026']]);
  assert.deepEqual(after.accounts[1].used.map(u=>[u.from,u.to,u.reason,u.by]),[['Dec 2026','','Old account closed','Majri HR']]);
  // The Directors are told, with the numbers by their last 4 digits.
  const told=(await pool.query("SELECT actor,message FROM hr_telegram_outbox WHERE event_key=$1 ORDER BY actor",['bank-account-active:'+moving.pending.id])).rows;
  assert.deepEqual(told.map(row=>row.actor),['manishchadda','mohitchadda','rahulchadda']);
  assert.match(told[0].message,/Bank for salary changed/);assert.match(told[0].message,/kept as Inactive/);assert.ok(!told[0].message.includes('60512340098'));
  const audits=(await pool.query("SELECT action,detail FROM hr_audit WHERE kind='bankAccounts' ORDER BY id")).rows;
  assert.deepEqual(audits.map(row=>row.action),['BANK_ACCOUNT_OTP_REQUEST','BANK_ACCOUNT_SITE_HR_OTP_ACCEPTED','BANK_ACCOUNT_OTP_REQUEST','BANK_ACCOUNT_ADDED','BANK_ACCOUNT_OTP_REQUEST','BANK_ACCOUNT_SITE_HR_OTP_ACCEPTED','BANK_ACCOUNT_OTP_REQUEST','BANK_ACCOUNT_ACTIVATED']);
  assert.ok(!JSON.stringify(audits).includes('60512340098')&&!JSON.stringify(audits).includes('39996200001'),'no account number in the audit');
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE kind='employeeMasterRegister' AND action='UPDATE' AND record_id=$1",[ramesh])).rows[0].n,1);

  // 5. Salary by bank: Nov under the old account (it was paid there), the next sheet under the new one.
  const salary=(await view(junior,ramesh,{salary:'1'})).salary;
  assert.equal(salary.read,true);assert.equal(salary.amounts,true);
  assert.deepEqual(salary.months,[{month:'2026-11',label:'Nov 2026',account:sbiId,net:44180,approved:true,by:'list',status:'Approved'}]);
  assert.deepEqual(salary.next,{month:'2026-12',label:'Dec 2026',account:pnbId});
  // Without Payroll Management the months are shown, never an amount.
  assert.equal((await view(siteHr,ramesh,{salary:'1'})).salary.months[0].net,null);
  assert.ok(asked.every(one=>one.startsWith('Majri OB|')),'the site is asked by its Pulse-II name');

  // 6. An account the salary went to stays for ever; one never used is removed with a reason.
  await assert.rejects(act(junior,{action:'remove',person:ramesh,account:sbiId,reason:'Entered by mistake'}),error=>error.status===409&&/was used for salary/.test(error.message));
  clock+=61_000;
  const third=await act(junior,{action:'add',person:ramesh,bankName:'Bank of Baroda',accountNo:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',file:{name:'b.png',data:PNG}});
  // Cancel this request: its OTP stops working and nothing is added.
  assert.deepEqual(await act(junior,{action:'cancel',request:third.pending.id}),{cancelled:true});
  await assert.rejects(act(junior,{action:'verify',request:third.pending.id,otp:(await otpOf(third.pending.id,'manoharsheshraodeoke')).otp}),/request is closed/);
  clock+=61_000;
  const again=await act(junior,{action:'add',person:ramesh,bankName:'Bank of Baroda',accountNo:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',file:{name:'b.png',data:PNG}});
  await both(junior,again.pending.id);
  const bob=(await view(junior,ramesh)).accounts.find(a=>a.bankName==='Bank of Baroda');
  await assert.rejects(act(junior,{action:'remove',person:ramesh,account:bob.id,reason:''}),/Give the reason/);
  assert.deepEqual(await act(junior,{action:'remove',person:ramesh,account:bob.id,reason:'Entered by mistake'}),{removed:true});
  assert.deepEqual((await view(junior,ramesh)).accounts.map(a=>a.bankName),['State Bank of India','Punjab National Bank']);
  assert.equal((await pool.query("SELECT status FROM hr_bank_accounts WHERE id=$1",[bob.id])).rows[0].status,'REMOVED','kept, marked removed');

  // 7. Going back to the old account: Make Active on it again, nothing retyped.
  clock+=61_000;
  const back=await act(junior,{action:'activate',person:ramesh,account:sbiId,reason:"Employee's request"});
  await both(junior,back.pending.id);
  const home=await dataOf(201);
  assert.deepEqual([home.bankName,home.accountNo,home.ifscCode,home.branch],['State Bank of India','39996200001','SBIN0003360','Chainpur']);
  const turned=await view(junior,ramesh);
  assert.deepEqual(turned.accounts.map(a=>[a.bankName,a.active,a.used.length]),[['State Bank of India',true,2],['Punjab National Bank',false,1]]);

  // 8. A bank changed by another route is found on the Employee Master and taken into the list as the Active one.
  await pool.query(`UPDATE hr_employee_master_register SET data=data||'{"bankName":"HDFC Bank","accountNo":"50100777253040","ifscCode":"HDFC0002084","branch":"Ramagundam"}'::jsonb WHERE id=$1`,[ramesh]);
  const found=await view(junior,ramesh);
  assert.deepEqual(found.accounts.map(a=>[a.bankName,a.active,a.origin]),[['State Bank of India',false,'RECORD'],['Punjab National Bank',false,'ADDED'],['HDFC Bank',true,'RECORD']]);
  assert.match(found.accounts[2].used[0].reason,/changed outside Bank accounts/);

  // 9. The Site HR asks himself: straight to the RHR. A person with no bank gets the first one the same way.
  const none=await view(siteHr,sunil);
  assert.deepEqual(none.accounts,[]);assert.equal(none.stage,'RHR');assert.equal(none.siteHr,null);
  const mine=await act(siteHr,{action:'add',person:sunil,bankName:'Canara Bank',accountNo:'20334455667',ifsc:'CNRB0001234',branch:'Wani',file:{name:'c.png',data:PNG}});
  assert.equal(mine.pending.stage,'RHR');assert.deepEqual(mine.pending.sentTo,['Virat Singh']);
  assert.deepEqual(await act(siteHr,{action:'verify',request:mine.pending.id,otp:(await otpOf(mine.pending.id,'viratsingh')).otp}),{done:'ADD',changed:false,fromMonth:undefined});
  const canara=(await view(siteHr,sunil)).accounts[0];
  assert.equal(canara.active,false);assert.deepEqual(canara.approvedBy,['Virat Singh']);
  clock+=61_000;
  const start=await act(siteHr,{action:'activate',person:sunil,account:canara.id,reason:'First bank of the employee'});
  assert.equal(start.pending.detail.fromMonth,'','never on a saved sheet: no month is said');
  assert.match((await otpOf(start.pending.id,'viratsingh')).message,/Salary from: no bank on record/);
  await act(rhr,{action:'verify',request:start.pending.id,otp:(await otpOf(start.pending.id,'viratsingh')).otp});
  assert.equal((await dataOf(203)).accountNo,'20334455667');
  assert.equal((await view(siteHr,sunil)).accounts[0].active,true);
  // The same account cannot be added to another employee's list.
  clock+=61_000;
  await assert.rejects(act(junior,{action:'add',person:ramesh,bankName:'Canara Bank',accountNo:'20334455667',ifsc:'CNRB0001234',branch:'Wani',file:{name:'c.png',data:PNG}}),error=>error.status===409&&/One account cannot be on two employees/.test(error.message));

  /* 9. The list of all changes of bank across employees (30 Dec 2026): every time another account became the salary bank,
     newest first; the bank that was on record before the list is no change. */
  const changesOf=(profile,more={})=>service.bankAccounts(profile,new URLSearchParams({changes:'1',...more}));
  const all=await changesOf(junior);
  assert.deepEqual(all.changes.map(one=>[one.code,one.reason,one.how]),[
    ['CMPL203','First bank of the employee','Make Active (OTP)'],
    ['CMPL201','Found on the Employee Master (changed outside Bank accounts)','Outside Bank accounts'],
    ['CMPL201',"Employee's request",'Make Active (OTP)'],
    ['CMPL201','Old account closed','Make Active (OTP)']]);
  const [firstBank,outside,wentBack,moved]=all.changes;
  // A bank changed by another road was found when the window was opened: no asker, no OTP, the day it was found.
  assert.deepEqual([outside.oldAccount,outside.by,outside.approvedBy],['39996200001','',[]]);assert.match(outside.from,/^Found on \d\d-\d\d-\d{4}$/);
  assert.equal(firstBank.oldAccount,'','no bank on record before');assert.equal(firstBank.newAccount,'20334455667');assert.equal(firstBank.from,'The next salary sheet saved');
  assert.deepEqual([moved.oldBank,moved.oldAccount,moved.newAccount,moved.from],['State Bank of India','39996200001',moved.newAccount,'Dec 2026 salary']);
  assert.deepEqual([wentBack.oldAccount,wentBack.newAccount],[moved.newAccount,'39996200001'],'going back is a change too');
  assert.equal(moved.by,'Majri HR');assert.deepEqual(moved.approvedBy,['Manohar Sheshrao Deoke','Virat Singh']);
  assert.equal(moved.site,(await view(junior,ramesh)).person.site);assert.equal(all.more,false);assert.equal(all.allSites,false);
  // Dates are India days; a login of another site sees none of them; a login without Edit is refused.
  const today=new Date(clock+19_800_000).toISOString().slice(0,10),next=new Date(clock+19_800_000+86_400_000).toISOString().slice(0,10);
  assert.equal((await changesOf(junior,{from:today,to:today})).changes.length,4);
  assert.equal((await changesOf(junior,{from:next})).changes.length,0);
  assert.equal((await changesOf(sastiHr)).changes.length,0);
  assert.equal((await changesOf(rhr)).changes.length,4);
  await assert.rejects(changesOf(noEdit),error=>error.status===403);
  await assert.rejects(changesOf(junior,{from:'30-12-2026'}),/Choose the dates again/);

  // 10. The second bank account of a joining form: taken into the list as Inactive once the employee is Active, once, with its passbook.
  const office=(first,second)=>({'Bank Name':'Bank of India','IFSC Code':'BKID0008712','Branch Name':'Majri','Bank Account No':first,
    'Second Bank Name':'Canara Bank','Second Account No':second,'Second IFSC Code':'CNRB0001234','Second Branch Name':'Warora','Second bank passbook / cancelled cheque':'second.png'});
  const joined=(n,code,name,status,data)=>pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employees',$2,$3,$4,$5,'majri.junior','majri.junior')",
    [id(n),code,name,JSON.stringify({siteId:majri.id,designation:'Helper',officeData:data}),status]);
  await joined(301,'CMLL22601','Anil Kol','ACTIVE',office('870010110001234','110022003300'));
  await joined(302,'CMLL22602','Bablu Gond','ACTIVE',office('870010110005678','30111222333'));   // Mahesh's account
  await joined(303,'CMLL22603','Chotu Sen','PENDING',office('870010110009999','110022004400'));  // not approved yet
  const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employeeDocuments',$3,'second.png',$2,'ACTIVE','majri.junior','majri.junior')",
    [id(401),JSON.stringify({name:'second.png',mime:'image/png',content:png.toString('base64'),employeeId:id(301),employeeCode:'CMLL22601',documentType:'Second bank passbook / cancelled cheque'}),'DOC-401']);
  clock+=10*60_000;
  // The kept reading of the people is given as it is while a new one is read, so a new employee is taken a minute later.
  let took={employees:0,added:0};
  for(let tries=0;tries<40&&!took.employees;tries++){took=await service.joiningBankAccounts();if(!took.employees)await new Promise(done=>setTimeout(done,250));}
  assert.deepEqual(took,{employees:2,added:1});
  const anil=await view(junior,id(301));
  assert.deepEqual(anil.accounts.map(one=>[one.accountNo,one.active,one.origin,one.file]).sort(),[['110022003300',false,'JOINING',true],['870010110001234',true,'RECORD',false]],'the second account is Inactive; the first stays the salary bank');
  assert.match(anil.accounts.find(one=>one.origin==='JOINING').addedBy,/Joining form/);
  const kept=(await pool.query("SELECT file_data,mime FROM hr_bank_accounts WHERE account_no='110022003300'")).rows[0];
  assert.equal(Buffer.compare(kept.file_data,png),0);assert.equal(kept.mime,'image/png');
  // Another employee's account is not taken: noted with the reason, and whoever made the form is told.
  assert.equal((await view(junior,id(302))).accounts.length,1);
  const note=(await pool.query('SELECT data FROM hr_bank_account_joining WHERE employee_id=$1',[id(302)])).rows[0].data;
  assert.equal(note.added,false);assert.match(note.reason,/CMPL202 Mahesh Sahu/);
  const toldHr=(await pool.query("SELECT actor,message FROM hr_telegram_outbox WHERE event_key=$1",['bank-account-joining:'+id(302)])).rows;
  assert.equal(toldHr.length,1);assert.equal(toldHr[0].actor,'majri.junior');assert.match(toldHr[0].message,/NOT added/);assert.ok(!toldHr[0].message.includes('30111222333'),'the account no. is never in Telegram');
  // Once only; a form not approved yet is not read; no bank change is listed for it (no salary moved).
  assert.deepEqual(await service.joiningBankAccounts(),{employees:0,added:0});
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_bank_accounts WHERE origin='JOINING'")).rows[0].n,1);
  assert.equal((await changesOf(junior)).changes.length,4);

  // 11. The second bank account of an Employee Master Excel file: added as Inactive on Save; another employee's account is not.
  const importer={...rhr,permissions:{...rhr.permissions,hrDesktopAccess:[...MENUS,'Master Configuration','Employee Master']}};
  const second=accountNo=>({secondBankName:'Canara Bank',secondAccountNo:accountNo,secondIfsc:'CNRB0001234',secondBranch:'Warora'});
  const sunilBefore=(await view(junior,sunil)).accounts.length;
  const sent=await createEmployeeMasterUpdate(pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(importer,{apply:true,file:'Majri.xlsx',rows:[
    {employeeId:'CMPL203',sheet:'S',row:2,values:{name:'Sunil Baiga',...second('110022007700')}},
    {employeeId:'CMPL202',sheet:'S',row:3,values:{name:'Mahesh Sahu',...second('110022003300')}}]});   // Anil's second account
  assert.equal(sent.secondAccounts,1);assert.match(sent.ignoredList[0].detail,/in the bank accounts of CMLL22601 Anil Kol/);
  const sunilNow=(await view(junior,sunil)).accounts;
  assert.equal(sunilNow.length,sunilBefore+1);
  const imported=sunilNow.find(one=>one.accountNo==='110022007700');
  assert.deepEqual([imported.origin,imported.active,imported.file],['IMPORT',false,false]);assert.match(imported.addedBy,/Excel import \(Virat Singh\)/);
  assert.equal((await changesOf(junior)).changes.length,4,'no salary moved, so no bank change is listed');
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('bank accounts: added and made Active only after the OTPs; the old account stays as Inactive',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS bank_accounts_test CASCADE; CREATE SCHEMA bank_accounts_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=bank_accounts_test'});
  try{await bankAccountsScenario(pool);}finally{await pool.end();}
});
