// Dashboard (dashboard.mjs): every tab read from a real database, with HR Pulse's own tables. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createDashboard,DASHBOARD_TABS} from './dashboard.mjs';
import {defaultReconMonth} from './salary-reconciliation.mjs';
import {ANALYTICS_TABS} from './hr-analytics.mjs';
import {istDay,addDays,monthOf} from './dashboard-data.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ALL=['Dashboard','Payroll Management','Employee Master'];
const admin={actor:'head.office',name:'Head Office',role:'super',permissions:{application:'HR',adminLevel:'Super Admin',hrDesktopAccess:ALL}};
const majriHr={actor:'majri.hr',name:'Majri HR',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-MAJRI',hrDesktopAccess:['Dashboard']}};
const noMenu={actor:'x',permissions:{application:'HR',hrDesktopAccess:['Employee Master']}};

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function dashboardScenario(pool){
  // schema.sql changes a Telegram table that telegram-schema.sql makes, and that file needs hr_records: on a database
  // that has neither, those lines of schema.sql are run after the Telegram tables exist.
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  for(const file of ['attendance-schema.sql','employee-changes-schema.sql'])await pool.query(await schema(file));
  // Only the function of this file: its index is made CONCURRENTLY by the server's own setup, outside any transaction.
  await pool.query((await schema('employee-register-query-schema.sql')).split(/CREATE INDEX/)[0]);
  await pool.query(`CREATE TABLE IF NOT EXISTS hr_working_now (actor text PRIMARY KEY, name text NOT NULL DEFAULT '', scope text NOT NULL DEFAULT 'none', sites text[] NOT NULL DEFAULT '{}', seen_at timestamptz NOT NULL DEFAULT now())`);
  const site=async code=>(await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code=$1",[code])).rows[0];
  const majri=await site('WCL-MAJRI'),sasti=await site('WCL-SASTI');
  assert.ok(majri&&sasti,'the seeded sites');
  const today=istDay(Date.now()),month=monthOf(today),yesterday=addDays(today,-1);
  const record=(n,kind,code,name,data,status='ACTIVE')=>pool.query('INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[id(n),kind,code,name,JSON.stringify(data),status,'test']);
  const line=(n,where,name,data)=>pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,'test')`,
    [id(n),'k'+n,where.id,where===majri?'WCL-MAJRI':'WCL-SASTI',where.name,name,JSON.stringify(data)]);
  const sources=fields=>[{label:'Sheet / row 2',fields}];
  // Majri: a driver with every detail and a licence that has expired, an operator who left this month, a helper with nothing.
  await line(101,majri,'Ramesh Kumar',{employeeId:'CMPL101',status:'ACTIVE',department:'Operations',designation:'Dumper Driver',category:'Driver',reportingTo:'Boss',contact:'9',workingHours:'8',
    // His bank account, salary scheme and date of joining are only in the columns of the workbook, as at Gauri Pauni OB.
    sources:sources([['BANK A/C NO.','1'],['Salary Type','HPC'],['DATE OF JOINING','01-Feb-2020'],['UAN NO','100200300'],['DL VALID UPTO',addDays(today,-5).split('-').reverse().join('-')],['DATE OF BIRTH','10/05/1990'],['AADHAR NO','1234'],['VTC DATE TO',addDays(today,20)]])});
  await line(102,majri,'Suresh Yadav',{employeeId:'CMPL102',status:'LEFT',leavingDate:today,department:'Operations',designation:'Excavator Operator',joiningDate:'2021-06-15',sources:[]});
  await line(103,majri,'Anil Singh',{employeeId:'103',status:'',department:'',designation:'Helper'});
  // Sasti: one driver, and a line the joining form below is merged into.
  await line(201,sasti,'Vijay Patel',{employeeId:'CMPL201',status:'ACTIVE',department:'Operations',designation:'Tipper Driver',joiningDate:month+'-02',sources:sources([['Account Number','2']])});
  await line(202,sasti,'Old Name',{employeeId:'CMLL0202',status:'ACTIVE',designation:'Clerk'});
  await record(300,'employees','CMPL202','Mohan Lal',{siteId:sasti.id,officeData:{'Designation *':'Supervisor','Department *':'Stores','Joining Date *':month+'-03','UAN':'55','Bank Account No':'77','DL Valid Upto':addDays(today,10)}});
  await record(301,'employees','CMPL900','Dinesh Sahu',{siteId:majri.id,officeData:{'Designation *':'Mechanic','Joining Date *':'2026-01-10'}});
  await record(302,'employees','CMPL901','Waiting Person',{siteId:majri.id,officeData:{}},'PENDING');
  // Requests: leave today (approved, by register line), leave waiting, out duty today, a gate pass, a comp off.
  await record(400,'leaveTypes','PL-T','Privilege Leave',{code:'PL',isPaid:true});
  await record(401,'leaveRequests','LR-1','LR-1',{employeeId:id(101),employeeName:'Ramesh Kumar',fromDate:yesterday,toDate:addDays(today,1),days:3,leaveTypeId:id(400)},'APPROVED');
  await record(402,'leaveRequests','LR-2','LR-2',{employeeId:id(201),employeeName:'Vijay Patel',fromDate:addDays(today,2),toDate:addDays(today,2),days:1,leaveTypeId:id(400)},'PENDING');
  await record(403,'leaveRequests','LR-3','LR-3',{employeeId:id(101),fromDate:today,toDate:today,days:1,__importDraft:'true'},'APPROVED');
  await record(404,'outDutyRequests','OD1','OD1',{employeeId:id(301),employeeName:'Dinesh Sahu',siteId:majri.id,outDutyDate:today,toDate:today,dutyType:'VTC training'},'APPROVED');
  await record(405,'gatePasses','GP1','GP1',{employeeId:id(301),siteId:majri.id,passDate:today,passType:'Personal'},'PENDING');
  const approval=(n,recordN,step,approvers,daysAgo,state='PENDING')=>pool.query(`INSERT INTO hr_approvals(id,record_id,approvers,record_snapshot,stage,state,requested_by,approval_steps,created_at,updated_at)
    VALUES($1,$2,$3,'{}',0,$4,'test',$5,now()-make_interval(days=>$6),now())`,[id(n),id(recordN),JSON.stringify(approvers),state,JSON.stringify([{stage:0,label:step,approvers}]),daysAgo]);
  await approval(500,402,'HOD (concerned)',['sasti.hod'],5);
  await approval(501,405,'HOD',['majri.hod'],0);
  await approval(502,302,'Project Manager',['majri.pm','majri.hod'],9);
  await approval(503,401,'Regional HR',['rhr'],2,'APPROVED');
  await pool.query(`INSERT INTO hr_comp_offs(id,employee_number,employee_code,name,site_id,site,worked_day,off_day,part,work_done,requested_by) VALUES($1,'103','103','Anil Singh',$2,$3,$4::date,$5::date,1,'x','t')`,[id(600),majri.id,majri.name,yesterday,addDays(today,3)]);
  // Biometric: a machine at Majri with a file today and two people punching, one locked day with its marks, a request waiting.
  await pool.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name) VALUES($1,$2,1,'Main gate')`,[majri.id+':1',majri.id]);
  await pool.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name) VALUES($1,$2,1,'Gate')`,[sasti.id+':1',sasti.id]);
  await pool.query(`INSERT INTO hr_dat_imports(machine_key,site_id,site_name,file_name,imported_by) VALUES($1,$2,$3,'1_attlog.dat','majri.hr')`,[majri.id+':1',majri.id,majri.name]);
  for(const [who,at] of [['7',today+' 06:01'],['7',today+' 14:05'],['8',today+' 06:10'],['8',yesterday+' 06:10']])await pool.query('INSERT INTO hr_dat_punches(device_serial,biometric_id,punched_at) VALUES($1,$2,$3::timestamp)',[majri.id+':1',who,at]);
  await pool.query('INSERT INTO hr_dat_locks(site_id,day,locked_by) VALUES($1,$2::date,$3)',[majri.id,month+'-01','majri.hr']);
  for(const [who,status] of [['a','P'],['b','P*'],['c','A'],['d','PL']])await pool.query('INSERT INTO hr_dat_final(site_id,day,person_key,status) VALUES($1,$2::date,$3,$4)',[majri.id,month+'-01',who,status]);
  await pool.query(`INSERT INTO hr_dat_edit_requests(id,site_id,from_day,to_day,changes,expires_at,requested_by,requested_name) VALUES($1,$2,$3::date,$3::date,'[]',now()+interval '1 hour','majri.hr','Majri HR')`,[id(700),majri.id,month+'-01']);
  // Biometric status: a file that holds the 1st and reaches past it, the manual sheet of the 1st and one P* change on it.
  await pool.query(`INSERT INTO hr_dat_imports(machine_key,site_id,site_name,file_name,file_lines,added,from_day,to_day,imported_by,finished) VALUES($1,$2,$3,'1_attlog.dat',40,38,$4::date,$5::date,'majri.hr',true)`,[majri.id+':1',majri.id,majri.name,addDays(month+'-01',-3),today]);
  await pool.query(`INSERT INTO hr_dat_manual(site_id,emp_id,day,mark,uploaded_by) VALUES($1,'CMPL101',$2::date,'P','majri.hr')`,[majri.id,month+'-01']);
  await pool.query(`INSERT INTO hr_dat_corrections(site_id,biometric_id,day,remark,edited_by) VALUES($1,'7',$2::date,'Punch missed','office.hr')`,[majri.id,month+'-01']);
  await pool.query(`INSERT INTO hr_dat_deputations(id,register_id,employee_code,name,home_site_id,work_site_id,machine_id,match_key,from_date,to_date,added_by) VALUES($1,$2,'CMPL201','Vijay Patel',$3,$4,'1','k',$5::date,$6::date,'t')`,[id(701),id(201),sasti.id,majri.id,yesterday,addDays(today,5)]);
  // Money HR Pulse keeps, an asset, the Mess Master, the audit record, a trial form, a telegram flow.
  await pool.query(`INSERT INTO hr_loans(id,employee_number,employee_id,site_id,loan_type,sanction_date,issue_date,amount,start_month,instalments,emi,first_part,added_by) VALUES($1,'101','CMPL101',$2,'Loan',$3::date,$3::date,10000,$4,10,1000,1000,'t')`,[id(800),majri.id,today,month]);
  await pool.query(`INSERT INTO hr_loan_recoveries(id,loan_id,month,amount,source,added_by) VALUES($1,$2,$3,4000,'Payroll','t')`,[id(801),id(800),month]);
  await pool.query(`INSERT INTO hr_paid_trainings(id,employee_number,employee_id,site_id,training_type,from_date,to_date,days,rate,amount,added_by) VALUES($1,'103','103',$2,'Safety',$3::date,$3::date,1,500,500,'t')`,[id(802),majri.id,today]);
  await pool.query(`INSERT INTO hr_asset_categories(id,name,prefix,data) VALUES($1,'Helmet','HLM','{}')`,[id(810)]);
  await pool.query(`INSERT INTO hr_asset_register(id,tag,category_id,site_id,employee_id,status,data) VALUES($1,'HLM-1',$2,$3,$4,'Assigned','{}')`,[id(811),id(810),majri.id,id(301)]).catch(async()=>{
    // Older columns of the register differ between releases; the bare line is enough for the counts.
    await pool.query(`INSERT INTO hr_asset_register(id,tag,category_id,site_id,status,data) VALUES($1,'HLM-1',$2,$3,'Available','{}')`,[id(811),id(810),majri.id]);});
  await pool.query(`INSERT INTO hr_mess_master(id,sites,plans,updated_by) VALUES(1,$1,'[]','head.office') ON CONFLICT(id) DO UPDATE SET sites=EXCLUDED.sites`,[JSON.stringify([{site:majri.name,company:'CMPL',rules:[{category:'Camp',duty:'HPC',rate:110,per:'day'}]},{site:sasti.name,company:'CMPL',rules:[]}])]);
  await pool.query(`INSERT INTO hr_audit(actor,action,kind) VALUES('majri.hr','IMPORT_DAT_FILE','attendance'),('head.office','BANK_IMPORT','employees')`);
  // Updated in software: line 101 was saved on a screen and again by an Excel upload; 103 only by an Excel upload; 201 was saved on a
  // screen; 202 has a joining form. The end of this scenario fills 101's details and counts saves from 2020 on.
  // Dated two years back and under a login of their own, so the System tab's audit figures of today and this month are as before.
  await pool.query(`INSERT INTO hr_audit(actor,action,kind,record_id,detail,created_at) SELECT 'line.editor','UPDATE','employeeMasterRegister',x.id,x.detail,now()-interval '730 days'
    FROM (VALUES($1::uuid,'{"fields":["bankName","source:UANNO"]}'::jsonb),($1::uuid,'{"source":"Update Employee Master from Excel","fields":["contact"]}'::jsonb),
      ($2::uuid,'{"source":"Import Bank Details from Excel","fields":["accountNo"]}'::jsonb),($3::uuid,'{"source":"HR Analytics person form","fields":["designation"]}'::jsonb),($4::uuid,'{"fields":["designation"]}'::jsonb)) AS x(id,detail)`,[id(101),id(103),id(202),id(201)]);
  await pool.query(`INSERT INTO hr_working_now(actor,name) VALUES('majri.hr','Majri HR')`);
  await pool.query(`INSERT INTO hr_telegram_hierarchies(site_id,data,updated_by) VALUES($1,'{"enabled":true}','t')`,[majri.id]);
  await record(900,'trialForms','TF/2026-27/001','Trial Person',{stage:'APPROVAL',pendingRole:'rhr',site:majri.name,fields:{Result:'PASS','Post applied for':'Dumper Driver'},attachments:['x'.repeat(2000)]});

  const failures=[];
  const asked=[];
  const payrollRead=async(profile,base,path,params)=>{
    asked.push([profile.actor,base,path,params.month]);
    if(path==='/api/payroll-dashboard/status')return {sites:[{site:'Majri OC',daysLocked:30,daysWindow:30,daysWaiting:'none',roster:'locked for salary',rosterLocked:true,salary:'SC-1 HPC · With RHR',sheets:1,people:3,withScheme:3,notOnMaster:0,noBank:1,waitingWith:'RHR'}],total:null};
    if(path==='/api/salary/tracker')throw Object.assign(new Error('The Salary Tracker is not given to your login.'),{status:403});
    if(path==='/api/payroll-dashboard/exceptions')return {groups:[{key:'reopened',label:'Reopened'}],standing:[],sites:[{site:'Majri OC',counts:{reopened:2,all:2}}]};
    if(path==='/api/salary')return {runs:[{calcNo:'SC-1',site:'Majri OC',scheme:'HPC',schemeLabel:'HPC',stage:'With RHR',totals:{employees:3,gross:90000,deductions:10000,net:80000,exGratia:5000,toPay:85000,epf:6000}}]};
    if(path==='/api/payroll-dashboard/site')return {boxes:[{date:params.month+'-01',label:'Locked',batches:2,shifts:['A'],lockedAt:new Date().toISOString(),lockedBy:'Director'}],holders:[]};
    throw new Error('not asked for: '+path);
  };
  const salarySheet=async()=>({run:null});
  const board=createDashboard(pool,{payrollRead,salarySheet,log:message=>failures.push(message)});
  const tab=async(profile,name,more={})=>board.dashboard(profile,new URLSearchParams({tab:name,...more}));
  const part=(answer,title)=>answer.sections.find(section=>String(section.title||'').startsWith(title));
  const tile=(answer,label)=>answer.sections.find(section=>section.type==='tiles').items.find(item=>item.label.startsWith(label));
  const head=(answer,label)=>answer.hero.find(item=>item.label.startsWith(label));
  const list=(profile,spec,more={})=>board.dashboardList(profile,new URLSearchParams({list:JSON.stringify(spec),...more}));

  /* 26 Dec 2026: "add Leave / Inactive count on the Dashboard also". The People tab counts the kept reading's Leave and Inactive, the
     Overview has a line for each, and each opens its people. Not read: "not read", no line, and the list is refused. */
  {
    const everybody=(await list(admin,{k:'people',f:'active'})).rows,[first,second,third]=everybody.map(row=>row.open.id);
    const reading=new Map(everybody.map(row=>[row.open.id,{status:'Working',absent:0}]));
    reading.set(first,{status:'Leave',absent:42});reading.set(second,{status:'Inactive',absent:120});reading.set(third,{status:'Inactive',absent:95});
    const made=statusLoad=>createDashboard(pool,{payrollRead,salarySheet,log:()=>{},statusLoad});
    const away=made(async()=>reading),see=name=>away.dashboard(admin,new URLSearchParams({tab:name}));
    const peopleNow=await see('people');
    assert.deepEqual(['On leave (automatic)','Inactive (automatic)'].map(label=>tile(peopleNow,label).value),[1,2]);
    const lines=part(await see('overview'),'Needs your attention').items.map(item=>item.text);
    assert.ok(lines.some(text=>/^2 active employees are Inactive: absent 90 days/.test(text)),lines.join(' | '));
    assert.ok(lines.some(text=>/^1 active employee is on Leave: absent 31 days/.test(text)),lines.join(' | '));
    // HR mistakes of the Salary Headcount Reconciliation (30 Dec 2026): the first line for an all-site login, and its list.
    await pool.query("INSERT INTO hr_salary_recon(site_code,month,summary) VALUES('WCL-MAJRI',$1,$2)",[defaultReconMonth(Date.now()),
      JSON.stringify({last:2,now:2,added:1,dropped:1,auto:1,check:0,mistakes:[{code:'CMLL6',name:'Vanished',what:'Separation not done',who:{name:'Site HR One',id:'CMLL1',why:'Site HR of the site'}}]})]);
    const mistake=part(await see('overview'),'Needs your attention').items[0];
    assert.match(mistake.text,/^1 HR mistake in the salary headcount of /);
    assert.match(mistake.sub,/Site HR One 1 · 1 of 7 sites worked out/);
    const mistakeList=await away.dashboardList(admin,new URLSearchParams({list:JSON.stringify(mistake.list)}));
    assert.deepEqual(mistakeList.rows.map(row=>[row.who,row.id,row.site,row.what,row.code]),[['Site HR One','CMLL1','Majri OB','Separation not done','CMLL6']]);
    const inactive=await away.dashboardList(admin,new URLSearchParams({list:JSON.stringify(tile(peopleNow,'Inactive (automatic)').list)}));
    assert.match(inactive.title,/^Inactive: active employees absent 90 days/);
    assert.deepEqual(inactive.rows.map(row=>row.detail).sort(),['Inactive · 120 days','Inactive · 95 days']);
    assert.deepEqual(inactive.rows.map(row=>row.open.id).sort(),[second,third].sort());
    const unread=made(async()=>{throw new Error('down');}),blank=await unread.dashboard(admin,new URLSearchParams({tab:'people'}));
    assert.deepEqual([tile(blank,'On leave (automatic)').value,tile(blank,'Inactive (automatic)').list],['—',undefined]);
    await assert.rejects(unread.dashboardList(admin,new URLSearchParams({list:JSON.stringify({k:'people',f:'statusLeave'})})),/could not be read/);
  }
  await assert.rejects(tab(noMenu,'overview'),{status:403});
  await assert.rejects(tab(admin,'nothing'),{status:400});
  // Serial No. 1, Driver Master Details (driver-master.mjs), on the real tables: as many people as the band says.
  const source=await tab(admin,'driver-master'),count=key=>source.cells.reduce((sum,cell)=>sum+cell[key],0);
  assert.deepEqual([count('software'),count('excel')],[2,3]);
  assert.equal((await list(admin,{k:'driverMaster',from:'software'})).total,2);
  // Updated in software starts at nought: the saves on a screen of two years ago are before its first day.
  assert.deepEqual([source.updatedRead,count('updated')],[true,0]);
  assert.equal((await tab(admin,'left-added')).cells.reduce((sum,cell)=>sum+cell.left,0),month>='2026-12'?1:0);
  await assert.rejects(tab(noMenu,'driver-master'),{status:403});
  assert.ok(!JSON.stringify(await tab(majriHr,'driver-master')).includes('Sasti'),'a site login never sees another site');
  // Every tab reads, for a login with every site, and no part fails to read.
  const every={};
  for(const [key] of DASHBOARD_TABS){every[key]=await tab(admin,key);assert.ok(every[key].sections.length>1,key);}
  assert.deepEqual(failures,[]);
  for(const [key,answer] of Object.entries(every))for(const section of answer.sections)assert.ok(!(section.type==='missing'&&section.kept!==false&&!/Salary Tracker/.test(section.title)),`${key}: ${section.title}: ${section.text}`);
  assert.deepEqual(every.overview.tabs.map(one=>one.key),DASHBOARD_TABS.map(([key])=>key));

  // People: the joining form is merged into the line with its number; the pending one is not an employee yet.
  const overview=every.overview;
  // The band of HR Analytics (owner, 15 Dec 2026, Dashboard and HR Analytics merged): headcount with its six months,
  // joined and left with the months of Trend over, attrition, absent last month, approvals waiting. No "Away today".
  assert.deepEqual(overview.hero.map(item=>item.label.split(',')[0]),['Active employees','Joined · left','Attrition','Absent','Approvals waiting']);
  assert.equal(head(overview,'Active employees').value,5);
  assert.equal(head(overview,'Active employees').spark.length,6);
  assert.equal(head(overview,'Active employees').spark.at(-1),5);
  assert.equal(head(overview,'Joined').value,'2 · 1');
  assert.match(head(overview,'Joined').note,/^12 months: \d+ · \d+$/);
  assert.equal(head(every.system,'Active employees').value,5);
  assert.deepEqual(overview.badges,{approvals:{n:3,tone:'bad'},documents:{n:1,tone:'bad'},leave:{n:1,tone:''}});
  assert.equal(tile(overview,'On leave today').value,1);
  assert.equal(tile(overview,'On OD today').value,1);
  assert.equal(head(overview,'Approvals waiting').value,3);
  // Each figure once: comp off is on Leave & OD only; the joined-and-left chart follows Trend over; one attention card.
  assert.equal(tile(overview,'Comp off waiting'),undefined);
  assert.equal(tile(every.leave,'Comp off waiting').value,1);
  assert.ok(tile(overview,'Marked Left, no leaving date'));
  assert.deepEqual(overview.sections.map(one=>one.title).filter(Boolean),['Needs your attention','Headcount, month by month','Joined and left, month by month','Who we have','Approvals waiting, by type','People who punched, last 14 days','Site-wise position']);
  // Owner, 15 Dec 2026 ("too much gaps"): every row of the Overview full, the attention list across the page.
  assert.deepEqual(overview.sections.slice(1).map(one=>one.width||'full'),['full','half','half','half','half','half','full']);
  assert.ok(part(overview,'Needs your attention').items.every(item=>['To act on','What stands out'].includes(item.group)));
  for(const [key,answer] of Object.entries(every)){const titles=answer.sections.map(one=>one.title).filter(Boolean);assert.equal(new Set(titles).size,titles.length,`${key}: a part twice`);}
  // No row left half empty (owner, 15 Dec 2026, "utlilize the gaps"): six columns, as src/Dashboard.tsx and dashboard.css lay them out.
  const SPAN={full:6,wide:4,narrow:2,half:3,third:2},spanOf=one=>['tiles','heading'].includes(one.type)?6:SPAN[one.width||(['list','meter','steps','alerts','bars','columns','donut'].includes(one.type)?'half':'full')];
  for(const [key,answer] of Object.entries(every)){let row=0,next=0;for(const one of answer.sections){const span=spanOf(one);if(row+span>6)assert.fail(`${key}: ${one.title} starts a row with ${6-row} columns empty before it`);if(one.tall)next+=span;row+=span;if(row===6){row=next;next=0;}}assert.deepEqual([row,next],[0,0],`${key}: the last row is not full`);}
  assert.ok(part(every.people,'Who works where'));
  assert.equal(part(every.people,'Details missing'),undefined);
  assert.ok(part(every.documents,'Details missing, site-wise'));
  assert.deepEqual(every.attendance.sections.filter(one=>one.type==='heading').map(one=>one.title.split(' ·')[0]),['Today','Month by month']);
  // Biometric status (owner, 21 Dec 2026): first on the Attendance tab; a site opens its days, a day its files and changes.
  const status=part(every.attendance,'Biometric status');
  assert.equal(every.attendance.sections[0],status);
  assert.equal(status.type,'biostatus');
  assert.deepEqual(status.items.map(item=>item.label),['.DAT files imported','Site-days imported','Manual attendance uploaded','Rectified (P*)','Site-days locked']);
  if(today>month+'-01'){
    const line=status.rows.find(row=>row.site===majri.name);
    assert.deepEqual([line.machines,line.files,line.rectified,line.locked.split(' ')[0],line.manual.split(' ')[0]],[1,1,1,'1','1']);
    const days=await list(admin,line.list),first=days.rows[0];
    assert.deepEqual([first.file,first.fileMark,first.manual,first.rectified,first.locked,first.status],['1 of 1 machine','y','Uploaded','1 changed to P*','Locked','Locked']);
    const one=await list(admin,first.open);
    assert.equal(one.detail.sections[0].rows[0].file,'1_attlog.dat');
    assert.equal(one.detail.sections[2].rows[0].remark,'Punch missed');
    assert.equal(one.detail.links[0].open.k,'dayMarks');
    assert.equal(status.rows.find(row=>row.site===sasti.name).files,0);
    assert.match(JSON.stringify(part(overview,'Needs your attention').items),/biometric days of .* not locked yet/);
    await assert.rejects(list(majriHr,{k:'bioDays',site:sasti.id}),{status:403});
    await assert.rejects(list(majriHr,{k:'bioDay',site:sasti.id,day:month+'-01'}),{status:403});
  }
  assert.ok(part(every.leave,'Leave and out duty, site-wise').columns.some(column=>column.key==='p_leave'));
  // Kind of work: the other kind's people, requests and locked days are left out of every figure.
  const driving=await tab(admin,'overview',{kind:'driving'}),others=await tab(admin,'overview',{kind:'others'});
  assert.deepEqual([driving.kind,head(driving,'Active employees').value,head(others,'Active employees').value],['driving',2,3]);
  assert.deepEqual([head(driving,'Approvals waiting').value,head(others,'Approvals waiting').value],[2,2]);
  assert.deepEqual((await list(admin,{k:'people',f:'active'},{kind:'driving'})).rows.map(row=>row.name).sort(),['Ramesh Kumar','Vijay Patel']);
  const drivingDays=part(await tab(admin,'attendance',{kind:'driving'}),'Biometric attendance, site-wise').rows.find(row=>row.site===majri.name);
  assert.deepEqual([drivingDays.present,drivingDays.absent],[0,0]);
  assert.equal(tile(overview,'Biometric file today').value,'1 / 2');
  const sites=part(overview,'Site-wise position');
  const majriRow=sites.rows.find(row=>row.site===majri.name),sastiRow=sites.rows.find(row=>row.site===sasti.name);
  assert.deepEqual([majriRow.employees,majriRow.drivers,majriRow.left,majriRow.leave,majriRow.od,majriRow.waiting,majriRow.locked],[3,1,1,1,1,2,1]);
  assert.deepEqual([sastiRow.employees,sastiRow.drivers,sastiRow.joined,sastiRow.waiting,sastiRow.file],[2,1,2,1,'never']);
  assert.match(JSON.stringify(part(overview,'Needs your attention').items),/1 active driver has an expired driving licence/);
  const merged=(await board.dashboardList(admin,new URLSearchParams({list:JSON.stringify({k:'people',f:'active',site:sasti.id})}))).rows;
  assert.deepEqual(merged.map(row=>[row.code,row.name,row.designation]),[['CMPL202','Mohan Lal','Supervisor'],['CMPL201','Vijay Patel','Tipper Driver']]);

  // Drill-down: a figure of the site table opens its own list; a list says how many each site and kind of work has;
  // a line opens the person, and a request opens with the steps of its approval.
  assert.deepEqual(majriRow.lists.drivers,{k:'people',f:'active',site:majri.id,group:'Drivers'});
  assert.deepEqual(part(overview,'Who we have').items.map(item=>[item.label,item.value]),[['Drivers',2],['Operators',0],['Helpers',1],['Other staff',2]]);
  const everybody=await list(admin,{k:'people',f:'active'});
  assert.equal(everybody.total,5);
  assert.deepEqual(everybody.breakups.map(one=>[one.title,one.items.map(item=>[item.label,item.value])]),[['By site',[[majri.name,3],[sasti.name,2]]],['By kind of work',[['Drivers',2],['Other staff',2],['Helpers',1]]]]);
  assert.deepEqual(everybody.breakups[0].items[0].list,{k:'people',f:'active',site:majri.id});
  assert.ok(everybody.rows.every(row=>row.open.k==='person'&&row.siteId===undefined));
  const ramesh=await list(admin,everybody.rows.find(row=>row.name==='Ramesh Kumar').open);
  assert.equal(ramesh.detail.name,'Ramesh Kumar');
  assert.deepEqual(ramesh.detail.chips.map(chip=>chip.text),['Active','Driving licence expired']);
  const section=title=>ramesh.detail.sections.find(one=>one.title.startsWith(title));
  assert.deepEqual(section('Identity').items.filter(item=>item.value==='On record').map(item=>item.label),['Bank account','UAN','Aadhaar number','Mobile number']);
  assert.ok(!JSON.stringify(ramesh).includes('100200300'),'the numbers themselves are not sent');
  assert.deepEqual(section('Documents').items[0].note,'Expired 5 days ago');
  // Read from the workbook columns, as the Employee Master's Bank Details and Job & Posting show them.
  assert.deepEqual(section('Job').items.filter(item=>['Date of joining','Salary scheme'].includes(item.label)).map(item=>item.value),['01-02-2020','HPC']);
  assert.deepEqual((await list(admin,{k:'people',f:'noBank'})).rows.map(row=>row.name).sort(),['Anil Singh','Dinesh Sahu']);
  assert.deepEqual(section('Requests').rows.map(row=>[row.kind,row.code,row.status]),[['Leave','LR-1','Approved']]);
  const leave=await list(admin,section('Requests').rows[0].open);
  assert.equal(leave.detail.name,'Leave · LR-1');
  assert.deepEqual(leave.detail.timeline.map(step=>[step.label,step.state]),[['Sent for approval','done'],['Regional HR','todo']]);
  assert.deepEqual(leave.detail.links[0].open,{k:'person',id:id(101)});
  const held=await list(admin,{k:'waiting',site:sasti.id});
  assert.deepEqual(held.rows.map(row=>[row.code,row.site]),[['LR-2',sasti.name]]);
  const heldOne=await list(admin,held.rows[0].open);
  assert.deepEqual(heldOne.detail.timeline.at(-1).state,'wait');
  assert.match(heldOne.detail.timeline.at(-1).note,/Waiting with sasti\.hod · sent 5 days ago/);
  assert.deepEqual((await list(admin,{k:'awayToday'})).rows.map(row=>row.detail),['Leave · PL-T','Out duty · VTC training']);
  assert.deepEqual((await list(admin,{k:'machines'})).rows.map(row=>[row.site,row.state]),[[majri.name,'File today'],[sasti.name,'No file yet']]);
  assert.equal((await list(admin,{k:'rectification'})).total,1);
  assert.equal((await list(admin,{k:'waiting',age:'d8'})).total,1);
  await assert.rejects(list(majriHr,{k:'person',id:id(201)}),{status:403});
  await assert.rejects(list(majriHr,{k:'request',id:id(402)}),{status:403});
  await assert.rejects(list(admin,{k:'request',id:'x'}),{status:400});

  // Documents and details come from the workbook columns of an imported line and from the joining form.
  const documents=every.documents;
  assert.equal(tile(documents,'Licences expired').value,1);
  assert.equal(tile(documents,'Licences due in 30 days').value,1);
  assert.equal(tile(documents,'UAN missing').value,3);
  const dueList=await board.dashboardList(admin,new URLSearchParams({list:JSON.stringify({k:'docs',state:'soon'})}));
  assert.deepEqual(dueList.rows.map(row=>[row.name,row.document]),[['Ramesh Kumar','Driving licence'],['Mohan Lal','Driving licence'],['Ramesh Kumar','VT certificate']]);
  // A date the workbook wrote day first is read as that day, and shown day first.
  const lapsed=(await board.dashboardList(admin,new URLSearchParams({list:JSON.stringify({k:'docs',state:'expired'})}))).rows;
  assert.deepEqual(lapsed.map(row=>[row.name,row.document,row.day,row.state]),[['Ramesh Kumar','Driving licence',addDays(today,-5).split('-').reverse().join('-'),'Expired 5 days ago']]);

  // Attendance: the locked day's marks, the file of today, the request waiting.
  const attendance=every.attendance,bio=part(attendance,'Biometric attendance, site-wise').rows.find(row=>row.site===majri.name);
  assert.deepEqual([bio.today,bio.yesterday,bio.locked,bio.present,bio.absent,bio.leave,bio.waiting],[2,1,1,2,1,1,1]);
  assert.equal(tile(attendance,'Rectification waiting').value,1);

  // Leave and approvals.
  assert.equal(tile(every.leave,'Leave waiting').value,1);
  assert.equal(tile(every.approvals,'Older than 3 days').value,2);
  const holders=part(every.approvals,'Waiting with whom').rows;
  assert.deepEqual(holders.map(row=>[row.who,row.total]).sort(),[['majri.hod',2],['majri.pm',1],['sasti.hod',1]]);
  const old=await board.dashboardList(admin,new URLSearchParams({list:JSON.stringify({k:'waiting',age:'old'})}));
  assert.deepEqual(old.rows.map(row=>[row.kind,row.code]),[['New employee','CMPL901'],['Leave','LR-2']]);

  // Payroll: read from Pulse-II as the person; one part refused there does not stop the others.
  const payroll=every.payroll;
  assert.equal(tile(payroll,'To pay').value,'₹ 85,000');
  assert.equal(part(payroll,'Sr 1').rows[0].locked,'30 / 30');
  assert.match(part(payroll,'Sr 2').text,/not given to your login/);
  assert.equal(tile(payroll,'Loans still to recover').value,'₹ 6,000');
  assert.equal(part(payroll,'Kept in HR Pulse'),undefined);
  assert.ok(asked.every(([actor])=>actor==='head.office'));
  const days=await board.dashboardList(admin,new URLSearchParams({list:JSON.stringify({k:'pay',list:'days',site:'Majri OC'}),month:'2026-11'}));
  assert.deepEqual([days.rows.length,days.rows[0].state,days.rows[0].day],[1,'Locked','01-11-2026']);

  // Mess and assets, hiring, system.
  assert.equal(tile(every['mess-assets'],'Sites with no mess rate').value,1);
  assert.equal(tile(every['mess-assets'],'Assets on the register').value,1);
  assert.equal(tile(every.hiring,'Trials in progress').value,1);
  assert.equal(tile(every.system,'Changes today').value,2);

  // A site login: its own site only, no Payroll figures, no System tab.
  const own=await tab(majriHr,'overview');
  assert.deepEqual(own.tabs.map(one=>one.key),DASHBOARD_TABS.map(([key])=>key).filter(key=>key!=='payroll'&&key!=='system'));
  assert.deepEqual(own.sites.map(one=>one.name),[majri.name]);
  assert.equal(head(own,'Active employees').value,3);
  assert.equal(head(own,'Approvals waiting').value,2);
  assert.deepEqual(part(own,'Site-wise position').rows.map(row=>row.site),[majri.name]);
  assert.match((await tab(majriHr,'payroll')).sections[0].text,/Payroll Management is not assigned/);
  assert.match((await tab(majriHr,'system')).sections[0].text,/every site at Admin level/);
  await assert.rejects(tab(majriHr,'overview',{site:sasti.id}),{status:403});
  await assert.rejects(board.dashboardList(majriHr,new URLSearchParams({list:JSON.stringify({k:'people',f:'active',site:sasti.id})})),{status:403});
  await assert.rejects(board.dashboardList(majriHr,new URLSearchParams({list:JSON.stringify({k:'pay',list:'days',site:'Majri OC'})})),{status:403});
  await assert.rejects(board.dashboardList(admin,new URLSearchParams({list:'{"k":["x"]}'})),{status:400});
  // Drill-down end to end (owner, 14 Dec 2026: "give end to end drill down for all the tabs"): every figure of every
  // tab names a list, every list reads, and a line of a list opens the next level, three levels down.
  const specsOf=section=>[...(section.items||[]).map(item=>item.list),...Object.values(section.totalLists||{}),...(section.rows||[]).flatMap(row=>[row.list,row.open,...Object.values(row.lists||{}),
    ...(section.cell?(section.days||[]).filter((_,index)=>row.cells?.[index]!=null).map(day=>({...section.cell,site:row.site,day})):[])])].filter(Boolean);
  const seen=new Set();
  const follow=async(spec,more,depth,where)=>{
    const key=JSON.stringify(spec)+(more.month||'');
    if(seen.has(key))return;seen.add(key);
    let answer;
    try{answer=await list(admin,spec,more);}catch(error){assert.fail(`${where}: ${key}: ${error.message}`);}
    assert.ok(answer.detail||Array.isArray(answer.rows),where);
    if(depth>=3)return;
    const next=[...(answer.breakups||[]).flatMap(group=>group.items.map(item=>item.list)),...(answer.rows||[]).slice(0,3).map(row=>row.open),...(answer.detail?.links||[]).map(link=>link.open),
      ...(answer.detail?.sections||[]).flatMap(section=>(section.rows||[]).map(row=>row.open))].filter(Boolean);
    for(const one of next)await follow(one,more,depth+1,`${where} › ${answer.title}`);
  };
  const LEAF_TABLES=/^(Holidays coming|Working at another site now)/;
  for(const [key,answer] of Object.entries(every)){
    const more=key==='payroll'?{month:answer.month}:{};
    for(const section of answer.sections){
      const where=`${key} · ${section.title||'cards'}`;
      for(const spec of specsOf(section))await follow(spec,more,0,where);
      if(['tiles','list','meter','steps','bars','donut','alerts'].includes(section.type))for(const item of section.items||[])assert.ok(item.list||/^(0|—|₹ 0$)/.test(String(item.value??'0')),`${where} · ${item.label||item.text}: no list behind ${item.value}`);
      if(section.type==='table'&&!LEAF_TABLES.test(section.title))for(const row of section.rows)assert.ok(row.list||row.open||row.lists,`${where}: a line opens nothing`);
    }
  }
  assert.ok(seen.size>120,`only ${seen.size} lists were opened`);
  // Lists a nought on the sample data would otherwise leave unread.
  const awayDay=part(every.leave,'Who is away').items[0].list.day;
  for(const spec of [{k:'marks',mark:'absent'},{k:'marks',mark:'present',site:majri.id},{k:'markDays',site:majri.id,key:'nobody'},{k:'dayMarks',site:majri.id,day:awayDay},{k:'punched',day:awayDay},{k:'punched',day:awayDay,site:majri.id},{k:'locks'},{k:'locks',site:majri.id},
    {k:'rectification',f:'month'},{k:'rectification',status:'CLOSED'},{k:'rectification',action:'UNLOCK'},{k:'corrections'},{k:'exceptions'},{k:'deputations'},{k:'tripDays'},{k:'tripDays',name:majri.name},
    {k:'requests',kind:'leave',in:'month',status:'APPROVED'},{k:'requests',kind:'od',in:'month',duty:'vtc'},{k:'requests',kind:'gate',in:'today'},{k:'awayNext'},{k:'away',day:awayDay},{k:'compOff'},{k:'compOff',status:'APPROVED',in:'month'},
    {k:'allocations',f:'active'},{k:'allocations',f:'imported'},{k:'allocations',f:'draft'},{k:'paySites'},{k:'paySites',f:'noBank'},{k:'paySheets'},{k:'paySheets',head:'epf'},{k:'paySheets',name:'Majri OC'},{k:'loans'},{k:'training'},{k:'training',type:'x'},{k:'increments'},
    {k:'decided'},{k:'decided',state:'APPROVED',kind:'Leave'},{k:'decided',day:awayDay},{k:'approvers'},{k:'approvers',f:'noTelegram'},{k:'sites'},{k:'sites',f:'noFlow'},{k:'trials'},{k:'trials',f:'open',role:'Regional HR'},{k:'trials',f:'month',result:'none'},
    {k:'entries',kind:'applicants'},{k:'mess'},{k:'mess',f:'noRate'},{k:'assets'},{k:'assets',f:'left'},{k:'assets',status:'repairLost'},{k:'logins'},{k:'logins',f:'live'},{k:'logins',f:'old'},{k:'audit'},{k:'audit',f:'month',action:'BANK_IMPORT'},{k:'audit',actor:'majri.hr'},
    {k:'outbox'},{k:'outbox',state:'failed'},{k:'telegramAccounts'},{k:'people',f:'all'},{k:'people',f:'service'},{k:'people',f:'active',group:'others'},{k:'waiting',kind:'other'},{k:'waiting',approver:'(none)'}])
    await follow(spec,{},2,'named');
  assert.deepEqual(failures,[]);
  // What a few of them hold.
  assert.equal((await list(admin,{k:'people',f:'all'})).total,every.people.sections[0].items[0].value);
  assert.deepEqual((await list(admin,{k:'paySites'},{month:every.payroll.month})).rows.map(row=>[row.site,row.open]),[['Majri OC',{k:'pay',list:'days',site:'Majri OC'}]]);
  assert.deepEqual((await list(admin,{k:'paySheets',head:'epf'},{month:every.payroll.month})).rows.map(row=>[row.sheet,row.amount]),[['SC-1','₹ 6,000']]);
  assert.equal((await list(admin,{k:'audit'})).total,2);
  assert.deepEqual((await list(admin,{k:'audit',actor:'majri.hr'})).rows.map(row=>row.what),['import dat file']);
  const trialList=await list(admin,{k:'trials',f:'open'});
  assert.deepEqual(trialList.rows.map(row=>[row.code,row.stage,row.with,row.result]),[['TF/2026-27/001','Under approval','Regional HR','PASS']]);
  const trialForm=await list(admin,trialList.rows[0].open);
  assert.equal(trialForm.detail.name,'Trial Person');
  assert.deepEqual(trialForm.detail.timeline.map(step=>step.state),['done','done','wait','todo']);
  assert.deepEqual(trialForm.detail.sections[1].items,[{label:'Post applied for',value:'Dumper Driver'}]);
  assert.deepEqual(part(every.payroll,'Sr 1').rows[0].lists.noBank,{k:'pay',list:'no-bank',site:'Majri OC'});
  assert.deepEqual(tile(every.payroll,'No bank account').list,{k:'paySites',f:'noBank'});
  // The lists keep to the login: a site login gets no salary list, no System list, no other site's attendance.
  await assert.rejects(list(majriHr,{k:'paySites'}),{status:403});
  await assert.rejects(list(majriHr,{k:'loans'}),{status:403});
  await assert.rejects(list(majriHr,{k:'logins'}),{status:403});
  await assert.rejects(list(majriHr,{k:'audit'}),{status:403});
  await assert.rejects(list(majriHr,{k:'marks',mark:'present',site:sasti.id}),{status:403});
  await assert.rejects(list(majriHr,{k:'allocations',f:'active'}),{status:403});
  assert.deepEqual((await list(majriHr,{k:'sites'})).rows.map(row=>row.site),[majri.name]);
  // HR Analytics (hr-analytics.mjs): every tab reads on the real tables, for every site and for one site's login, for
  // every period and kind of work, and every list behind its figures reads (its SQL is checked here, nowhere else).
  const analysed=(profile,more)=>board.hrAnalytics(profile,new URLSearchParams(more));
  const analyticsSpecs=section=>[...(section.items||[]).map(item=>item.list),...Object.values(section.totalLists||{}),...(section.series||[]).flatMap(line=>line?.lists||[]),
    ...(section.rows||[]).flatMap(row=>[row.list,row.open,...(Array.isArray(row.lists)?row.lists:Object.values(row.lists||{}))])].filter(Boolean);
  for(const profile of [admin,majriHr])for(const months of ['12','3'])for(const kind of ['all','driving','others'])for(const [key] of ANALYTICS_TABS){
    const answer=await analysed(profile,{tab:key,months,kind});
    assert.ok(answer.sections.length>0&&answer.hero.length===4,`HR Analytics ${key}`);
    for(const section of answer.sections)assert.ok(!(section.type==='missing'&&section.kept!==false&&!/Payroll Management|salary sheet/i.test(section.text)),`HR Analytics ${key}: ${section.title}: ${section.text}`);
    if(profile!==admin||months!=='12')continue;
    for(const section of [{items:answer.hero},...answer.sections])for(const spec of analyticsSpecs(section))await follow(spec,{},1,`analytics ${key}`);
  }
  for(const spec of [{k:'aMarks',mark:'absent',from:'2026-01',to:'2026-11',kind:'all',site:majri.id},{k:'aMarks',mark:'due',from:'2026-01',to:'2026-11',kind:'driving',site:majri.id,dow:'1'},
    {k:'aLeave',what:'od',from:'2026-01',to:'2026-11',kind:'all'},{k:'aIncrements',from:'2026-01',to:'2026-11'},{k:'aSheets',month:'2026-11'}])await follow(spec,{},2,'analytics named');
  await assert.rejects(analysed(majriHr,{tab:'overview',site:sasti.id}),{status:403});
  assert.ok(!JSON.stringify(await analysed(majriHr,{tab:'overview'})).includes(sasti.name),'a site login never sees another site');
  /* Updated in software, on the real tables (last, so that nothing above reads the changed line): line 101 gets every
     detail of the person form and his DL number (his expired DL date is on record already), and a board that counts saves from 2020 on reads the people afresh. */
  await pool.query(`UPDATE hr_employee_master_register SET data=jsonb_set(data,'{sources,0,fields}',(data->'sources'->0->'fields')||$2::jsonb) WHERE id=$1`,
    [id(101),JSON.stringify([['PAN NO','ABCPS1234K'],['BANK NAME','SBI'],['IFSC CODE','SBIN0001234'],['BRANCH','Majri'],['VTC NO','V-1'],['REFERENCE TYPE','Employee'],['REFERENCE NAME','Boss'],['DL NUMBER','MH34 20110045678']])]);
  // Owner, 22–23 Dec 2026: only a save of the form with the RHR's OTP moves a person to Excel to MIS HR updated; 101 gets one,
  // 201's Employee Master › Edit and the form kept without the OTP move nobody.
  await pool.query(`INSERT INTO hr_audit(actor,action,kind,record_id,detail,created_at) VALUES('line.editor','UPDATE','employeeMasterRegister',$1,'{"source":"HR Analytics person form (RHR OTP)","fields":["source:PANNO"]}'::jsonb,now()-interval '730 days')`,[id(101)]);
  const late=createDashboard(pool,{payrollRead,salarySheet,log:message=>failures.push(message),updatedFrom:'2020-01-01T00:00:00Z'});
  const lateList=async spec=>(await late.dashboardList(admin,new URLSearchParams({list:JSON.stringify(spec)}))).rows;
  const after=await late.dashboard(admin,new URLSearchParams({tab:'driver-master'})),lateCount=key=>after.cells.reduce((sum,cell)=>sum+cell[key],0);
  assert.deepEqual([after.updatedRead,lateCount('software'),lateCount('updated'),lateCount('excel')],[true,2,1,2]);
  const changed=await lateList({k:'driverMaster',from:'updated'});
  assert.deepEqual(changed.map(row=>row.code),['CMPL101']);
  // 29 Dec 2026: the approved in two columns, from the real scans table: with no scan on record the one approved person is partly filled.
  assert.deepEqual([after.completeRead,lateCount('complete'),lateCount('partly')],[true,0,1]);
  assert.deepEqual((await lateList({k:'driverMaster',from:'updated',fill:'partly'})).map(row=>row.code),['CMPL101']);
  assert.match((await lateList({k:'driverMaster',from:'updated',fill:'partly'}))[0].missing,/Aadhaar card scan/);
  assert.deepEqual(await lateList({k:'driverMaster',from:'updated',fill:'complete'}),[]);
  assert.match(changed[0].at,/· line\.editor$/);
  // Imported from Excel says what each person still needs; a save on a screen with details missing moves nobody.
  const still=await lateList({k:'driverMaster',from:'excel'});
  assert.deepEqual(still.map(row=>row.code).sort(),['103','CMPL201']);
  assert.match(still.find(row=>row.code==='CMPL201').missing,/^(?:Aadhaar card scan, )?(?:Driving licence scan, )?(?:Bank passbook scan, )?(?:Candidate photo, )?Father's name, Date of birth, Mobile number, Emergency contact number, Married \/ Unmarried, Village \/ Address, District, State, PIN code, Aadhaar number, UAN, Bank name, IFSC code, Branch, Nominee name, Nominee relation, Identification mark, Reference type, Reference name, Accommodation type, Local \/ Non-local, Working hours, Category, Caste category, DL number, DL valid upto$/,
    'the scans the form still lacks first (29 Dec 2026), then the mandatory boxes of the column status file (26 Dec 2026): no PAN, VTC or reference type');
  // Update licence is on the lines of drivers and operators in the lists of Serial No. 1.
  assert.equal(still.find(row=>row.code==='CMPL201').licence,1);assert.equal(changed[0].licence,1);
  // Update progress, on the real Audit Trail: who saved which line, with the names of the boxes only.
  const sitesNow=(await late.dashboard(admin,new URLSearchParams({tab:'update-progress'}))),doneAt=sitesNow.sites.find(line=>line.done===1);
  assert.deepEqual([sitesNow.read,sitesNow.sites.reduce((sum,line)=>sum+line.todo,0),sitesNow.sites.reduce((sum,line)=>sum+line.done,0),sitesNow.sites.reduce((sum,line)=>sum+line.partly,0)],[true,3,1,1]);
  const logins=await late.dashboard(admin,new URLSearchParams({tab:'update-progress',place:doneAt.site,by:'line.editor'}));
  assert.deepEqual(logins.users.map(user=>[user.by,user.completed,user.saves]),[['line.editor',1,2]],'his Edit and his form save with the RHR\'s OTP');
  assert.deepEqual(logins.people.map(row=>[row.code,row.changed.join(', '),row.status]),[['CMPL101','Bank name, UAN, PAN','Approved, partly filled']],'approved by the OTP with no scan on record: not 100% complete (29 Dec 2026)');
  assert.deepEqual(failures,[]);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('the Dashboard reads every tab from HR Pulse\'s own tables, each login its own sites',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS dashboard_test CASCADE; CREATE SCHEMA dashboard_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=dashboard_test'});
  try{await dashboardScenario(pool);}finally{await pool.end();}
});
