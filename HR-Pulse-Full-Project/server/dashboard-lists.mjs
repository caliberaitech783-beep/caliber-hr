/* Dashboard: the lists behind the figures that had none (owner, 14 Dec 2026). Of the second look he wrote "still
   you have not given drill down for every buttons or tabs or any no given give end to end drill down for all the
   tabs". So every card, line, bar and table figure of every tab names a list here, and a line of a list opens the
   next level where HR Pulse holds one: a site's people, a person's days, a request, a trial form.
   The helpers come from dashboard.mjs (createDashboard), which asks moreLists first for every list. A list holds a
   login's own sites only; salary lists need Payroll Management; the System lists need every site at Admin level.
   Each line may carry `siteId` (hidden; dashboard.mjs uses it to narrow a list to a site and to say how many each
   site has) and `open` (what a click on the line opens). */
import {isAllSiteAdmin} from './scope.mjs';
import {managementModules} from './management-modules.mjs';
import {istDay,addDays,monthOf,monthsBack,isoDate,KIND_SQL} from './dashboard-data.mjs';

const ISO_DAY=/^\d{4}-\d{2}-\d{2}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MARKS={present:['Present',['P','P*']],half:['Half day',['HD']],absent:['Absent',['A','MP','DO','HM']],leave:['Leave',['PL','L','CO','C','HC']],od:['OD / VTC',['OD','VTC']],off:['WO / PH',['WO','PH']]};
const EDIT_ACTIONS={CHANGES:'Change marks',UNLOCK:'Unlock days',LINK:'Link a biometric ID',DEPUTE:'Working at another site',DEPUTE_END:'End working at another site'};
export const TRIAL_STAGES=[['PART1','Form filled'],['RESULT','Result to enter'],['APPROVAL','Under approval'],['CLEARED','Cleared'],['REJECTED','Rejected']];
export const TRIAL_ROLES={pm:'Project Manager',ohr:'Office HR',rhr:'Regional HR',director:'Director'};
export const TRIALS_SQL=`SELECT r.id::text AS id,r.code,r.name,r.status,r.created_at,r.updated_at,x.stage,x."pendingRole" AS role,x.site,x.fields->>'Result' AS result,x.fields->>'Post applied for' AS post
      FROM hr_records r,LATERAL jsonb_to_record(r.data) AS x(stage text,"pendingRole" text,site text,fields jsonb) WHERE r.kind='trialForms' AND r.code<>'SETTINGS'
      AND (r.created_at>=$1::date - interval '120 days' OR COALESCE(x.stage,'') NOT IN ('CLEARED','REJECTED'))`;
/* Details of a trial form that are a person's identity or bank numbers: never sent to the dashboard. */
const PRIVATE_FIELD=/aadha|pan\b|account|ifsc|licen[cs]e\s*no|dl\s*no|mobile|phone|contact|uan|esic|passport|voter/i;
const hours=minutes=>minutes?`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`:'';
const codeKey=value=>String(value||'').toUpperCase().replace(/\s/g,'');

