// Bank accounts of an employee (bank-accounts.mjs) on a real database, through the Dashboard's own parts. The people and numbers are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createDashboard} from './dashboard.mjs';
import {BANK_OTP_TRIES} from './bank-accounts.mjs';
import {approvedBanks} from './mis-salary-details.mjs';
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
  const ramesh=id(201),mahesh=id(202),sunil=id(203);
  let decemberApproved=false,pulseDown=false;

  // Pulse-II's saved sheets, as a stand-in: Ramesh was paid in Nov 2026 (HPC, approved); Dec is saved and waits for the Director.
  const asked=[];
  const salarySheet=async(site,month,scheme)=>{asked.push(site+'|'+month+'|'+scheme);
    if(month==='2026-12'&&scheme==='HPC')return {run:{calcNo:'SC-0021',status:decemberApproved?'approved':'saved'},lines:[{employeeId:'CMPL201',number:'201',name:'Ramesh Yadav',net:43000,toPay:43000}]};
    return month==='2026-11'&&scheme==='HPC'?{run:{calcNo:'SC-0009',status:'approved'},lines:[{employeeId:'CMPL201',number:'201',name:'Ramesh Yadav',payableDays:26,net:44180,toPay:44180}]}:{run:null,lines:[]};};
  const service=createDashboard(pool,{now,salarySheet,bankReceived:async()=>{if(pulseDown)throw new Error('down');return new Map([['203',{last4:'5667'}]]);}});
  const view=(profile,person,more={})=>service.bankAccounts(profile,new URLSearchParams({person,...more}));
  const act=(profile,input)=>service.bankAccountsAction(profile,input);
  const otpOf=async(request,actor)=>{const {rows}=await pool.query("SELECT actor,message FROM hr_telegram_outbox WHERE event_key LIKE $1 ORDER BY event_key DESC",['bank-account-otp:'+request+':%']);
    const mine=rows.filter(row=>row.actor===actor);assert.ok(mine.length>0,'the OTP message is queued for '+actor);return {otp:mine[0].message.match(/OTP: (\d{6})/)[1],message:mine[0].message};};
  const wrongOf=otp=>otp==='000000'?'111111':'000000';
  const dataOf=async n=>(await pool.query('SELECT data FROM hr_employee_master_register WHERE id=$1',[id(n)])).rows[0].data;
  // 1. The bank on record becomes account 1, Active, by itself. Who may open it: Edit on Employee Master, own site.
  await assert.rejects(view(noEdit,ramesh),error=>error.status===403);
  await assert.rejects(view(sastiHr,ramesh),/not at a site assigned/);
  const first=await view(junior,ramesh);
  assert.deepEqual(first.accounts.map(a=>[a.bankName,a.accountNo,a.ifsc,a.branch,a.active,a.origin]),[['State Bank of India','39996200001','SBIN0003360','',true,'RECORD']]);
  assert.equal(first.pending,null);assert.deepEqual(first.rhr,['Virat Singh']);
  assert.equal(first.accounts[0].used.length,1);assert.equal(first.accounts[0].used[0].from,'','used from: not known');
  // Opening it again adds nothing.
  await view(junior,ramesh);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bank_accounts')).rows[0].n,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bank_account_periods')).rows[0].n,1);
  // A branch filled later on the employee form completes account 1; it is not a new account.
  await pool.query(`UPDATE hr_employee_master_register SET data=data||'{"branch":"Chainpur"}'::jsonb WHERE id=$1`,[ramesh]);
  const pnb={bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'punb0413000',branch:'Singrauli'},paper={name:'p.png',data:PNG},why='Old account closed';
  const waitingOf=profile=>service.bankAccounts(profile,new URLSearchParams({waiting:'1'}));
  const reportOf=(profile,more={})=>service.bankAccounts(profile,new URLSearchParams({report:'1',...more}));
  const checkOf=profile=>service.bankAccounts(profile,new URLSearchParams({check:'1'}));

  // 2. What a change must hold; nobody else's account.
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,file:paper}),/Choose whether this account is used for salary/,'an older open page is told');
  const sal={use:'salary',reason:why};
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,...sal,accountNo:'123',file:paper}),/9 to 18 digits/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,...sal,branch:'',file:paper}),/Enter the branch/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,...sal}),/Upload the first page of the passbook/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,use:'salary',reason:'x',file:paper}),/Give the reason/);
  await assert.rejects(act(junior,{action:'add',person:ramesh,...pnb,...sal,accountNo:'30111222333',file:paper}),error=>error.status===409&&/already the bank account of CMPL202 Mahesh Sahu/.test(error.message));
  await assert.rejects(act(junior,{action:'add',person:ramesh,bankName:'State Bank of India',accountNo:'39996200001',ifsc:'SBIN0003360',branch:'Chainpur',...sal,file:paper}),/already in the list/);

  // 3. Kept in the waiting list: no OTP, nothing changed. A newer change of the person takes its place.
  const before=await checkOf(junior);
  assert.deepEqual(before.sites.map(s=>[s.site,s.rhr,s.employees,s.ready,s.waiting,s.none]),[['Majri OB','Virat Singh',3,2,0,1]]);
  assert.match(before.people[0].wrong,/No bank on record/);assert.equal(before.people[0].code,'CMPL203');
  const wrongOne=await act(junior,{action:'add',person:ramesh,...pnb,accountNo:'60512340099',...sal,file:paper});
  assert.equal(wrongOne.kept,true);assert.equal(wrongOne.sent,false);assert.equal(wrongOne.pending.state,'RHR');
  const r1=(await act(junior,{action:'add',person:ramesh,...pnb,...sal,file:{name:'pnb passbook.png',data:PNG}})).pending.id;
  const s1=(await act(siteHr,{action:'add',person:sunil,bankName:'Canara Bank',accountNo:'20334455667',ifsc:'CNRB0001234',branch:'Wani',use:'salary',reason:'First bank of the employee',file:paper})).pending.id;
  const m1=(await act(junior,{action:'add',person:mahesh,bankName:'Bank of Baroda',accountNo:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',use:'record',file:paper})).pending.id;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_telegram_outbox')).rows[0].n,0,'keeping sends nothing');
  const held=await waitingOf(junior);
  assert.deepEqual(held.rows.map(r=>[r.code,r.state,r.salary,r.old?.accountNo||'',r.accountNo,r.mayReturn]),[['CMPL202','RHR',false,'30111222333','25480100009876',false],['CMPL201','RHR',true,'39996200001','60512340098',false],['CMPL203','RHR',true,'','20334455667',false]]);
  assert.equal((await waitingOf(sastiHr)).rows.length,0);assert.equal((await waitingOf(rhr)).rows[0].mayReturn,true);
  await assert.rejects(waitingOf(noEdit),error=>error.status===403);
  assert.equal((await service.bankAccounts(rhr,new URLSearchParams({request:r1}))).name,'pnb passbook.png','the RHR opens the passbook before giving the OTP');
  await assert.rejects(service.bankAccounts(sastiHr,new URLSearchParams({request:r1})),error=>error.status===403);
  // The same account cannot wait for two employees.
  await assert.rejects(act(junior,{action:'add',person:mahesh,...pnb,...sal,file:paper}),/One account cannot be on two employees/);
  const during=await checkOf(junior);
  assert.deepEqual(during.sites.map(s=>[s.ready,s.waiting,s.none]),[[1,2,0]],'an account only kept on record is no salary risk');
  assert.match(during.people.find(p=>p.code==='CMPL201').wrong,/old account/);

  // 4. The RHR sends one back with a reason; it cannot be sent before it is corrected.
  await assert.rejects(act(junior,{action:'back',ids:[m1],reason:'Passbook is not readable'}),/Only the RHR/);
  await act(rhr,{action:'back',ids:[m1],reason:'Passbook is not readable'});
  assert.equal((await waitingOf(junior)).rows.find(r=>r.code==='CMPL202').state,'BACK');
  await assert.rejects(act(junior,{action:'send',ids:[r1,m1]}),/CMPL202 Mahesh Sahu was sent back/);
  assert.match((await pool.query("SELECT message FROM hr_telegram_outbox WHERE event_key LIKE 'bank-account-back:%'")).rows[0].message,/Passbook is not readable/);
  const m2=(await act(junior,{action:'add',person:mahesh,bankName:'Bank of Baroda',accountNo:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',use:'record',file:paper})).pending.id;

  // 5. One OTP for all three, straight to the RHR; account numbers by their last 4 digits.
  await assert.rejects(act(sastiHr,{action:'send',ids:[r1]}),error=>error.status===403);
  const bulk=await act(junior,{action:'send',ids:[r1,s1,m2]});
  assert.deepEqual(bulk.batches.map(b=>[b.sentTo,b.count]),[[['Virat Singh'],3]]);
  const batch=bulk.batches[0].id,told1=await otpOf(batch,'viratsingh');
  assert.equal((await pool.query("SELECT count(DISTINCT actor)::int AS n FROM hr_telegram_outbox WHERE event_key LIKE 'bank-account-otp:%'")).rows[0].n,1,'the Site HR gets no OTP');
  assert.match(told1.message,/3 employees · asked by Majri HR/);assert.match(told1.message,/CMPL201 · Ramesh Yadav/);assert.match(told1.message,/State Bank of India ••••0001 → Punjab National Bank ••••0098/);
  assert.match(told1.message,/No bank on record → Canara Bank ••••5667/);assert.match(told1.message,/Only kept as Inactive/);assert.ok(!told1.message.includes('60512340098'));
  assert.equal((await waitingOf(junior)).rows[0].state,'SENT');assert.equal((await waitingOf(junior)).batches.length,1);
  await assert.rejects(act(junior,{action:'resend',batch}),error=>error.status===429);
  await assert.rejects(act(junior,{action:'verify',batch,otp:wrongOf(told1.otp)}),new RegExp(`Wrong OTP. ${BANK_OTP_TRIES-1} attempts left`));
  assert.equal((await waitingOf(junior)).batches[0].triesLeft,BANK_OTP_TRIES-1,'a wrong try stays counted');
  await assert.rejects(act(other,{action:'verify',batch,otp:told1.otp}),/Only the person who asked/);
  // Sent again: the earlier OTP stops working.
  clock+=61_000;
  const again=(await act(junior,{action:'resend',batch})).batches[0].id,told2=await otpOf(again,'viratsingh');
  await assert.rejects(act(junior,{action:'verify',batch,otp:told1.otp}),/closed/);
  // Meanwhile Sunil's new account became another employee's: named, kept in the list, the others saved.
  await pool.query(`INSERT INTO hr_bank_accounts(id,person_key,person_id,employee_code,employee_name,bank_name,account_no,ifsc,branch,added_by) VALUES($1,'n:999','x','CMPL999','Some One','Canara Bank','20334455667','CNRB0001234','Wani','test')`,[id(900)]);
  const done=await act(junior,{action:'verify',batch:again,otp:told2.otp});
  assert.deepEqual(done.saved.map(one=>[one.code,one.salary,one.from]).sort(),[['CMPL201',true,'Dec 2026'],['CMPL202',false,'']]);
  assert.deepEqual(done.refused.map(one=>[one.code,one.reason]),[['CMPL203','This account now belongs to CMPL999 Some One.']]);
  await assert.rejects(act(junior,{action:'verify',batch:again,otp:told2.otp}),/already used/);
  const left=await waitingOf(junior);
  assert.deepEqual(left.rows.map(r=>[r.code,r.state,r.note]),[['CMPL203','RHR','This account now belongs to CMPL999 Some One.']]);
  assert.equal((await dataOf(203)).accountNo,undefined);
  const saved=await dataOf(201);
  assert.deepEqual([saved.bankName,saved.accountNo,saved.ifscCode,saved.branch],['Punjab National Bank','60512340098','PUNB0413000','Singrauli']);
  assert.equal((await dataOf(202)).accountNo,'30111222333','kept on record only: no salary moves');
  const after=await view(junior,ramesh);
  assert.deepEqual(after.accounts.map(a=>[a.bankName,a.active,a.file]),[['State Bank of India',false,false],['Punjab National Bank',true,true]]);
  assert.deepEqual(after.accounts[0].used.map(u=>[u.from,u.to]),[['','Nov 2026']]);
  assert.deepEqual(after.accounts[1].used.map(u=>[u.from,u.to,u.reason,u.by]),[['Dec 2026','','Old account closed','Majri HR']]);
  assert.deepEqual(after.accounts[1].approvedBy,['Virat Singh']);
  const pnbId=after.accounts[1].id,sbiId=after.accounts[0].id;
  assert.equal((await view(junior,ramesh,{file:pnbId})).name,'pnb passbook.png');
  // One summary to the Directors for the list, with the salary changes only.
  const told=(await pool.query("SELECT actor,message FROM hr_telegram_outbox WHERE event_key LIKE 'bank-account-active:%' ORDER BY actor")).rows;
  assert.deepEqual(told.map(row=>row.actor),['manishchadda','mohitchadda','rahulchadda']);
  assert.match(told[0].message,/changed: 1 employee/);assert.match(told[0].message,/Ramesh Yadav/);assert.ok(!/Mahesh/.test(told[0].message)&&!told[0].message.includes('60512340098'));
  const audits=(await pool.query("SELECT action,detail FROM hr_audit WHERE kind='bankAccounts' ORDER BY id")).rows;
  assert.ok(audits.some(row=>row.action==='BANK_ACCOUNT_OTP_ACCEPTED'));
  for(const no of ['60512340098','39996200001','20334455667','25480100009876'])assert.ok(!JSON.stringify(audits).includes(no),'no account number in the audit');

  // 6. What Pulse-II is told: only the approved account that is still the bank on record.
  assert.deepEqual((await approvedBanks(pool)).map(({approvedAt,...one})=>one),[{number:'201',bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'PUNB0413000'}]);

  // 7. Salary by bank and the month: Dec is saved but not approved, so it already goes to the new account; once approved, the next.
  const salary=(await view(junior,ramesh,{salary:'1'})).salary;
  assert.deepEqual(salary.months.map(m=>[m.month,m.account,m.net,m.status]),[['2026-11',sbiId,44180,'Approved'],['2026-12',pnbId,43000,'Sheet saved']]);
  assert.deepEqual(salary.next,{month:'2026-12',label:'Dec 2026',account:pnbId});
  assert.equal((await view(siteHr,ramesh,{salary:'1'})).salary.months[0].net,null,'no amount without Payroll Management');
  assert.ok(asked.every(one=>one.startsWith('Majri OB|')));
  decemberApproved=true;clock+=10*60_000;
  const back1=await act(junior,{action:'activate',person:ramesh,account:sbiId,reason:"Employee's request",send:true});
  assert.equal(back1.sent,true);assert.equal(back1.pending.state,'SENT');
  await assert.rejects(act(junior,{action:'remove',person:ramesh,account:sbiId,reason:'Entered by mistake'}),/was used for salary/);
  const home=await act(rhr,{action:'verify',batch:back1.pending.batch.id,otp:(await otpOf(back1.pending.batch.id,'viratsingh')).otp});
  assert.deepEqual(home.saved.map(one=>one.from),['Jan 2027'],'the approved December stays with the account it was approved for');
  assert.equal((await dataOf(201)).accountNo,'39996200001');
  // Asked again within the minute: kept all the same, and said.
  const quick=await act(junior,{action:'activate',person:ramesh,account:pnbId,reason:why,send:true});
  assert.equal(quick.sent,false);assert.match(quick.notSent,/less than a minute ago/);assert.equal(quick.pending.state,'RHR');
  await assert.rejects(act(junior,{action:'remove',person:mahesh,account:(await view(junior,mahesh)).accounts.find(a=>a.active).id,reason:'Entered by mistake'}),/was used for salary/);
  const bob=(await view(junior,mahesh)).accounts.find(a=>a.bankName==='Bank of Baroda');
  assert.deepEqual(await act(junior,{action:'remove',person:mahesh,account:bob.id,reason:'Entered by mistake'}),{removed:true});
  // Cancel the OTP: the change stays in the list. Taken out: gone, nothing changed.
  clock+=61_000;
  const out=(await act(junior,{action:'send',ids:[quick.pending.id]})).batches[0].id;
  assert.deepEqual(await act(junior,{action:'cancel',batch:out}),{cancelled:true});
  assert.equal((await waitingOf(junior)).rows.find(r=>r.code==='CMPL201').state,'RHR');
  assert.deepEqual(await act(junior,{action:'drop',id:quick.pending.id}),{removed:true});
  assert.equal((await view(junior,ramesh)).pending,null);
  // A person who left meanwhile is named; nothing is saved for that person.
  clock+=61_000;
  await pool.query("DELETE FROM hr_bank_accounts WHERE id=$1",[id(900)]);
  const s2=(await act(junior,{action:'send',ids:[s1]})).batches[0].id,sOtp=(await otpOf(s2,'viratsingh')).otp;
  const first2=await act(junior,{action:'verify',batch:s2,otp:sOtp});
  assert.deepEqual(first2.saved.map(one=>[one.code,one.from]),[['CMPL203','']],'on no saved sheet: no month is said');
  assert.equal((await dataOf(203)).accountNo,'20334455667');

  // 8. A bank changed by another route is found on the Employee Master and taken into the list as the Active one.
  await pool.query(`UPDATE hr_employee_master_register SET data=data||'{"bankName":"HDFC Bank","accountNo":"50100777253040","ifscCode":"HDFC0002084","branch":"Ramagundam"}'::jsonb WHERE id=$1`,[ramesh]);
  const found=await view(junior,ramesh);
  assert.deepEqual(found.accounts.map(a=>[a.bankName,a.active,a.origin]),[['State Bank of India',false,'RECORD'],['Punjab National Bank',false,'ADDED'],['HDFC Bank',true,'RECORD']]);
  assert.deepEqual((await approvedBanks(pool)).map(one=>one.number),['203'],'an account changed by another road is no approved one');

  // 9. The Bank update report: every change with who, when, the approval and the salary month; the site's own login only.
  const all=await reportOf(junior);
  assert.deepEqual(all.rows.map(one=>[one.code,one.status,one.use,one.oldAccount,one.newAccount,one.from,one.pulse]).sort(),[
    ['CMPL201','Changed outside','For salary','39996200001','50100777253040',all.rows.find(one=>one.status==='Changed outside').from,'Not known'],
    ['CMPL201','Updated','For salary','39996200001','60512340098','Dec 2026','Changed again later'],
    ['CMPL201','Updated','For salary','60512340098','39996200001','Jan 2027','Changed again later'],
    ['CMPL202','Updated','Kept as Inactive','30111222333','25480100009876','','Not needed'],
    ['CMPL203','Updated','For salary','','20334455667','The next salary sheet','New bank received']].sort());
  const pnbRow=all.rows.find(one=>one.newAccount==='60512340098');
  assert.deepEqual([pnbRow.by,pnbRow.reason,pnbRow.passbook,pnbRow.approvedBy,pnbRow.site,pnbRow.oldBranch],['Majri HR','Old account closed','Uploaded','Virat Singh','Majri OB','Chainpur']);
  assert.ok(pnbRow.at&&pnbRow.otpAt&&pnbRow.approvedAt);
  assert.deepEqual(all.sites.map(s=>[s.site,s.rhr,s.employees]),[['Majri OB','Virat Singh',3]]);
  // The Employees figure opens the people it counts, of the login's own sites only.
  const staffOf=(profile,site)=>service.bankAccounts(profile,new URLSearchParams({employees:'1',site}));
  assert.deepEqual((await staffOf(junior,'Majri OB')).people.map(one=>one.code).sort(),['CMPL201','CMPL202','CMPL203']);
  assert.equal((await staffOf(junior,'')).people.length,3);assert.equal((await staffOf(junior,'Sasti OB')).people.length,0);
  assert.ok((await staffOf(sastiHr,'')).people.every(one=>one.site==='Sasti OB'));await assert.rejects(staffOf(noEdit,''),error=>error.status===403);
  const today=new Date(clock+19_800_000).toISOString().slice(0,10),next=new Date(clock+19_800_000+86_400_000).toISOString().slice(0,10);
  assert.equal((await reportOf(junior,{from:today,to:today})).rows.length,5);assert.equal((await reportOf(junior,{from:next})).rows.length,0);
  assert.equal((await reportOf(sastiHr)).rows.length,0);await assert.rejects(reportOf(noEdit),error=>error.status===403);
  await assert.rejects(reportOf(junior,{from:'30-12-2026'}),/Choose the dates again/);
  // The frozen bank box: nobody is without a bank now; three employees were saved with an OTP this month, none in the next, none at another site.
  const figuresOf=profile=>service.bankAccounts(profile,new URLSearchParams({figures:'1'}));
  const three=await figuresOf(junior);assert.equal(three.saved,3);assert.equal(three.none,(await service.bankAccounts(junior,new URLSearchParams({check:'1'}))).sites.reduce((sum,one)=>sum+one.none,0));
  assert.deepEqual(await figuresOf(sastiHr),{none:0,saved:0});await assert.rejects(figuresOf(noEdit),error=>error.status===403);
  pulseDown=true;
  assert.equal((await reportOf(junior)).rows.find(one=>one.code==='CMPL203').pulse,'Not known: Pulse-II could not be read');
  const salaryChanges=async()=>(await reportOf(junior)).rows.filter(one=>one.use==='For salary').length;
  assert.equal(await salaryChanges(),4);

  /* 9b. Requests of before 31 Dec 2026: one that waited for the Site HR's OTP goes to the RHR's list at the start of the server. */
  await pool.query(`INSERT INTO hr_bank_account_requests(id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,kind,detail,stage,otp_hash,expires_at,requested_by) VALUES($1,'n:202',$2,'CMPL202','Mahesh Sahu',$3,'WCL-MAJRI','Majri OB','ACTIVATE',$4,'SITE','x',now(),'majri.hr')`,
    [id(901),mahesh,majri.id,JSON.stringify({account:pnbId,reason:'Old account closed'})]);
  const whole=base.join('\n'),start=whole.indexOf('-- A request that waited for a Site HR');
  await pool.query(whole.slice(start,whole.indexOf('-- The second bank account of a joining form',start)));
  const moved=(await waitingOf(rhr)).rows.find(r=>r.code==='CMPL202');
  assert.deepEqual([moved.state,moved.salary,moved.bankName,moved.old.accountNo,moved.file],['RHR',true,'Punjab National Bank','30111222333',true]);
  await act(junior,{action:'drop',id:id(901)});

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
  assert.equal(await salaryChanges(),4);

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
  assert.equal(await salaryChanges(),4,'no salary moved, so no bank change is listed');
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('bank accounts: a waiting list, one OTP of the RHR for many, the salary check and the report',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS bank_accounts_test CASCADE; CREATE SCHEMA bank_accounts_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=bank_accounts_test'});
  try{await bankAccountsScenario(pool);}finally{await pool.end();}
});