export function createMoreLists({fail,answer,showDay,showTime,rupees,number,sum,tally,top,lower,kindName,monthWords,ageWords,statusOf,waitingOf,payrollRead,now,HEADS}){
  const unknown=()=>fail('This list is not known.');
  const must=rows=>{if(!rows)fail('This list could not be read just now. Try again in a minute.',503);return rows;};
  const needPayroll=profile=>{if(!(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))fail('Payroll Management is not assigned to your account.',403);};
  const needAdmin=profile=>{if(!isAllSiteAdmin(profile))fail('This list is for a login that has every site at Admin level.',403);};
  /** What a click on an employee code opens: the person, when the code is on the Employee Master at one of the login's sites. */
  const openOf=(ctx,code)=>{
    if(!ctx.byCode){ctx.byCode=new Map();for(const person of ctx.base.people)if(person.code)ctx.byCode.set(codeKey(person.code),person);}
    const person=ctx.byCode.get(codeKey(code));
    return person&&ctx.inScope(person.siteId)?{k:'person',id:person.id}:undefined;
  };
  /** A figure that is known only as a count for each site: the sites, each opening its own list. */
  const sitesList=(ctx,title,counts,spec,label)=>answer(title,[['site','Site'],['n',label,1]],ctx.sites.filter(site=>counts.get(site.id)).map(site=>({site:site.name,n:counts.get(site.id),open:{...spec,site:site.id}})),'A click on a site opens its list.');
  const siteKeysOf=ctx=>new Set(ctx.sites.flatMap(site=>[lower(site.code),lower(site.name)]));

  async function moreLists(profile,params,ctx,spec){
    const {today,month,until}=ctx,from=month+'-01',k=spec.k,words=monthWords(month);
    if(spec.site&&k!=='pay'&&!UUID.test(spec.site))return null;
    const site=spec.site||null,scoped=rows=>must(rows).filter(row=>ctx.inScope(row.site_id||''));

    // ---- Attendance ------------------------------------------------------------------------------------------------
    if(k==='marks'){
      const mark=MARKS[spec.mark];if(!mark)unknown();
      if(!site){
        const data=await ctx.attendance(),counts=new Map();
        for(const row of must(data.finals))if(ctx.inScope(row.site_id)&&mark[1].includes(row.status))counts.set(row.site_id,(counts.get(row.site_id)||0)+row.n);
        return sitesList(ctx,`${mark[0]} marks, locked days · ${words}`,counts,spec,'Marks');
      }
      const rows=must(await ctx.read('marks of a site',`SELECT person_key,max(employee_code) AS code,max(name) AS name,max(designation) AS designation,count(*)::int AS n FROM hr_dat_final
        WHERE site_id=$1::uuid AND day>=$2::date AND day<$3::date AND status=ANY($4::text[]) AND ($5='all' OR ${KIND_SQL}=$5) GROUP BY 1 ORDER BY 5 DESC,3 LIMIT 5000`,[site,from,until,mark[1],ctx.kind||'all']));
      return answer(`${mark[0]}, locked days of ${words}`,[['code','Employee code'],['name','Name'],['designation','Designation'],['n','Days',1]],
        rows.map(row=>({code:row.code||row.person_key,name:row.name,designation:row.designation,n:row.n,open:row.person_key.length<=120?{k:'markDays',site,key:row.person_key}:undefined})),'A click on a code lists that person\'s days.');
    }
    if(k==='markDays'){
      if(!site||!spec.key)unknown();
      const rows=must(await ctx.read('days of one person',`SELECT to_char(day,'YYYY-MM-DD') AS day,employee_code,name,status,bio_status,manual_mark,minutes,remark FROM hr_dat_final
        WHERE site_id=$1::uuid AND person_key=$2 AND day>=$3::date AND day<$4::date ORDER BY 1`,[site,spec.key,from,until]));
      const person=openOf(ctx,rows[0]?.employee_code);
      return answer(`${rows[0]?.name||rows[0]?.employee_code||spec.key} · locked days of ${words}`,[['day','Date'],['status','Final mark'],['bio','From the machine'],['manual','Marked by hand'],['hours','Hours'],['remark','Remark']],
        rows.map(row=>({day:showDay(row.day),status:row.status,bio:row.bio_status,manual:row.manual_mark,hours:hours(row.minutes),remark:row.remark,open:person})),person?'A click on a date opens the employee.':'This code is not on the Employee Master at your sites.');
    }
    if(k==='dayMarks'){
      if(!site||!ISO_DAY.test(spec.day||''))unknown();
      const rows=must(await ctx.read('marks of a day',`SELECT person_key,employee_code,name,designation,status,minutes,remark FROM hr_dat_final WHERE site_id=$1::uuid AND day=$2::date AND ($3='all' OR ${KIND_SQL}=$3) ORDER BY name LIMIT 5000`,[site,spec.day,ctx.kind||'all']));
      return answer(`Marks of ${showDay(spec.day)}`,[['code','Employee code'],['name','Name'],['designation','Designation'],['status','Mark'],['hours','Hours'],['remark','Remark']],
        rows.map(row=>({code:row.employee_code||row.person_key,name:row.name,designation:row.designation,status:row.status,hours:hours(row.minutes),remark:row.remark,open:row.person_key.length<=120?{k:'markDays',site,key:row.person_key}:undefined})),
        rows.length?'A click on a code lists that person\'s days of the month.':'This day is not locked for this site, so it has no final marks yet.');
    }
    if(k==='punched'){
      const day=ISO_DAY.test(spec.day||'')?spec.day:today;
      if(!site){
        const data=await ctx.attendance(),counts=new Map();
        for(const row of must(data.punched))if(row.day===day&&ctx.inScope(row.site_id))counts.set(row.site_id,(counts.get(row.site_id)||0)+row.n);
        return sitesList(ctx,`People who punched on ${showDay(day)}`,counts,{k,day},'People');
      }
      const rows=must(await ctx.read('punches of a day',`SELECT p.biometric_id,to_char(min(p.punched_at),'HH24:MI') AS first,to_char(max(p.punched_at),'HH24:MI') AS last,count(*)::int AS n
        FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial WHERE m.site_id::text=$1 AND p.punched_at>=$2::date AND p.punched_at<$2::date+1 GROUP BY 1 ORDER BY 1 LIMIT 5000`,[site,day]));
      return answer(`People who punched on ${showDay(day)}`,[['id','Biometric ID'],['first','First punch'],['last','Last punch'],['n','Punches',1]],rows.map(row=>({id:row.biometric_id,first:row.first,last:row.last,n:row.n})),
        'A machine file holds the biometric ID only. The names and the final marks are on the day once it is locked.');
    }
    if(k==='locks'){
      const rows=scoped(await ctx.read('days locked',`SELECT site_id::text AS site_id,to_char(day,'YYYY-MM-DD') AS day,locked_by,locked_at FROM hr_dat_locks WHERE day>=$1::date AND day<$2::date AND ($3::text IS NULL OR site_id::text=$3) ORDER BY 2 DESC LIMIT 5000`,[from,until,site]));
      return answer(`Days locked, ${words}`,[['day','Date'],['site','Site'],['by','Locked by'],['at','Locked on']],rows.map(row=>({day:showDay(row.day),site:ctx.siteName(row.site_id),by:row.locked_by,at:showTime(row.locked_at),siteId:row.site_id,open:{k:'dayMarks',site:row.site_id,day:row.day}})),
        'A click on a date lists the marks of that day.');
    }
    if(k==='rectification'&&(spec.status||spec.action||spec.f==='month')){
      const rows=scoped(await ctx.read('rectification of the month',`SELECT site_id::text AS site_id,action,status,requested_name,requested_at,to_char(from_day,'YYYY-MM-DD') AS from_day,to_char(to_day,'YYYY-MM-DD') AS to_day,approved_by,approved_at
        FROM hr_dat_edit_requests WHERE requested_at>=$1::date AND requested_at<$2::date ORDER BY requested_at DESC LIMIT 3000`,[from,until]))
        .filter(row=>(!spec.status||(spec.status==='CLOSED'?['CANCELLED','REPLACED'].includes(row.status):row.status===spec.status))&&(!spec.action||row.action===spec.action));
      return answer(`Attendance rectification requests, ${words}`+[spec.action&&EDIT_ACTIONS[spec.action],spec.status==='APPROVED'&&'approved by OTP',spec.status==='CLOSED'&&'cancelled or replaced'].filter(Boolean).map(part=>' · '+part).join(''),
        [['site','Site'],['what','Request'],['days','Days'],['by','Asked by'],['at','Asked on'],['status','Status'],['approved','Approved by']],rows.map(row=>({site:ctx.siteName(row.site_id),what:EDIT_ACTIONS[row.action]||row.action||'Change marks',
          days:row.from_day===row.to_day?showDay(row.from_day):`${showDay(row.from_day)} to ${showDay(row.to_day)}`,by:row.requested_name||'',at:showTime(row.requested_at),status:String(row.status||'').toLowerCase(),approved:[row.approved_by,showTime(row.approved_at)].filter(Boolean).join(' · '),siteId:row.site_id})));
    }
    if(k==='corrections'){
      const rows=scoped(await ctx.read('remarks on days',`SELECT site_id::text AS site_id,biometric_id,to_char(day,'YYYY-MM-DD') AS day,remark,edited_by,edited_at FROM hr_dat_corrections WHERE day>=$1::date AND day<$2::date ORDER BY day DESC LIMIT 3000`,[from,until]));
      return answer(`Remarks written on days, ${words}`,[['day','Date'],['site','Site'],['id','Biometric ID'],['remark','Remark'],['by','Written by'],['at','Written on']],rows.map(row=>({day:showDay(row.day),site:ctx.siteName(row.site_id),id:row.biometric_id,remark:row.remark,by:row.edited_by,at:showTime(row.edited_at),siteId:row.site_id})));
    }
    if(k==='exceptions'){
      const rows=scoped(await ctx.read('biometric exceptions',`SELECT employee_id,name,site_id::text AS site_id,designation,to_char(from_date,'YYYY-MM-DD') AS from_date,to_char(to_date,'YYYY-MM-DD') AS to_date,reason,added_by FROM hr_biometric_exceptions
        WHERE removed_at IS NULL AND (to_date IS NULL OR to_date>=$1::date) ORDER BY name LIMIT 3000`,[today]));
      return answer('People on the biometric exception list',[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['from','From'],['to','To'],['reason','Reason'],['by','Added by']],
        rows.map(row=>({code:row.employee_id,name:row.name,site:ctx.siteName(row.site_id),designation:row.designation,from:showDay(row.from_date),to:showDay(row.to_date)||'open',reason:row.reason,by:row.added_by,siteId:row.site_id||'',open:openOf(ctx,row.employee_id)})));
    }
    if(k==='deputations'){
      const data=await ctx.attendance();
      return answer('Working at another site now',[['code','Employee code'],['name','Name'],['home','Home site'],['work','Working at'],['from','From'],['to','To'],['reason','Reason']],must(data.deputations).filter(row=>ctx.inScope(row.work_site_id)||ctx.inScope(row.home_site_id))
        .map(row=>({code:row.employee_code,name:row.name,home:ctx.siteName(row.home_site_id),work:ctx.siteName(row.work_site_id),from:showDay(row.from_date),to:showDay(row.to_date)||'open',reason:row.reason||'',open:openOf(ctx,row.employee_code)})));
    }
    if(k==='tripDays'){
      const mine=name=>ctx.everything||ctx.sites.some(one=>lower(one.name)===lower(name));
      if(!spec.name){
        const data=await ctx.attendance();
        return answer(`Trip card days kept from Pulse-II, ${words}`,[['site','Site'],['days','Days saved',1],['at','Last saved']],must(data.tripDays).filter(row=>mine(row.site)).map(row=>({site:row.site,days:row.n,at:showTime(row.saved_at),open:{k,name:String(row.site).slice(0,120)}})),'A click on a site lists its days.');
      }
      if(!mine(spec.name))fail('This site is not assigned to your login.',403);
      const rows=must(await ctx.read('trip card days of a site',`SELECT to_char(day,'YYYY-MM-DD') AS day,duties,saved_by,saved_at FROM hr_trip_card_days WHERE site=$1 AND day>=$2::date AND day<$3::date ORDER BY 1`,[spec.name,from,until]));
      return answer(`${spec.name} · trip card days kept, ${words}`,[['day','Date'],['duties','Duties',1],['by','Saved by'],['at','Saved on']],rows.map(row=>({day:showDay(row.day),duties:row.duties,by:row.saved_by,at:showTime(row.saved_at)})),'The trip cards themselves are in Pulse-II.');
    }

    // ---- Leave & Requests ------------------------------------------------------------------------------------------
    if(k==='requests'){
      const kind={leave:['leave','Leave requests','fromDate'],od:['od','Out duty requests','outDutyDate'],gate:['gate','Gate passes','passDate']}[spec.kind];if(!kind)unknown();
      const requests=await ctx.requests(),types=new Map((requests.types||[]).map(type=>[type.id,type.code||type.name]));
      const rows=must(requests[kind[0]]).filter(row=>{
        const day=isoDate(row[kind[2]]);
        return ctx.inScope(ctx.siteOf(row.siteId,row.employeeId))&&(spec.in!=='month'||monthOf(day)===month)&&(spec.in!=='today'||day===today)&&(!spec.status||row.status===spec.status)
          &&(!spec.type||(types.get(row.leaveTypeId)||'Type not named')===spec.type)&&(!spec.duty||/vtc/i.test(row.dutyType||'')===(spec.duty==='vtc'))&&(!spec.pass||(row.passType||'Type not named')===spec.pass);
      });
      const title=kind[1]+[spec.type,spec.duty==='vtc'&&'VTC training',spec.duty==='duty'&&'on duty',spec.pass,spec.status&&statusOf(spec.status).value.toLowerCase(),spec.in==='month'&&words,spec.in==='today'&&'today'].filter(Boolean).map(part=>' · '+part).join('');
      return answer(title,[['code','No.'],['name','Employee'],['site','Site'],['from',spec.kind==='gate'?'Date':'From'],['to',spec.kind==='gate'?'Out · back':'To'],['detail',spec.kind==='leave'?'Leave type':spec.kind==='od'?'Duty':'Pass'],['status','Status']],rows.map(row=>{
        const day=isoDate(row[kind[2]]),siteId=ctx.siteOf(row.siteId,row.employeeId);
        return {code:row.code,name:row.employeeName||ctx.base.byId.get(String(row.employeeId||''))?.name||'',site:ctx.siteName(siteId),from:showDay(day),to:spec.kind==='gate'?[row.outTime,row.returnTime].filter(Boolean).join(' · '):showDay(isoDate(row.toDate)||day),
          detail:spec.kind==='leave'?types.get(row.leaveTypeId)||'':spec.kind==='od'?row.dutyType||'':row.passType||'',status:statusOf(row.status).value,siteId,open:{k:'request',id:row.id}};}),'A click on a number opens the request.');
    }
    if(k==='away'||k==='awayNext'){
      const first=k==='away'&&ISO_DAY.test(spec.day||'')?spec.day:today,last=k==='away'?first:addDays(today,6),requests=await ctx.requests(),types=new Map((requests.types||[]).map(type=>[type.id,type.code||type.name]));
      const lines=(list,field,leave)=>(list||[]).filter(row=>{const start=isoDate(row[field]),end=isoDate(row.toDate)||start;return row.status==='APPROVED'&&start&&start<=last&&end>=first&&ctx.inScope(ctx.siteOf(row.siteId,row.employeeId));})
        .map(row=>{const start=isoDate(row[field]),siteId=ctx.siteOf(row.siteId,row.employeeId);return {code:row.code,name:row.employeeName||ctx.base.byId.get(String(row.employeeId||''))?.name||'',site:ctx.siteName(siteId),from:showDay(start),to:showDay(isoDate(row.toDate)||start),
          detail:(leave?'Leave · ':'Out duty · ')+(leave?types.get(row.leaveTypeId)||'':row.dutyType||''),siteId,open:{k:'request',id:row.id}};});
      return answer(k==='away'?`Away on ${showDay(first)}, on leave or out duty`:'Away in the next 7 days, on leave or out duty',[['code','Request'],['name','Employee'],['site','Site'],['from','From'],['to','To'],['detail','Detail']],[...lines(requests.leave,'fromDate',true),...lines(requests.od,'outDutyDate',false)]);
    }
    if(k==='compOff'){
      const requests=await ctx.requests();
      const rows=must(requests.compOff).filter(row=>ctx.inScope(row.site_id||'')&&(!spec.status||row.status===spec.status)&&(spec.in!=='month'||monthOf(row.off||'')===month));
      return answer('Comp off requests'+[spec.status&&statusOf(spec.status).value.toLowerCase(),spec.in==='month'&&`off day in ${words}`].filter(Boolean).map(part=>' · '+part).join(''),[['code','Employee code'],['name','Name'],['site','Site'],['worked','Worked on'],['off','Off day'],['part','Days',1],['asked','Asked on'],['status','Status']],
        rows.map(row=>({code:row.employee_code,name:row.name,site:row.site||ctx.siteName(row.site_id),worked:showDay(row.worked||''),off:showDay(row.off||''),part:row.part,asked:showTime(row.requested_at),status:statusOf(row.status).value,siteId:row.site_id||'',open:openOf(ctx,row.employee_code)})));
    }
    if(k==='allocations'){
      if(!ctx.everything)fail('This list is for a login that sees every site.',403);
      const F={active:['in force',`status='ACTIVE' AND COALESCE(data->>'__importDraft','')<>'true'`],imported:['imported, still a draft',`COALESCE(data->>'__importDraft','')='true'`],draft:['other drafts',`status='DRAFT' AND COALESCE(data->>'__importDraft','')<>'true'`]}[spec.f];if(!F)unknown();
      const rows=must(await ctx.read('leave allocations',`SELECT code,name,status,COALESCE(data->>'employeeName','') AS employee,COALESCE(data->>'period','') AS period,updated_at,count(*) OVER()::int AS total FROM hr_records WHERE kind='leaveAllocations' AND ${F[1]} ORDER BY updated_at DESC LIMIT 2000`));
      return {...answer(`Leave allocations · ${F[0]}`,[['code','No.'],['name','Name'],['employee','Employee'],['period','Period'],['status','Status'],['at','Last changed']],rows.map(row=>({code:row.code,name:row.name,employee:row.employee,period:row.period,status:String(row.status||'').toLowerCase(),at:showTime(row.updated_at)})),
        'Allocations are approved on Leave › Leave Allocation.'),total:rows[0]?.total||0};
    }

    // ---- Payroll ---------------------------------------------------------------------------------------------------
    if(k==='paySites'||k==='paySheets'||k==='payTracker'){
      needPayroll(profile);
      const asked=String(params.get('month')||''),payMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)?asked:monthsBack(monthOf(today),2)[0],payWords=monthWords(payMonth),siteOf=name=>String(name||'').slice(0,120);
      if(k==='paySites'){
        const status=await payrollRead(profile,'payroll-dashboard','/api/payroll-dashboard/status',{month:payMonth});
        const F={noBank:['people with no bank account',line=>number(line.noBank)>0,'no-bank'],notOnMaster:['people not ready on the master',line=>number(line.notOnMaster)>0,'not-on-master'],sheets:['a salary sheet saved',line=>number(line.sheets)>0,'sheets'],
          locked:['the roster locked for salary',line=>line.rosterLocked,'roster'],people:['',()=>true,'people']}[spec.f]||['',()=>true,'days'];
        return answer(`Sites${F[0]?' with '+F[0]:''} · ${payWords}`,[['site','Site'],['locked','Days locked'],['roster','Roster'],['salary','Salary sheets'],['with','Waiting with'],['people','People',1],['notOnMaster','Not on master',1],['noBank','No bank',1]],
          (status.sites||[]).filter(F[1]).map(line=>({site:line.site,locked:`${line.daysLocked} / ${line.daysWindow}`,roster:line.roster,salary:line.salary,with:line.waitingWith,people:line.people,notOnMaster:line.notOnMaster,noBank:line.noBank,open:{k:'pay',list:F[2],site:siteOf(line.site)}})),
          'Read live from Pulse-II. A click on a site opens its list.');
      }
      if(k==='paySheets'){
        const sheets=await payrollRead(profile,'salary-processing','/api/salary',{month:payMonth}),runs=(sheets.runs||[]).filter(run=>run?.totals&&Object.keys(run.totals).length&&(!spec.name||run.site===spec.name)),head=HEADS.find(([key])=>key===spec.head);
        if(spec.head&&!head)unknown();
        const line=run=>({sheet:run.calcNo,site:run.site,scheme:run.schemeLabel||run.scheme,stage:run.stage||run.status,people:number(run.totals.employees),open:{k:'pay',list:'sheets',site:siteOf(run.site)}});
        if(head)return answer(`${head[1]} · by salary sheet · ${payWords}`,[['sheet','Sheet'],['site','Site'],['scheme','Scheme'],['stage','Stage'],['people','People',1],['amount',head[1],1]],runs.map(run=>({...line(run),amount:rupees(run.totals[head[0]])})),'Read live from Pulse-II. A click on a sheet opens the sheets of its site.');
        return answer(`Saved salary sheets · ${payWords}`,[['sheet','Sheet'],['site','Site'],['scheme','Scheme'],['stage','Stage'],['people','People',1],['gross','Gross',1],['deductions','Deductions',1],['net','Net',1],['exGratia','Ex gratia',1],['toPay','To pay',1]],
          runs.map(run=>({...line(run),gross:rupees(run.totals.gross),deductions:rupees(run.totals.deductions),net:rupees(run.totals.net),exGratia:rupees(run.totals.exGratia),toPay:rupees(run.totals.toPay)})),'Read live from Pulse-II. A click on a sheet opens the sheets of its site.');
      }
      const tracker=await payrollRead(profile,'payroll-dashboard','/api/salary/tracker',{month:payMonth}),label=one=>one.standsAt?`${one.standsAt.sr} · ${one.standsAt.title}`:'All steps done';
      return answer(`Salary Tracker${spec.stands?' · '+spec.stands:''} · ${payWords}`,[['site','Site'],['stands','Stands at'],['with','Waiting with'],['stops','Stops',1],['moved','Last movement']],(tracker.sites||[]).filter(one=>!spec.stands||label(one)===spec.stands)
        .map(one=>({site:one.site,stands:one.standsAt?`Sr ${one.standsAt.sr} · ${one.standsAt.title}`:'All steps done',with:one.waitingWith||'',stops:Array.isArray(one.stops)?one.stops.length:number(one.stops),moved:showTime(one.lastMovementAt),open:{k:'pay',list:'days',site:siteOf(one.site)}})),
        'Read live from Pulse-II. A click on a site opens its days.');
    }
    if(k==='loans'){
      needPayroll(profile);
      const rows=scoped(await ctx.read('loans',`SELECT l.employee_id,l.name,l.site_id::text AS site_id,l.loan_type,to_char(l.issue_date,'YYYY-MM-DD') AS issued,l.amount::float AS amount,l.emi::float AS emi,l.instalments,l.start_month,COALESCE(r.recovered,0)::float AS recovered
        FROM hr_loans l LEFT JOIN (SELECT loan_id,sum(amount) AS recovered FROM hr_loan_recoveries WHERE removed_at IS NULL GROUP BY 1) r ON r.loan_id=l.id WHERE l.cancelled_at IS NULL AND l.approval_status='APPROVED' ORDER BY l.issue_date DESC LIMIT 3000`));
      return answer('Loans and advances running',[['code','Employee code'],['name','Name'],['site','Site'],['type','Type'],['issued','Issued on'],['amount','Given',1],['emi','Instalment',1],['recovered','Recovered',1],['left','Still to recover',1]],
        rows.map(row=>({code:row.employee_id,name:row.name,site:ctx.siteName(row.site_id),type:row.loan_type,issued:showDay(row.issued),amount:rupees(row.amount),emi:`${rupees(row.emi)} × ${row.instalments}`,recovered:rupees(row.recovered),left:rupees(row.amount-row.recovered),siteId:row.site_id||'',open:openOf(ctx,row.employee_id)})),
        'Loans not cancelled. To change one, open Payroll Management › Loans & Advances.');
    }
    if(k==='training'){
      const asked=String(params.get('month')||''),of=/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)?asked:month,next=addDays(of+'-28',4).slice(0,7)+'-01';
      const rows=scoped(await ctx.read('paid training',`SELECT employee_id,name,site_id::text AS site_id,training_type,vehicle,trainer,to_char(from_date,'YYYY-MM-DD') AS from_date,to_char(to_date,'YYYY-MM-DD') AS to_date,days,amount::float AS amount
        FROM hr_paid_trainings WHERE cancelled_at IS NULL AND from_date<$2::date AND to_date>=$1::date ORDER BY from_date DESC LIMIT 3000`,[of+'-01',next])).filter(row=>!spec.type||row.training_type===spec.type);
      return answer(`Paid training in ${monthWords(of)}${spec.type?' · '+spec.type:''}`,[['code','Employee code'],['name','Name'],['site','Site'],['type','Training'],['vehicle','Vehicle'],['trainer','Trainer'],['from','From'],['to','To'],['days','Days',1],['amount','Amount',1]],
        rows.map(row=>({code:row.employee_id,name:row.name,site:ctx.siteName(row.site_id),type:row.training_type,vehicle:row.vehicle,trainer:row.trainer,from:showDay(row.from_date),to:showDay(row.to_date),days:row.days,amount:rupees(row.amount),siteId:row.site_id||'',open:openOf(ctx,row.employee_id)})));
    }
    if(k==='increments'){
      needPayroll(profile);
      const rows=scoped(await ctx.read('increments',`SELECT employee_id,name,site_id::text AS site_id,salary_type,old_amount::float AS old_amount,new_amount::float AS new_amount,effective_month,status,created_by,created_at FROM hr_salary_increments ORDER BY created_at DESC LIMIT 3000`))
        .filter(row=>!spec.status||row.status===spec.status);
      return answer(`Salary increments${spec.status?' · '+String(spec.status).toLowerCase():''}`,[['code','Employee code'],['name','Name'],['site','Site'],['type','Salary'],['old','From',1],['next','To',1],['month','From month'],['status','Status'],['by','Made by']],
        rows.map(row=>({code:row.employee_id,name:row.name,site:ctx.siteName(row.site_id),type:row.salary_type,old:rupees(row.old_amount),next:rupees(row.new_amount),month:row.effective_month,status:String(row.status||'').toLowerCase(),by:row.created_by,siteId:row.site_id||'',open:openOf(ctx,row.employee_id)})));
    }

    // ---- Approvals -------------------------------------------------------------------------------------------------
    if(k==='decided'){
      const requests=await ctx.requests(),day=ISO_DAY.test(spec.day||'')?spec.day:'';
      const rows=must(requests.decided).filter(row=>{const done=istDay(new Date(row.updated_at).getTime());
        return ctx.inScope(ctx.siteOf(row.site_id,row.employee_id))&&(day?done===day:monthOf(done)===month)&&(!spec.state||row.state===spec.state)&&(!spec.kind||kindName(row.kind)===spec.kind);}).sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
      return answer((spec.state==='APPROVED'?'Approved':spec.state==='REJECTED'?'Rejected':'Decided')+(spec.kind?' · '+spec.kind:'')+' · '+(day?showDay(day):words),[['kind','Type'],['code','No.'],['name','Employee'],['site','Site'],['sent','Sent on'],['done','Decided on'],['state','Decision'],['took','Took']],
        rows.map(row=>{const siteId=ctx.siteOf(row.site_id,row.employee_id);return {kind:kindName(row.kind),code:row.code,name:row.employee_name||row.name||'',site:ctx.siteName(siteId),sent:showTime(row.created_at),done:showTime(row.updated_at),state:row.state==='APPROVED'?'Approved':'Rejected',
          took:ageWords(Math.max(0,Math.floor((new Date(row.updated_at)-new Date(row.created_at))/86_400_000))),siteId,open:row.record_id?{k:'request',id:row.record_id}:undefined};}),'Approved or rejected at the final step. A click opens the request.');
    }
    if(k==='approvers'){
      const requests=await ctx.requests(),holders=new Map();
      for(const row of waitingOf(ctx,requests))for(const approver of row.approvers){const one=holders.get(lower(approver))||{who:approver,n:0,age:0};one.n+=1;one.age=Math.max(one.age,row.age);holders.set(lower(approver),one);}
      const linked=must(await ctx.read('telegram accounts','SELECT lower(actor) AS actor FROM hr_telegram_accounts')),has=new Set(linked.map(row=>row.actor));
      const rows=[...holders].filter(([key])=>spec.f!=='noTelegram'||!has.has(key)).map(([key,one])=>({who:one.who,n:one.n,oldest:ageWords(one.age),telegram:has.has(key)?'Linked':'Not linked',open:{k:'waiting',approver:key.slice(0,120)}})).sort((a,b)=>b.n-a.n);
      return answer(spec.f==='noTelegram'?'Approvers holding requests with no Telegram linked':'Approvers holding requests',[['who','Login'],['n','Requests held',1],['oldest','Oldest'],['telegram','Telegram']],rows,'A click on a login lists what is waiting with it.');
    }
    if(k==='sites'){
      let sites=ctx.sites;
      if(spec.f==='noFlow'){const flows=must(await ctx.read('telegram hierarchies',"SELECT site_id::text AS site_id,COALESCE(data->>'enabled','') AS enabled FROM hr_telegram_hierarchies"));sites=sites.filter(one=>!flows.some(row=>row.site_id===one.id&&row.enabled!=='false'));}
      return answer(spec.f==='noFlow'?'Sites with no leave approval flow switched on':'Sites in the Site Master',[['site','Site'],['code','Code'],['active','Active employees',1]],sites.map(one=>({site:one.name,code:one.code||'',active:ctx.active.filter(person=>person.siteId===one.id).length,open:{k:'people',f:'active',site:one.id}})),
        spec.f==='noFlow'?'The flow is switched on at Approval Master › Leave approval. A click on a site lists its people.':'A click on a site lists its active employees.');
    }

    // ---- Hiring & Training -----------------------------------------------------------------------------------------
    if(k==='trials'){
      const keys=siteKeysOf(ctx),stage=row=>row.stage||'PART1',made=row=>istDay(new Date(row.created_at).getTime());
      const rows=must(await ctx.read('trial forms',TRIALS_SQL,[from])).filter(row=>(ctx.everything||keys.has(lower(row.site)))&&(spec.f!=='month'||(made(row)>=from&&made(row)<until))&&(spec.f!=='open'||(row.status==='ACTIVE'&&!['CLEARED','REJECTED'].includes(row.stage||'')))
        &&(!spec.result||(spec.result==='none'?!row.result:row.result===spec.result))&&(!spec.stage||stage(row)===spec.stage)&&(!spec.role||(TRIAL_ROLES[row.role]||'Not named')===spec.role)&&(spec.name===undefined||(row.site||'Site not written')===spec.name)&&(spec.post===undefined||(row.post||'Not written')===spec.post));
      const stageName=key=>TRIAL_STAGES.find(([one])=>one===key)?.[1]||key;
      return answer('Trial forms'+[spec.f==='month'&&`made in ${words}`,spec.f==='open'&&'in progress',spec.result==='PASS'&&'passed',spec.result==='FAIL'&&'failed',spec.result==='none'&&'result awaited',spec.stage&&stageName(spec.stage),spec.role&&'waiting with '+spec.role,spec.name,spec.post].filter(Boolean).map(part=>' · '+part).join(''),
        [['code','No.'],['name','Candidate'],['post','Post applied for'],['site','Site'],['stage','Stage'],['with','Waiting with'],['result','Result'],['made','Made on']],rows.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).map(row=>({code:row.code,name:row.name,post:row.post||'',site:row.site||'',stage:stageName(stage(row)),
          with:['CLEARED','REJECTED'].includes(row.stage||'')?'':TRIAL_ROLES[row.role]||'',result:row.result||'',made:showTime(row.created_at),open:{k:'trial',id:row.id}})),'Trial forms of the last four months, and every older one still open. A click opens the form.');
    }
    if(k==='entries'){
      if(!Object.keys(managementModules).includes(spec.kind))unknown();
      const rows=must(await ctx.read('module entries',`SELECT code,name,status,COALESCE(data->>'siteId','') AS site_id,created_at,updated_at FROM hr_records WHERE kind=$1 AND status<>'INACTIVE' ORDER BY updated_at DESC LIMIT 3000`,[spec.kind])).filter(row=>ctx.inScope(row.site_id));
      const label=managementModules[spec.kind]?.label||managementModules[spec.kind]?.title||spec.kind.replace(/([A-Z])/g,' $1').replace(/^./,letter=>letter.toUpperCase());
      return answer(`${label} entries`,[['code','No.'],['name','Name'],['site','Site'],['status','Status'],['made','Made on'],['changed','Last changed']],rows.map(row=>({code:row.code,name:row.name,site:row.site_id?ctx.siteName(row.site_id):'',status:String(row.status||'').toLowerCase(),made:showTime(row.created_at),changed:showTime(row.updated_at),siteId:row.site_id})));
    }

    // ---- Mess & Assets ---------------------------------------------------------------------------------------------
    if(k==='mess'){
      const mess=must(await ctx.read('mess master','SELECT sites FROM hr_mess_master WHERE id=1')),names=new Set(ctx.sites.map(one=>lower(one.name)));
      const sites=(Array.isArray(mess[0]?.sites)?mess[0].sites:[]).filter(one=>ctx.everything||names.has(lower(one.site))),rated=one=>(one.rules||[]).some(rule=>number(rule.rate)>0);
      if(spec.name!==undefined){
        const one=sites.find(item=>item.site===spec.name);if(!one)fail('This site is not on the Mess Master for your login.',404);
        return answer(`${one.site} · mess rates`,[['category','Category'],['duty','Duty'],['designation','Designation'],['rate','Rate',1],['per','For each']],(one.rules||[]).map(rule=>({category:rule.category||'',duty:rule.duty||'',designation:rule.designation||'',rate:rupees(rule.rate),per:rule.per||'day'})),
          'To change a rate, open Payroll Management › Mess Master.');
      }
      return answer(spec.f==='noRate'?'Sites with no mess rate':'Sites on the Mess Master',[['site','Site'],['company','Company'],['rules','Rate lines',1],['state','Rates']],sites.filter(one=>spec.f!=='noRate'||!rated(one)).map(one=>({site:one.site,company:one.company||'',rules:(one.rules||[]).length,state:rated(one)?'Rates set':'No rate set',
        open:{k,name:String(one.site).slice(0,120)}})),'A click on a site lists its rates.');
    }
    if(k==='assets'){
      const rows=scoped(await ctx.read('asset register',`SELECT a.tag,c.name AS category,COALESCE(a.serial,'') AS serial,a.site_id::text AS site_id,a.status,a.employee_id::text AS employee_id,COALESCE(e.name,a.data->'holder'->>'name','') AS employee,COALESCE(e.code,a.data->'holder'->>'code','') AS employee_code,COALESCE(e.status,'') AS employee_status,a.updated_at
        FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id LEFT JOIN hr_records e ON e.id=a.employee_id ORDER BY a.tag LIMIT 5000`))
        .filter(row=>(!spec.status||(spec.status==='repairLost'?['Under Repair','Lost'].includes(row.status):row.status===spec.status))&&(!spec.category||row.category===spec.category)&&(spec.f!=='left'||(row.status==='Assigned'&&row.employee_status==='INACTIVE')));
      return answer('Assets'+[spec.f==='left'&&'with employees who left',spec.status==='repairLost'?'under repair or lost':spec.status,spec.category].filter(Boolean).map(part=>' · '+part).join(''),[['tag','Asset'],['category','Category'],['serial','Serial no.'],['site','Site'],['status','State'],['employee','With'],['changed','Last changed']],
        rows.map(row=>{const person=row.employee_id&&ctx.base.byId.get(row.employee_id);return {tag:row.tag,category:row.category,serial:row.serial,site:ctx.siteName(row.site_id),status:row.status,employee:[row.employee_code,row.employee].filter(Boolean).join(' · '),changed:showTime(row.updated_at),siteId:row.site_id,
          open:person&&ctx.inScope(person.siteId)?{k:'person',id:person.id}:undefined};}),'A click on an asset that is with somebody opens that employee. To change an asset, open Asset Management.');
    }

    // ---- System ----------------------------------------------------------------------------------------------------
    if(k==='logins'){
      needAdmin(profile);
      const at=now(),rows=must(await ctx.read('logins','SELECT actor,name,scope,COALESCE(array_length(sites,1),0) AS sites,seen_at FROM hr_working_now ORDER BY seen_at DESC LIMIT 3000')).filter(row=>{const seen=new Date(row.seen_at).getTime();
        return spec.f==='live'?seen>=at-3*60_000:spec.f==='today'?istDay(seen)===today:spec.f==='old'?seen<at-30*86_400_000:true;});
      return answer({live:'Working now',today:'Logins seen today',old:'Logins not seen for 30 days'}[spec.f]||'Logins that have opened HR Pulse',[['actor','Login'],['name','Name'],['scope','Sites'],['seen','Last seen']],
        rows.map(row=>({actor:row.actor,name:row.name,scope:row.scope==='all'?'Every site':row.sites?`${row.sites} sites`:'No site given',seen:showTime(row.seen_at),open:{k:'audit',actor:lower(row.actor).slice(0,120)}})),'A click on a login lists what it changed today.');
    }
    if(k==='audit'){
      needAdmin(profile);
      const action=spec.action?String(spec.action).toUpperCase().replace(/\s+/g,'_'):null,start=spec.f==='month'?from:today;
      const rows=must(await ctx.read('audit list',`SELECT actor,action,kind,created_at,count(*) OVER()::int AS total FROM hr_audit WHERE created_at>=($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata' AND ($2::text IS NULL OR lower(actor)=$2) AND ($3::text IS NULL OR action=$3) ORDER BY id DESC LIMIT 2000`,
        [start,spec.actor||null,action]));
      return {...answer('Changes'+[spec.actor&&'by '+spec.actor,action&&action.replace(/_/g,' ').toLowerCase(),spec.f==='month'?words:'today'].filter(Boolean).map(part=>' · '+part).join(''),[['at','When'],['who','Who'],['what','What'],['where','On']],
        rows.map(row=>({at:showTime(row.created_at),who:row.actor,what:String(row.action||'').replace(/_/g,' ').toLowerCase(),where:kindName(row.kind)})),'From the audit record, every site, newest first.'),total:rows[0]?.total||0};
    }
    if(k==='outbox'){
      needAdmin(profile);
      const rows=must(await ctx.read('telegram outbox list',`SELECT actor,event_key,state,attempts,COALESCE(last_error,'') AS last_error,next_attempt,sent_at FROM hr_telegram_outbox WHERE id>(SELECT COALESCE(max(id),0)-5000 FROM hr_telegram_outbox) ORDER BY id DESC`))
        .filter(row=>spec.state==='failed'?/FAIL|ERROR|DEAD/i.test(row.state):!spec.state||row.state===spec.state);
      return answer('Telegram messages'+(spec.state==='failed'?' · failed':spec.state==='PENDING'?' · waiting to be sent':'')+', of the last 5,000',[['actor','To'],['event','About'],['state','State'],['attempts','Tries',1],['next','Next try'],['error','Last error']],
        rows.map(row=>({actor:row.actor,event:String(row.event_key||'').slice(0,80),state:String(row.state||'').toLowerCase(),attempts:row.attempts,next:showTime(row.next_attempt),error:String(row.last_error).slice(0,160)})),'The words of a message are not shown here.');
    }
    if(k==='telegramAccounts'){
      needAdmin(profile);
      const rows=must(await ctx.read('telegram accounts list','SELECT actor,linked_at FROM hr_telegram_accounts ORDER BY linked_at DESC LIMIT 3000'));
      return answer('Logins with Telegram linked',[['actor','Login'],['linked','Linked on']],rows.map(row=>({actor:row.actor,linked:showTime(row.linked_at),open:{k:'waiting',approver:lower(row.actor).slice(0,120)}})),'A click on a login lists what is waiting with it.');
    }
    return null;
  }

  /** One trial form: who, for which post and site, where it stands. Identity and bank numbers typed on the form are left out. */
  async function trialCard(ctx,spec){
    if(!UUID.test(String(spec.id||'')))fail('This trial form is not known.');
    const found=must(await ctx.read('one trial form',`SELECT r.code,r.name,r.status,r.created_at,r.updated_at,r.data->>'stage' AS stage,r.data->>'pendingRole' AS role,r.data->>'site' AS site,r.data->'fields' AS fields FROM hr_records r WHERE r.id=$1::uuid AND r.kind='trialForms'`,[spec.id]));
    const row=found[0];if(!row)fail('This trial form is not there any more.',404);
    if(!ctx.everything&&!siteKeysOf(ctx).has(lower(row.site)))fail('This trial form is not of a site assigned to your login.',403);
    const stage=row.stage||'PART1',at=TRIAL_STAGES.findIndex(([key])=>key===stage),fields=row.fields&&typeof row.fields==='object'&&!Array.isArray(row.fields)?row.fields:{};
    const result=String(fields.Result||''),done=stage==='CLEARED'||stage==='REJECTED';
    const typed=Object.entries(fields).filter(([key,value])=>typeof value==='string'&&value.trim()&&value.length<=160&&!/^data:/i.test(value)&&!PRIVATE_FIELD.test(key)&&key!=='Result').slice(0,30).map(([key,value])=>({label:key,value}));
    const timeline=TRIAL_STAGES.slice(0,3).map(([key,label],index)=>({label,state:done||index<at?'done':index===at?'wait':'todo',note:index===at&&!done?`Now here${TRIAL_ROLES[row.role]?' · waiting with '+TRIAL_ROLES[row.role]:''}`:done||index<at?'Done':'Not reached yet'}));
    timeline.push(stage==='REJECTED'?{label:'Rejected',state:'bad',note:showTime(row.updated_at)}:{label:'Cleared',state:stage==='CLEARED'?'done':'todo',note:stage==='CLEARED'?showTime(row.updated_at):'Not reached yet'});
    return {title:`Trial form ${row.code}`,columns:[],rows:[],total:0,detail:{name:row.name||row.code,sub:[row.code,fields['Post applied for'],row.site].filter(Boolean).join(' · '),
      chips:[{text:TRIAL_STAGES.find(([key])=>key===stage)?.[1]||stage,tone:stage==='CLEARED'?'good':stage==='REJECTED'?'bad':'warn'},...(result?[{text:'Result '+result,tone:result==='PASS'?'good':result==='FAIL'?'bad':''}]:[])],
      sections:[{title:'Trial form',items:[{label:'No.',value:row.code},{label:'Site',value:row.site||'Not written'},{label:'Made on',value:showTime(row.created_at)},{label:'Last changed',value:showTime(row.updated_at)},{label:'Result',value:result||'Not entered yet',tone:result==='PASS'?'good':result==='FAIL'?'bad':'warn'}]},
        ...(typed.length?[{title:'As typed on the form',note:'Identity, licence and bank numbers typed on the form are not shown here.',items:typed}]:[])],
      timeline,hint:'To work on this form, open Hiring › Trial Form.'}};
  }
  return {moreLists,trialCard,openOf};
}
