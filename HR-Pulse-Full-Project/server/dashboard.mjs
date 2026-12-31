/* Dashboard: ten tabs, worked out on the server (owner, 14 Dec 2026, "Build as shown").
   GET /api/dashboard?tab=&month=&site=        one tab: a list of parts (tiles, tables, lists, bars) the page only draws
   GET /api/dashboard/list?list={...}&month=   the people or records behind one number
   It reports what HR Pulse already keeps and decides nothing. A login sees only its sites; the Payroll tab needs
   Payroll Management and is read from Pulse-II as the person (payroll below); the System tab is for a login with
   every site at Admin level. Where HR Pulse keeps no record of something the preview showed (late coming, overtime,
   reason for leaving, live "present now"), the page says so instead of showing a made-up figure.
   The reads are in dashboard-data.mjs. */
import {siteIds,isAllSiteAdmin} from './scope.mjs';
import {grantedMenus} from './modules.mjs';
import {stepLabel} from './request-progress.mjs';
import {managementModules} from './management-modules.mjs';
import {istDay,addDays,monthOf,nextMonth,monthsBack,isoDate,keeper,loadPeople,loadRequests,loadAttendance,loadBiometricStatus,reader} from './dashboard-data.mjs';
import {createBiometricStatus} from './biometric-status.mjs';
import {createMoreLists,MARKS,TRIALS_SQL,TRIAL_STAGES,TRIAL_ROLES} from './dashboard-lists.mjs';
import {createAnalytics} from './hr-analytics.mjs';
import {createDriverMaster,DRIVER_REPORTS,loadUpdated,loadSaves,missingKeysOf} from './driver-master.mjs';
import {createLicenceCompliance,LICENCE_REPORTS} from './licence-compliance.mjs';
import {createLicenceUpdate} from './licence-update.mjs';
import {createEmployeeDelete} from './employee-delete.mjs';
import {createSalaryReconciliation} from './salary-reconciliation.mjs';
import {createLicenceCheck} from './licence-verify.mjs';
import {createPersonForm,mayEditPerson} from './person-form.mjs';
import {createPersonScans} from './person-scans.mjs';
import {createBankAccounts} from './bank-accounts.mjs';
import {banksSent} from './mis-salary-details.mjs';
import {loadEmployeeStatuses,statusWords} from './employee-status.mjs';
import {createSheetPayslips} from './sheet-payslips.mjs';

/* HR Analytics (owner, 15 Dec 2026): the Dashboard and HR Analytics as one page of eleven tabs, merged() below. */
export const DASHBOARD_TABS=[['overview','Overview'],['people','People & workforce'],['attrition','Attrition & retention'],['attendance','Attendance'],['leave','Leave & OD'],
  ['payroll','Payroll & cost'],['approvals','Approvals'],['documents','Documents & data health'],['hiring','Hiring & training'],['mess-assets','Mess & assets'],['system','System']];
const MIS_ORIGIN='https://pulse-ll.cmll.in';
const STATUS_KEEP_MS=10*60_000,PEOPLE_KEEP_MS=5*60_000,LIVE_KEEP_MS=2*60_000,PAYROLL_WAIT_MS=25_000,LIST_LIMIT=2000;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const KIND_NAMES={trialForms:'Trial form',leaveRequests:'Leave',outDutyRequests:'Out duty (OD)',gatePasses:'Gate pass',employees:'New employee',employeeTransfers:'Transfer',holidays:'Holiday',leaveEncashments:'Leave encashment'};
const kindName=kind=>KIND_NAMES[kind]||String(kind||'Other');
const MONTH_WORDS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthWords=month=>`${MONTH_WORDS[Number(month.slice(5,7))-1]} ${month.slice(0,4)}`;
const showDay=day=>day?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'';
const showTime=value=>{if(!value)return '';const at=new Date(value);if(Number.isNaN(at.getTime()))return '';const ist=new Date(at.getTime()+5.5*3600_000).toISOString();return `${showDay(ist.slice(0,10))} ${ist.slice(11,16)}`;};
const rupees=value=>'₹ '+Math.round(Number(value)||0).toLocaleString('en-IN');
const number=value=>Number(value)||0;
const sum=(rows,pick)=>rows.reduce((total,row)=>total+number(pick(row)),0);
const tally=(rows,pick)=>{const counts=new Map();for(const row of rows){const key=pick(row);counts.set(key,(counts.get(key)||0)+1);}return counts;};
const top=(counts,limit=10)=>[...counts].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]))).slice(0,limit);
const lower=value=>String(value||'').trim().toLowerCase();
// The Kind of work filter of HR Analytics: everyone, drivers and operators, or helpers and other staff.
const KIND_GROUPS={driving:['Drivers','Operators'],others:['Helpers','Other staff']};
/** Rows read once a kind of work, added up again for the keys a tab reads them by. */
const added=(rows,keys,sums)=>{const out=new Map();for(const row of rows){const key=keys.map(name=>row[name]).join('|'),one=out.get(key);
  if(one)for(const name of sums)one[name]+=Number(row[name])||0;else out.set(key,{...Object.fromEntries(keys.map(name=>[name,row[name]])),...Object.fromEntries(sums.map(name=>[name,Number(row[name])||0]))});}return [...out.values()];};

// The parts a tab is made of. The page draws each kind one way; `list` on a tile, line or row is what a click opens.
const tiles=items=>({type:'tiles',items});
/* The automatic Employee Status on the tabs: how many of these people the kept reading calls Leave and Inactive; null when not read. */
const AWAY_LISTS={statusLeave:'On leave: active employees absent 31 days or more in a row',statusInactive:'Inactive: active employees absent 90 days or more in a row'};
const awayOf=(active,all)=>{if(!all)return null;const count={Leave:0,Inactive:0};for(const person of active){const word=all.get(person.id)?.status;if(word in count)count[word]++;}return count;};
const table=(title,columns,rows,more={})=>({type:'table',title,columns:columns.map(([key,label,num])=>({key,label,num:Boolean(num)})),rows,...more});
const lines=(title,items,more={})=>({type:'list',title,items,...more});
const meter=(title,items,more={})=>({type:'meter',title,items,...more});
const bars=(title,items,more={})=>({type:'bars',title,items,...more});
const steps=(title,items,more={})=>({type:'steps',title,items,...more});
const alerts=(title,items,more={})=>({type:'alerts',title,items,...more});
const missing=(title,text,more={})=>({type:'missing',title,text,...more});
const notRead=(title,more={})=>missing(title,'This part could not be read just now. Press Refresh in a minute.',more);
const notKept=(title,text,more={})=>missing(title,text,{kept:false,...more});
const donut=(title,items,more={})=>({type:'donut',title,items,...more});
// Bars side by side for each label: rows are {label,values:[..],lists:[..]}, one value for each of the series.
const columns=(title,series,rows,more={})=>({type:'columns',title,series,rows,...more});

const SERVICE_BANDS=[['Under 3 months',0,90],['3 to 12 months',90,365],['1 to 3 years',365,1095],['3 to 5 years',1095,1825],['5 to 10 years',1825,3650],['Over 10 years',3650,Infinity]];
const AGE_BANDS=[['18 to 25',18,26],['26 to 35',26,36],['36 to 45',36,46],['46 to 55',46,56],['56 and above',56,200]];
const daysBetween=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/86_400_000);
const bandOf=(bands,value)=>bands.find(([,from,until])=>value>=from&&value<until)?.[0]||'';
const DOCUMENTS=[['dl','Driving licence','dlTill'],['vtc','VT certificate','vtcTill'],['med','Medical fitness','medTill']];
const due=(day,today)=>!day?'none':day<today?'expired':day<=addDays(today,30)?'30':day<=addDays(today,90)?'90':'later';
const MISSING_DETAILS=[['noBank','Bank account',person=>!person.bank],['noUan','UAN',person=>!person.uan],['noEsic','ESIC number',person=>!person.esic],
  ['noAadhaar','Aadhaar number',person=>!person.aadhaar],['noPan','PAN',person=>!person.pan],['noManager','Reporting manager',person=>!person.manager],
  ['noDepartment','Department',person=>!person.department],['noHours','Working hours',person=>!person.hours],['noMobile','Mobile number',person=>!person.mobile],
  ['noJoinDate','Date of joining',person=>!person.joined],['noDob','Date of birth',person=>!person.dob],['noNominee','Nominee',person=>!person.nominee]];

/** Reads Pulse-II for the Payroll tab, as the person working: the Payroll Dashboard and Salary Tracker through the
    read-only connection made for this page, and the saved sheets' totals through the salary connection HR Pulse
    already has. No database connection is held while Pulse-II is asked. */
export function createPayrollReader({request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
  return async function payrollRead(profile,base,path,params={}){
    const secret=key(),login=lower(profile?.actor);
    if(typeof secret!=='string'||secret.length<32)fail('The connection to Pulse-II is not set up on this server (MIS_SYNC_KEY).',503);
    const url=new URL(origin+'/api/integrations/hr/'+base+path);
    for(const [name,value] of Object.entries(params))if(value!==undefined&&value!=='')url.searchParams.set(name,String(value).slice(0,120));
    let answer;
    try{answer=await request(url,{headers:{'X-HR-Pulse-Key':secret,'X-HR-Pulse-Login':login,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(PAYROLL_WAIT_MS)});}
    catch{fail('Pulse-II did not answer. Press Refresh in a minute.',502);}
    let body=null;try{body=await answer.json();}catch{/* said below */}
    if(answer.status===401)fail('Pulse-II refused HR Pulse: the shared key does not match.',503);
    if(answer.status===404)fail('Pulse-II does not have this connection yet. It comes with Pulse-II\'s next release.',503);
    if(!answer.ok||!body)fail(String(body?.error||'Pulse-II could not answer this.'),answer.status===403?403:502);
    return body;
  };
}

export function createDashboard(pool,{now=()=>Date.now(),payrollRead=createPayrollReader(),salarySheet=createSheetPayslips(pool).sheetOf,bankReceived=createSheetPayslips(pool).approvedReceived,log=console.error,writeJoined,updatedFrom,licenceCheck,statusLoad=loadEmployeeStatuses,roster,rosterStates}={}){
  const keep=keeper(now);

  /* One reading of everybody's Employee Status, kept ten minutes: the lists of Serial No. 1 and the employee form read the same one. */
  const statuses=()=>keep('employeeStatus',STATUS_KEEP_MS,async()=>{const base=await keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool));return statusLoad(pool,{people:base.people,sites:base.sites,today:istDay(now())});});
  async function context(profile,params){
    if(!['Dashboard','Reports & MIS'].some(menu=>grantedMenus(profile).has(menu)))fail('Dashboard or Reports permission required',403);
    const ids=await siteIds(pool,profile),today=istDay(now());
    const asked=String(params.get('month')||''),month=/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)&&asked<=monthOf(today)?asked:monthOf(today);
    const base=await keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool));
    const pick=String(params.get('site')||'');
    const sites=base.sites.filter(site=>site.status!=='INACTIVE'&&(ids===null||ids.includes(site.id))&&(!pick||site.id===pick));
    if(pick&&!sites.length)fail('This site is not assigned to your login.',403);
    const siteSet=new Set(sites.map(site=>site.id)),everything=ids===null&&!pick;
    const inScope=siteId=>everything||siteSet.has(siteId);
    const siteName=siteId=>base.sites.find(site=>site.id===siteId)?.name||'Unassigned';
    const siteOf=(siteId,employeeId)=>siteId&&base.sites.some(site=>site.id===siteId)?siteId:base.byId.get(String(employeeId||''))?.siteId||'';
    /* Kind of work (HR Analytics, owner 15 Dec 2026: "Yes, build it" to the filter on every tab): the people of the
       other kind are left out of every figure; so are their requests, approvals and locked days. A request whose
       person is not on the Employee Master cannot be told apart and is kept. */
    const kindAsked=String(params.get('kind')||'all'),kind=KIND_GROUPS[kindAsked]?kindAsked:'all';
    const fitsKind=person=>kind==='all'||KIND_GROUPS[kind].includes(person.group);
    const people=base.people.filter(person=>inScope(person.siteId)&&fitsKind(person));
    let byCode=null;
    const personOf=row=>{const person=base.byId.get(String(row.employeeId??row.employee_id??''));if(person)return person;
      const code=String(row.employee_code??row.empCode??row.employeeId??row.employee_id??'').toUpperCase().replace(/\s/g,'');if(!code)return undefined;
      if(!byCode){byCode=new Map();for(const one of base.people)if(one.code)byCode.set(String(one.code).toUpperCase().replace(/\s/g,''),one);}
      return byCode.get(code);};
    const otherKind=row=>{if(kind==='all')return false;const person=personOf(row);return Boolean(person)&&!fitsKind(person);};
    const keepKind=rows=>Array.isArray(rows)?rows.filter(row=>!otherKind(row)):rows;
    const from=month+'-01'<today?month+'-01':today;
    return {profile,params,ids,today,month,until:nextMonth(month)+'-01',base,sites,siteSet,everything,inScope,siteName,siteOf,people,active:people.filter(person=>!person.gone),kind,
      siteChoices:base.sites.filter(site=>site.status!=='INACTIVE'&&(ids===null||ids.includes(site.id))).map(site=>({id:site.id,name:site.name})),
      requests:()=>keep('requests:'+from,LIVE_KEEP_MS,()=>loadRequests(pool,from,log)).then(all=>kind==='all'?all:{...all,leave:keepKind(all.leave),od:keepKind(all.od),gate:keepKind(all.gate),
        waiting:keepKind(all.waiting),decided:keepKind(all.decided),compOff:keepKind(all.compOff)}),
      attendance:()=>keep('attendance:'+month+':'+today,LIVE_KEEP_MS,()=>loadAttendance(pool,{month,today},log)).then(data=>({...data,
        finals:data.finals&&added(data.finals.filter(row=>kind==='all'||!row.kind||row.kind===kind),['site_id','status'],['n']),
        finalDays:data.finalDays&&added(data.finalDays.filter(row=>kind==='all'||!row.kind||row.kind===kind),['site_id','day'],['present','n']),
        deputations:keepKind(data.deputations)})),
      biometric:()=>keep('biometric:'+month,LIVE_KEEP_MS,()=>loadBiometricStatus(pool,{month},log)),
      // Driver Master Details › Updated in software: the Employee Master lines changed on a screen, from the Audit Trail.
      updated:()=>keep('updated',LIVE_KEEP_MS,()=>loadUpdated(reader(pool,log),updatedFrom)),
      saves:()=>keep('saves',LIVE_KEEP_MS,()=>loadSaves(reader(pool,log),updatedFrom)),
      // Serial No. 1 › 100% complete or partly filled: the scans of the form everybody still lacks (person id → their names); null when not read.
      scans:()=>keep('scans',LIVE_KEEP_MS,async()=>{
        const all=await keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool)),got=await personScans.statusOf((all.people||[]).filter(person=>!person.gone));
        return new Map([...got].filter(([,status])=>status.missing.length).map(([id,status])=>[id,status.missing]));
      }).catch(error=>{log('Scans of the employee form: '+error.message);return null;}),
      // The automatic Employee Status of everybody (employee-status.mjs), for the lists of Serial No. 1; null when it could not be read.
      status:()=>statuses().catch(error=>{log('Employee status: '+error.message);return null;}),
      // The same reading for the tabs' own figures: a tab never waits more than 4 seconds for it (null: "not read").
      statusSoon:()=>employeeStatuses(),
      read:reader(pool,log)};
  }

  // ---- what the tabs share ---------------------------------------------------------------------------------------
  const leaveOn=(ctx,requests,day)=>(requests.leave||[]).filter(row=>row.status==='APPROVED'&&isoDate(row.fromDate)&&isoDate(row.fromDate)<=day&&(isoDate(row.toDate)||isoDate(row.fromDate))>=day&&ctx.inScope(ctx.siteOf(row.siteId,row.employeeId)));
  const odOn=(ctx,requests,day)=>(requests.od||[]).filter(row=>row.status==='APPROVED'&&isoDate(row.outDutyDate)&&isoDate(row.outDutyDate)<=day&&(isoDate(row.toDate)||isoDate(row.outDutyDate))>=day&&ctx.inScope(ctx.siteOf(row.siteId,row.employeeId)));
  const waitingOf=(ctx,requests)=>(requests.waiting||[]).map(row=>({...row,site:ctx.siteOf(row.site_id,row.employee_id),age:Math.max(0,Math.floor((now()-new Date(row.created_at).getTime())/86_400_000)),
    step:row.step?stepLabel(row.step):'',approvers:Array.isArray(row.approvers)?row.approvers.map(String):[]})).filter(row=>ctx.inScope(row.site));
  const documentsDue=ctx=>ctx.active.flatMap(person=>DOCUMENTS.map(([key,label,field])=>({person,key,label,day:person[field],state:due(person[field],ctx.today)})));
  const ageWords=days=>days===0?'today':days===1?'1 day':`${days} days`;
  const tone=days=>days>7?'bad':days>3?'warn':'good';

  // ---- Overview --------------------------------------------------------------------------------------------------
  async function overview(ctx){
    const [requests,attendance]=await Promise.all([ctx.requests(),ctx.attendance()]);
    const {people,active,month,today}=ctx;
    const joined=people.filter(person=>monthOf(person.joined)===month),left=people.filter(person=>person.gone&&monthOf(person.left)===month);
    const onLeave=leaveOn(ctx,requests,today),onOd=odOn(ctx,requests,today),waiting=waitingOf(ctx,requests);
    const docs=documentsDue(ctx).filter(one=>one.state==='expired'||one.state==='30');
    const compOff=(requests.compOff||[]).filter(row=>row.status==='PENDING'&&ctx.inScope(row.site_id||''));
    const machines=(attendance.machines||[]).filter(machine=>ctx.inScope(machine.site_id));
    const fileToday=new Set(machines.filter(machine=>machine.imported_at&&istDay(new Date(machine.imported_at).getTime())===today).map(machine=>machine.site_id));
    const machineSites=new Set(machines.map(machine=>machine.site_id));
    const locks=new Map((attendance.locks||[]).map(row=>[row.site_id,row]));
    const out=[tiles([
      {label:'On leave today',value:requests.leave?onLeave.length:'—',note:requests.leave?'approved leave':'could not be read',list:{k:'leaveToday'}},
      {label:'On OD today',value:requests.od?onOd.length:'—',note:requests.od?'approved out duty':'could not be read',list:{k:'odToday'}},
      {label:'Comp off waiting',value:requests.compOff?compOff.length:'—',note:compOff.length?'requests to decide':'nothing to decide',tone:compOff.length?'warn':'good',list:{k:'compOffWaiting'}},
      {label:'Documents to renew',value:docs.length,note:`${docs.filter(one=>one.state==='expired').length} already expired`,tone:docs.some(one=>one.state==='expired')?'bad':docs.length?'warn':'good',list:{k:'docs',state:'soon'}},
      {label:'Biometric file today',value:attendance.machines?`${fileToday.size} / ${machineSites.size}`:'—',note:'sites that imported a .DAT file today',tone:fileToday.size<machineSites.size?'warn':'good',
        ring:attendance.machines&&machineSites.size?Math.round(fileToday.size/machineSites.size*100):undefined,list:{k:'machines'}},
      {label:'Details missing',value:active.filter(person=>!person.bank||!person.uan).length,note:'active, no bank account or no UAN',tone:'warn',list:{k:'people',f:'noBankOrUan'}},
    ])];
    const lastFile=new Map();
    for(const machine of machines)if(machine.imported_at&&(!lastFile.get(machine.site_id)||machine.imported_at>lastFile.get(machine.site_id)))lastFile.set(machine.site_id,machine.imported_at);
    const rows=ctx.sites.map(site=>{
      const here=active.filter(person=>person.siteId===site.id),group=tally(here,person=>person.group);
      return {site:site.name,employees:here.length,drivers:group.get('Drivers')||0,operators:group.get('Operators')||0,others:(group.get('Helpers')||0)+(group.get('Other staff')||0),
        joined:joined.filter(person=>person.siteId===site.id).length,left:left.filter(person=>person.siteId===site.id).length,
        leave:onLeave.filter(row=>ctx.siteOf(row.siteId,row.employeeId)===site.id).length,od:onOd.filter(row=>ctx.siteOf(row.siteId,row.employeeId)===site.id).length,
        waiting:waiting.filter(row=>row.site===site.id).length,file:machineSites.has(site.id)?showTime(lastFile.get(site.id))||'never':'no machine',locked:locks.get(site.id)?.n||0,
        list:{k:'people',f:'active',site:site.id},lists:{others:{k:'people',f:'active',site:site.id,group:'others'},locked:{k:'locks',site:site.id},employees:{k:'people',f:'active',site:site.id},drivers:{k:'people',f:'active',site:site.id,group:'Drivers'},operators:{k:'people',f:'active',site:site.id,group:'Operators'},
          joined:{k:'people',f:'joined',site:site.id},left:{k:'people',f:'left',site:site.id},leave:{k:'leaveToday',site:site.id},od:{k:'odToday',site:site.id},waiting:{k:'waiting',site:site.id},file:{k:'machines',site:site.id}}};
    }).filter(row=>row.employees||row.waiting||row.file!=='no machine');
    const total={site:`All ${rows.length} sites`,...Object.fromEntries(['employees','drivers','operators','others','joined','left','leave','od','waiting','locked'].map(key=>[key,sum(rows,row=>row[key])])),file:''};
    out.push(table('Site-wise position',[['site','Site'],['employees','Employees',1],['drivers','Drivers',1],['operators','Operators',1],['others','Other staff',1],['joined','Joined',1],['left','Left',1],
      ['leave','On leave today',1],['od','On OD today',1],['waiting','Approvals waiting',1],['file','Last biometric file'],['locked',`Days locked, ${monthWords(month)}`,1]],rows,
      {total:rows.length>1?total:null,bar:'employees',totalLists:{employees:{k:'people',f:'active'},drivers:{k:'people',f:'active',group:'Drivers'},operators:{k:'people',f:'active',group:'Operators'},others:{k:'people',f:'active',group:'others'},
        joined:{k:'people',f:'joined'},left:{k:'people',f:'left'},leave:{k:'leaveToday'},od:{k:'odToday'},waiting:{k:'waiting'},locked:{k:'locks'}},note:'Every figure opens its own list. The salary columns of each site are on the Payroll tab.'}));
    const six=monthsBack(month,6);
    out.push(columns('Joined and left, last 6 months',['Joined','Left'],six.map(one=>({label:MONTH_WORDS[Number(one.slice(5,7))-1],values:[people.filter(person=>monthOf(person.joined)===one).length,people.filter(person=>person.gone&&monthOf(person.left)===one).length],
      lists:[{k:'people',f:'joined',month:one},{k:'people',f:'left',month:one}]})),{width:'half',note:'From the date of joining and the leaving date on the Employee Master.'}));
    if(attendance.punched){
      const days=Array.from({length:14},(_,index)=>addDays(attendance.since,index));
      out.push(bars('People who punched, last 14 days',days.map(day=>({label:day.slice(8,10),value:sum(attendance.punched.filter(row=>row.day===day&&ctx.inScope(row.site_id)),row=>row.n),list:{k:'punched',day}})),
        {width:'half',note:'Different biometric IDs in the .DAT files imported so far. A day shows low until its file is imported; HR Pulse has no live "present now" count.'}));
    }else out.push(notRead('People who punched, last 14 days',{width:'half'}));
    const warn=[];
    for(const site of ctx.sites){
      if(!machineSites.has(site.id))continue;
      const last=lastFile.get(site.id),gap=last?daysBetween(istDay(new Date(last).getTime()),today):null;
      if(gap===null)warn.push({tone:'bad',text:`${site.name}: no biometric file has ever been imported`,sub:'Attendance › Biometric Attendance › Import .DAT',list:{k:'machines',site:site.id}});
      else if(gap>=2)warn.push({tone:gap>=4?'bad':'warn',text:`${site.name}: no biometric file for ${gap} days`,sub:`Last file ${showTime(last)}`,n:gap,unit:'days',list:{k:'machines',site:site.id}});
    }
    const expiredDl=docs.filter(one=>one.key==='dl'&&one.state==='expired'&&one.person.group==='Drivers');
    if(expiredDl.length)warn.push({tone:'bad',text:expiredDl.length===1?'1 active driver has an expired driving licence on record':`${expiredDl.length} active drivers have an expired driving licence on record`,sub:top(tally(expiredDl,one=>one.person.site),4).map(([site,count])=>`${site} ${count}`).join(' · '),n:expiredDl.length,list:{k:'docs',doc:'dl',state:'expired',group:'Drivers'}});
    const old=waiting.filter(row=>row.age>7);
    if(old.length)warn.push({tone:'warn',text:old.length===1?'1 approval is waiting for more than a week':`${old.length} approvals are waiting for more than a week`,sub:top(tally(old,row=>kindName(row.kind)),4).map(([kind,count])=>`${kind} ${count}`).join(' · '),n:old.length,list:{k:'waiting',age:'d8'}});
    const editWaiting=(attendance.editWaiting||[]).filter(row=>ctx.inScope(row.site_id));
    if(editWaiting.length)warn.push({tone:'warn',text:editWaiting.length===1?'1 attendance rectification request is waiting for an OTP':`${editWaiting.length} attendance rectification requests are waiting for an OTP`,sub:'Attendance tab',n:editWaiting.length,list:{k:'rectification'}});
    const notLocked=await bio.alert(ctx);
    if(notLocked)warn.push(notLocked);
    /* The automatic Employee Status (26 Dec 2026: "add Leave / Inactive count on the Dashboard also"): a line for each, opening its people.
       Not read in time: no line, never a guess; the People tab says "not read". */
    const away=awayOf(active,await ctx.statusSoon());
    if(away?.Inactive)warn.push({tone:'warn',text:away.Inactive===1?'1 active employee is Inactive: absent 90 days or more in a row':`${away.Inactive} active employees are Inactive: absent 90 days or more in a row`,sub:'Automatic Employee Status. Their Status on the Employee Master is not changed',n:away.Inactive,list:{k:'people',f:'statusInactive'}});
    if(away?.Leave)warn.push({tone:'warn',text:away.Leave===1?'1 active employee is on Leave: absent 31 days or more in a row':`${away.Leave} active employees are on Leave: absent 31 days or more in a row`,sub:'Automatic Employee Status. Inactive from 90 days',n:away.Leave,list:{k:'people',f:'statusLeave'}});
    /* HR mistakes of the Salary Headcount Reconciliation (owner, 30 Dec 2026), for the Directors and an all-site Admin only. */
    const mistakes=await salaryRecon.headcountMistakes(ctx.profile);
    const mistakesLine=!mistakes?.lines.length?null:({tone:'bad',text:mistakes.lines.length===1?`1 HR mistake in the salary headcount of ${mistakes.monthLabel}`:`${mistakes.lines.length} HR mistakes in the salary headcount of ${mistakes.monthLabel}`,
      sub:top(tally(mistakes.lines,line=>line.who),4).map(([who,count])=>`${who} ${count}`).join(' · ')+` · ${mistakes.worked} of ${mistakes.sites} sites worked out`,n:mistakes.lines.length,list:{k:'hrMistakes'}});
    const noBank=active.filter(person=>!person.bank).length;
    if(noBank)warn.push({tone:'warn',text:noBank===1?'1 active employee has no bank account on record':`${noBank} active employees have no bank account on record`,sub:'Salary cannot be paid into a bank for them',n:noBank,list:{k:'people',f:'noBank'}});
    warn.sort((a,b)=>(a.tone==='bad'?0:1)-(b.tone==='bad'?0:1));
    // First, so it is never cut off by the eight lines shown.
    if(mistakesLine)warn.unshift(mistakesLine);
    const needs=alerts('Needs your attention',warn.slice(0,8),{width:'wide',empty:'Nothing needs action just now.',note:'Most serious first.'});
    out.push(meter('Approvals waiting, by type',top(tally(waiting,row=>kindName(row.kind))).map(([label,value])=>({label,value,list:{k:'waiting',kind:label}})),{width:'half',empty:'No approval is waiting.'}));
    const mix=donut('Who we have',['Drivers','Operators','Helpers','Other staff'].map(label=>({label,value:active.filter(person=>person.group===label).length,list:{k:'people',f:'active',group:label}})),{width:'narrow',center:'active',note:'Active employees by kind of work, from the words of the designation and category.'});
    out.push(lines(`People, ${monthWords(month)}`,[
      {label:'Joined',value:joined.length,tone:'good',list:{k:'people',f:'joined'}},{label:'Left',value:left.length,tone:left.length?'bad':'',list:{k:'people',f:'left'}},
      {label:'Out duty requests',value:(requests.od||[]).filter(row=>monthOf(isoDate(row.outDutyDate))===month&&ctx.inScope(ctx.siteOf(row.siteId,row.employeeId))).length,list:{k:'requests',kind:'od',in:'month'}},
      {label:'Leave requests',value:(requests.leave||[]).filter(row=>monthOf(isoDate(row.fromDate))===month&&ctx.inScope(ctx.siteOf(row.siteId,row.employeeId))).length,list:{k:'requests',kind:'leave',in:'month'}},
      {label:'Working at another site now',value:(attendance.deputations||[]).filter(row=>ctx.inScope(row.work_site_id)||ctx.inScope(row.home_site_id)).length,list:{k:'deputations'}},
    ],{width:'half'}));
    out.splice(1,0,mix,needs);
    return out;
  }

  // ---- People ----------------------------------------------------------------------------------------------------
  async function peopleTab(ctx){
    const {people,active,month,today}=ctx,attendance=await ctx.attendance(),requests=await ctx.requests();
    const withDob=active.filter(person=>person.dob),served=active.filter(person=>person.joined&&person.joined<=today);
    const years=served.map(person=>daysBetween(person.joined,today)/365.25).sort((a,b)=>a-b);
    const away=awayOf(active,await ctx.statusSoon()),awayTile=(label,key,note,tone)=>away?{label,value:away[key],note,tone:away[key]?tone:'',list:{k:'people',f:'status'+key}}:{label,value:'—',note:'not read just now'};
    const out=[tiles([
      {label:'On the Employee Master',value:people.length,note:'every line, left ones included',list:{k:'people',f:'all'}},
      {label:'Active',value:active.length,note:people.length?`${Math.round(active.length/people.length*100)}% of the list`:'',list:{k:'people',f:'active'}},
      {label:'Left, still listed',value:people.length-active.length,note:'status Left or Inactive',list:{k:'people',f:'gone'}},
      {label:`Joined, ${monthWords(month)}`,value:people.filter(person=>monthOf(person.joined)===month).length,note:'by date of joining',tone:'good',list:{k:'people',f:'joined'}},
      {label:`Left, ${monthWords(month)}`,value:people.filter(person=>person.gone&&monthOf(person.left)===month).length,note:'by leaving date',list:{k:'people',f:'left'}},
      {label:'Usual length of service',value:years.length?`${years[Math.floor(years.length/2)].toFixed(1)} years`:'—',note:`middle value of ${years.length} with a joining date`,list:{k:'people',f:'service'}},
      awayTile('On leave (automatic)','Leave','active, absent 31 days or more in a row','warn'),
      awayTile('Inactive (automatic)','Inactive','active, absent 90 days or more in a row','bad'),
    ])];
    const groups=['Drivers','Operators','Helpers','Other staff'];
    const rows=ctx.sites.map(site=>{
      const here=active.filter(person=>person.siteId===site.id),count=tally(here,person=>person.group);
      return {site:site.name,...Object.fromEntries(groups.map(group=>[group,count.get(group)||0])),total:here.length,joined:people.filter(person=>person.siteId===site.id&&monthOf(person.joined)===month).length,
        left:people.filter(person=>person.siteId===site.id&&person.gone&&monthOf(person.left)===month).length,gone:people.filter(person=>person.siteId===site.id&&person.gone).length,list:{k:'people',f:'active',site:site.id},
        lists:{...Object.fromEntries(groups.map(group=>[group,{k:'people',f:'active',site:site.id,group}])),total:{k:'people',f:'active',site:site.id},joined:{k:'people',f:'joined',site:site.id},left:{k:'people',f:'left',site:site.id},gone:{k:'people',f:'gone',site:site.id}}};
    }).filter(row=>row.total||row.gone);
    out.push(table('Headcount, site by kind of work',[['site','Site'],...groups.map(group=>[group,group,1]),['total','Active',1],['joined','Joined',1],['left','Left',1],['gone','Left, still listed',1]],rows,
      {total:rows.length>1?{site:`All ${rows.length} sites`,...Object.fromEntries([...groups,'total','joined','left','gone'].map(key=>[key,sum(rows,row=>row[key])]))}:null,bar:'total',
       totalLists:{...Object.fromEntries(groups.map(group=>[group,{k:'people',f:'active',group}])),total:{k:'people',f:'active'},joined:{k:'people',f:'joined'},left:{k:'people',f:'left'},gone:{k:'people',f:'gone'}}}));
    const months=monthsBack(month,6);
    out.push(columns('Joined and left, last 6 months',['Joined','Left'],months.map(one=>({label:MONTH_WORDS[Number(one.slice(5,7))-1],values:[people.filter(person=>monthOf(person.joined)===one).length,people.filter(person=>person.gone&&monthOf(person.left)===one).length],
      lists:[{k:'people',f:'joined',month:one},{k:'people',f:'left',month:one}]})),{width:'half',note:'From the date of joining and the leaving date on the Employee Master. A line with no date is not counted in any month.'}));
    out.push(notKept('Why people left','HR Pulse keeps the leaving date and the status Left, but no reason for leaving. If a reason field is added to the leaving step, it can be counted here.',{width:'half'}));
    out.splice(2,0,donut('By kind of work',groups.map(label=>({label,value:active.filter(person=>person.group===label).length,list:{k:'people',f:'active',group:label}})),{width:'half',center:'active'}));
    out.push(meter('By department',top(tally(active,person=>person.department||'Not set'),12).map(([label,value])=>({label,value,list:{k:'people',f:'active',department:label}})),{width:'third'}));
    out.push(meter('By designation, top 12',top(tally(active,person=>person.designation||'Not set'),12).map(([label,value])=>({label,value,list:{k:'people',f:'active',designation:label}})),{width:'third'}));
    out.push(meter('By salary scheme',top(tally(active,person=>person.scheme||'Not set'),8).map(([label,value])=>({label,value,list:{k:'people',f:'active',scheme:label}})),{width:'third',note:'As written on the Employee Master. Pulse-II decides HPC or Non-HPC for salary.'}));
    out.push(meter('Age',AGE_BANDS.map(([label,from,until])=>({label,value:withDob.filter(person=>{const age=daysBetween(person.dob,today)/365.25;return age>=from&&age<until;}).length,list:{k:'people',f:'active',age:label}})),
      {width:'third',note:`${withDob.length} of ${active.length} active employees have a date of birth that can be read.`}));
    out.push(meter('Length of service',SERVICE_BANDS.map(([label])=>({label,value:served.filter(person=>bandOf(SERVICE_BANDS,daysBetween(person.joined,today))===label).length,list:{k:'people',f:'active',service:label}})),
      {width:'third',note:`${served.length} of ${active.length} have a joining date that can be read.`}));
    out.push(lines('Details missing, active employees',MISSING_DETAILS.map(([key,label,test])=>{const count=active.filter(test).length;return {label,value:count,tone:count?'warn':'good',list:{k:'people',f:key}};}),
      {width:'third',note:'For an imported line the detail is looked for in the workbook columns it was imported with.'}));
    const waiting=waitingOf(ctx,requests).filter(row=>row.kind==='employees');
    out.push(steps('New employees waiting for approval',top(tally(waiting,row=>row.step||'Step not named'),6).map(([label,value])=>({label,value,tone:'warn',list:{k:'waiting',kind:'New employee',step:label}})),
      {width:'half',empty:'No joining form is waiting for approval.',note:'A joining form not yet sent stays in the browser of the person filling it and cannot be counted.'}));
    const deputed=(attendance.deputations||[]).filter(row=>ctx.inScope(row.work_site_id)||ctx.inScope(row.home_site_id));
    out.push(attendance.deputations?table('Working at another site now',[['employee','Employee'],['home','Home site'],['work','Working at'],['from','From'],['to','To'],['reason','Reason']],
      deputed.slice(0,60).map(row=>({open:more.openOf(ctx,row.employee_code),employee:`${row.employee_code} · ${row.name}`,home:ctx.siteName(row.home_site_id),work:ctx.siteName(row.work_site_id),from:showDay(row.from_date),to:showDay(row.to_date)||'open',reason:row.reason||''})),
      {width:'half',empty:'Nobody is marked as working at another site.'}):notRead('Working at another site now',{width:'half'}));
    return out;
  }

  // ---- Attendance ------------------------------------------------------------------------------------------------
  async function attendanceTab(ctx){
    const data=await ctx.attendance(),{today,month}=ctx,yesterday=addDays(today,-1);
    const scoped=rows=>(rows||[]).filter(row=>ctx.inScope(row.site_id));
    const machines=scoped(data.machines),punched=scoped(data.punched),finals=scoped(data.finals),locks=scoped(data.locks),edits=scoped(data.edits),editWaiting=scoped(data.editWaiting);
    const mark=(siteId,codes)=>sum(finals.filter(row=>(!siteId||row.site_id===siteId)&&codes.includes(row.status)),row=>row.n);
    const LEAVE_MARKS=['PL','L','CO','C','HC'];
    const out=[tiles([
      {label:'Punched today',value:data.punched?sum(punched.filter(row=>row.day===today),row=>row.n):'—',note:'in files imported so far',list:{k:'punched',day:today}},
      {label:'Punched yesterday',value:data.punched?sum(punched.filter(row=>row.day===yesterday),row=>row.n):'—',note:showDay(yesterday),list:{k:'punched',day:yesterday}},
      {label:`Site-days locked, ${monthWords(month)}`,value:data.locks?sum(locks,row=>row.n):'—',note:'biometric attendance locked by HR',list:{k:'locks'}},
      {label:'Present marks, locked days',value:data.finals?mark('',['P','P*']):'—',note:`${mark('',['HD'])} half days · ${mark('',['A','MP','DO','HM'])} absent`,list:{k:'marks',mark:'present'}},
      {label:'Rectification waiting',value:data.editWaiting?editWaiting.length:'—',note:'requests waiting for an OTP',tone:editWaiting.length?'warn':'',list:{k:'rectification'}},
      {label:'Machines',value:data.machines?machines.filter(machine=>machine.active!==false).length:'—',note:`${machines.filter(machine=>machine.active===false).length} switched off in the Machine Master`,list:{k:'machines'}},
    ])];
    const lockOf=new Map(locks.map(row=>[row.site_id,row]));
    const rows=ctx.sites.filter(site=>machines.some(machine=>machine.site_id===site.id)||lockOf.has(site.id)).map(site=>{
      const mine=machines.filter(machine=>machine.site_id===site.id),last=mine.map(machine=>machine.imported_at).filter(Boolean).sort().pop();
      return {site:site.name,machines:mine.length,file:showTime(last)||'never',today:sum(punched.filter(row=>row.site_id===site.id&&row.day===today),row=>row.n),
        yesterday:sum(punched.filter(row=>row.site_id===site.id&&row.day===yesterday),row=>row.n),locked:lockOf.get(site.id)?.n||0,lastLocked:showDay(lockOf.get(site.id)?.last||''),
        present:mark(site.id,['P','P*']),half:mark(site.id,['HD']),absent:mark(site.id,['A','MP','DO','HM']),leave:mark(site.id,LEAVE_MARKS),od:mark(site.id,['OD','VTC']),off:mark(site.id,['WO','PH']),
        waiting:editWaiting.filter(row=>row.site_id===site.id).length,list:{k:'locks',site:site.id},
        lists:{machines:{k:'machines',site:site.id},file:{k:'machines',site:site.id},today:{k:'punched',day:today,site:site.id},yesterday:{k:'punched',day:yesterday,site:site.id},locked:{k:'locks',site:site.id},lastLocked:{k:'locks',site:site.id},
          ...Object.fromEntries(Object.keys(MARKS).map(key=>[key,{k:'marks',mark:key,site:site.id}])),waiting:{k:'rectification',site:site.id}}};
    });
    out.push(data.machines&&data.finals?table(`Biometric attendance, site-wise · ${monthWords(month)}`,[['site','Site'],['machines','Machines',1],['file','Last file imported'],['today','Punched today',1],['yesterday','Punched yesterday',1],
      ['locked','Days locked',1],['lastLocked','Locked up to'],['present','Present',1],['half','Half day',1],['absent','Absent',1],['leave','Leave',1],['od','OD / VTC',1],['off','WO / PH',1],['waiting','Rectification waiting',1]],rows,
      {totalLists:{machines:{k:'machines'},locked:{k:'locks'},...Object.fromEntries(Object.keys(MARKS).map(key=>[key,{k:'marks',mark:key}])),waiting:{k:'rectification'}},
       total:rows.length>1?{site:`All ${rows.length} sites`,file:'',lastLocked:'',...Object.fromEntries(['machines','today','yesterday','locked','present','half','absent','leave','od','off','waiting'].map(key=>[key,sum(rows,row=>row[key])]))}:null,
       note:'Every figure opens its own list. Present, half day, absent, leave, OD and WO / PH are the final marks of the days already locked, one mark a person a day. Drivers\' and operators\' attendance comes from trip cards in Pulse-II (Payroll tab).',empty:'No biometric machine is in the Machine Master for your sites.'}):notRead('Biometric attendance, site-wise'));
    if(data.finalDays){
      const days=Array.from({length:Number(addDays(nextMonth(month)+'-01',-1).slice(8,10))},(_,index)=>`${month}-${String(index+1).padStart(2,'0')}`);
      const heat=ctx.sites.map(site=>({label:site.name,site:site.id,cells:days.map(day=>{const row=data.finalDays.find(one=>one.site_id===site.id&&one.day===day);return row&&row.n?Math.round(row.present/row.n*100):null;})})).filter(row=>row.cells.some(cell=>cell!==null));
      out.push({type:'heat',title:`Present %, locked days · ${monthWords(month)}`,columns:days.map(day=>day.slice(8,10)),days,cell:{k:'dayMarks'},rows:heat,empty:'No day of this month is locked yet.',
        note:'Share of the people on the locked day\'s list marked P. Darker is more. A click on a day lists that day\'s marks. A day not locked is blank.'});
    }else out.push(notRead('Present %, locked days'));
    out.push(data.machines?table('Biometric machines',[['site','Site'],['machine','Machine'],['location','Location'],['file','Last file'],['at','Imported on'],['by','By'],['state','State']],machines.map(machine=>{
      const gap=machine.imported_at?daysBetween(istDay(new Date(machine.imported_at).getTime()),today):null;
      return {list:{k:'machines',site:machine.site_id},site:ctx.siteName(machine.site_id),machine:`${machine.machine_no} · ${machine.name||''}`,location:machine.location||'',file:machine.file_name||'',at:showTime(machine.imported_at),by:machine.imported_by||'',
        state:machine.active===false?'Switched off':gap===null?'No file yet':gap===0?'File today':gap===1?'File yesterday':`No file for ${gap} days`,tone:machine.active===false?'':gap===null||gap>=4?'bad':gap>=2?'warn':'good'};
    }),{width:'wide',toneKey:'state',empty:'No machine is in the Machine Master.'}):notRead('Biometric machines',{width:'wide'}));
    const editCount=(status,action)=>sum(edits.filter(row=>(!status||row.status===status)&&(!action||row.action===action)),row=>row.n);
    out.push(lines(`Rectification, ${monthWords(month)}`,[
      {label:'Requests raised',value:data.edits?editCount():'—',list:{k:'rectification',f:'month'}},{label:'Approved by OTP',value:editCount('APPROVED'),tone:'good',list:{k:'rectification',status:'APPROVED'}},{label:'Waiting now',value:editWaiting.length,tone:editWaiting.length?'warn':'',list:{k:'rectification'}},
      {label:'Cancelled or replaced',value:editCount('CANCELLED')+editCount('REPLACED'),list:{k:'rectification',status:'CLOSED'}},{label:'Unlock requests',value:editCount('','UNLOCK'),list:{k:'rectification',action:'UNLOCK'}},{label:'ID linking requests',value:editCount('','LINK'),list:{k:'rectification',action:'LINK'}},
      {label:'Remarks written on days',value:data.corrections?sum(scoped(data.corrections),row=>row.n):'—',list:{k:'corrections'}},{label:'People on the biometric exception list',value:data.exceptions?sum(scoped(data.exceptions),row=>row.n):'—',list:{k:'exceptions'}},
    ],{width:'narrow'}));
    out.push(table('Rectification requests waiting',[['site','Site'],['what','Request'],['days','Days'],['by','Asked by'],['at','Asked on']],editWaiting.slice(0,40).map(row=>({list:{k:'rectification',site:row.site_id},site:ctx.siteName(row.site_id),
      what:{CHANGES:'Change marks',UNLOCK:'Unlock days',LINK:'Link a biometric ID',DEPUTE:'Working at another site',DEPUTE_END:'End working at another site'}[row.action]||row.action,
      days:row.from_day?`${showDay(row.from_day)}${row.to_day&&row.to_day!==row.from_day?' to '+showDay(row.to_day):''}`:'',by:row.requested_name||'',at:showTime(row.requested_at)})),{width:'half',empty:'No rectification request is waiting.'}));
    const trips=(data.tripDays||[]).filter(row=>ctx.everything||ctx.sites.some(site=>lower(site.name)===lower(row.site)));
    out.push(data.tripDays?table(`Trip card days kept from Pulse-II, ${monthWords(month)}`,[['site','Site'],['days','Days saved',1],['at','Last saved']],trips.map(row=>({site:row.site,days:row.n,at:showTime(row.saved_at),list:{k:'tripDays',name:String(row.site).slice(0,120)}})),
      {width:'half',empty:'No trip card day of this month is kept yet.'}):notRead('Trip card days kept from Pulse-II',{width:'half'}));
    out.push(await bio.section(ctx));
    out.push(notKept('Late coming, shift-wise count and overtime','HR Pulse does not keep these. The .DAT rules give P, HD or A from the hours worked and do not mark a late arrival; shifts are not linked to biometric punches; and overtime is not calculated here (it is worked out from trip cards in Pulse-II).'));
    return out;
  }

  // ---- Leave & Requests ------------------------------------------------------------------------------------------
  async function leaveTab(ctx){
    const requests=await ctx.requests(),{today,month}=ctx;
    const mine=rows=>(rows||[]).filter(row=>ctx.inScope(ctx.siteOf(row.siteId,row.employeeId)));
    const leave=mine(requests.leave),od=mine(requests.od),gate=mine(requests.gate),compOff=(requests.compOff||[]).filter(row=>ctx.inScope(row.site_id||''));
    const typeName=new Map((requests.types||[]).map(type=>[type.id,type.code||type.name]));
    const inMonth=(row,field)=>monthOf(isoDate(row[field]))===month;
    const waiting=waitingOf(ctx,requests),leaveWaiting=waiting.filter(row=>row.kind==='leaveRequests');
    const away=day=>leaveOn(ctx,requests,day).length+odOn(ctx,requests,day).length;
    const out=[tiles([
      {label:'On leave today',value:requests.leave?leaveOn(ctx,requests,today).length:'—',note:'approved leave',list:{k:'leaveToday'}},
      {label:'Leave waiting',value:leave.filter(row=>row.status==='PENDING').length,note:leaveWaiting.length?`oldest ${ageWords(Math.max(...leaveWaiting.map(row=>row.age)))}`:'none waiting',tone:leaveWaiting.some(row=>row.age>3)?'warn':'',list:{k:'waiting',kind:'Leave'}},
      {label:'On OD today',value:requests.od?odOn(ctx,requests,today).length:'—',note:`${od.filter(row=>row.status==='PENDING').length} requests waiting`,list:{k:'odToday'}},
      {label:'Gate passes today',value:requests.gate?gate.filter(row=>isoDate(row.passDate)===today).length:'—',note:`${gate.filter(row=>row.status==='PENDING').length} waiting`,list:{k:'requests',kind:'gate',in:'today'}},
      {label:'Comp off waiting',value:requests.compOff?compOff.filter(row=>row.status==='PENDING').length:'—',note:`${compOff.filter(row=>row.status==='APPROVED'&&row.off&&row.off>=today).length} approved days still to come`,list:{k:'compOffWaiting'}},
      {label:'Away in the next 7 days',value:requests.leave?Math.max(...Array.from({length:7},(_,index)=>away(addDays(today,index)))):'—',note:'most on one day, leave + OD',list:{k:'awayNext'}},
    ])];
    if(requests.leave){
      const monthLeave=leave.filter(row=>inMonth(row,'fromDate')),types=[...new Set(monthLeave.map(row=>typeName.get(row.leaveTypeId)||'Type not named'))].sort();
      const rows=types.map(type=>{const here=monthLeave.filter(row=>(typeName.get(row.leaveTypeId)||'Type not named')===type),count=status=>here.filter(row=>row.status===status).length;
        return {type,requests:here.length,days:sum(here.filter(row=>row.status==='APPROVED'),row=>row.days),people:new Set(here.map(row=>row.employeeId)).size,approved:count('APPROVED'),waiting:count('PENDING'),rejected:count('REJECTED'),cancelled:count('CANCELLED'),list:{k:'requests',kind:'leave',in:'month',type},
          lists:{requests:{k:'requests',kind:'leave',in:'month',type},people:{k:'requests',kind:'leave',in:'month',type},...Object.fromEntries([['approved','APPROVED'],['days','APPROVED'],['waiting','PENDING'],['rejected','REJECTED'],['cancelled','CANCELLED']].map(([key,status])=>[key,{k:'requests',kind:'leave',in:'month',type,status}]))}};});
      out.push(table(`Leave starting in ${monthWords(month)}, by type`,[['type','Type'],['requests','Requests',1],['approved','Approved',1],['days','Approved days',1],['people','People',1],['waiting','Waiting',1],['rejected','Rejected',1],['cancelled','Cancelled',1]],rows,
        {width:'wide',empty:'No leave starts in this month.',totalLists:{requests:{k:'requests',kind:'leave',in:'month'},people:{k:'requests',kind:'leave',in:'month'},...Object.fromEntries([['approved','APPROVED'],['days','APPROVED'],['waiting','PENDING'],['rejected','REJECTED'],['cancelled','CANCELLED']].map(([key,status])=>[key,{k:'requests',kind:'leave',in:'month',status}]))},total:rows.length>1?{type:'All types',...Object.fromEntries(['requests','approved','days','waiting','rejected','cancelled'].map(key=>[key,sum(rows,row=>row[key])])),people:new Set(monthLeave.map(row=>row.employeeId)).size}:null}));
      out.push(steps('Leave waiting, by step',top(tally(leaveWaiting,row=>row.step||'Step not named'),6).map(([label,value])=>({label,value,tone:'warn',list:{k:'waiting',kind:'Leave',step:label}})),{width:'narrow',empty:'No leave request is waiting.'}));
      out.push(bars('Who is away, next 10 days',Array.from({length:10},(_,index)=>{const day=addDays(today,index);return {label:`${day.slice(8,10)} ${MONTH_WORDS[Number(day.slice(5,7))-1]}`,value:away(day),list:{k:'away',day}};}),{note:'Approved leave and approved out duty, your sites.'}));
      const bySite=ctx.sites.map(site=>({lists:{active:{k:'people',f:'active',site:site.id},leave:{k:'leaveToday',site:site.id},od:{k:'odToday',site:site.id},waiting:{k:'waiting',site:site.id}},site:site.name,leave:leaveOn(ctx,requests,today).filter(row=>ctx.siteOf(row.siteId,row.employeeId)===site.id).length,od:odOn(ctx,requests,today).filter(row=>ctx.siteOf(row.siteId,row.employeeId)===site.id).length,
        waiting:waiting.filter(row=>row.site===site.id&&['leaveRequests','outDutyRequests','gatePasses'].includes(row.kind)).length,active:ctx.active.filter(person=>person.siteId===site.id).length})).filter(row=>row.leave||row.od||row.waiting);
      out.push(table('Today, site-wise',[['site','Site'],['active','Active employees',1],['leave','On leave',1],['od','On OD',1],['waiting','Requests waiting',1]],bySite,{width:'half',empty:'Nobody is on leave or out duty today.'}));
    }else out.push(notRead('Leave'));
    out.push(lines(`Out duty, ${monthWords(month)}`,requests.od?[
      {label:'Requests',value:od.filter(row=>inMonth(row,'outDutyDate')).length,list:{k:'requests',kind:'od',in:'month'}},{label:'Approved',value:od.filter(row=>inMonth(row,'outDutyDate')&&row.status==='APPROVED').length,tone:'good',list:{k:'requests',kind:'od',in:'month',status:'APPROVED'}},
      {label:'Waiting',value:od.filter(row=>row.status==='PENDING').length,tone:od.some(row=>row.status==='PENDING')?'warn':'',list:{k:'requests',kind:'od',status:'PENDING'}},
      {label:'Rejected',value:od.filter(row=>inMonth(row,'outDutyDate')&&row.status==='REJECTED').length,list:{k:'requests',kind:'od',in:'month',status:'REJECTED'}},{label:'VTC training',value:od.filter(row=>inMonth(row,'outDutyDate')&&/vtc/i.test(row.dutyType||'')).length,list:{k:'requests',kind:'od',in:'month',duty:'vtc'}},
      {label:'On duty',value:od.filter(row=>inMonth(row,'outDutyDate')&&!/vtc/i.test(row.dutyType||'')).length,list:{k:'requests',kind:'od',in:'month',duty:'duty'}}]:[],{width:'third',empty:'Out duty could not be read just now.'}));
    out.push(lines(`Gate pass, ${monthWords(month)}`,requests.gate?[
      {label:'Passes',value:gate.filter(row=>inMonth(row,'passDate')).length,list:{k:'requests',kind:'gate',in:'month'}},{label:'Today',value:gate.filter(row=>isoDate(row.passDate)===today).length,list:{k:'requests',kind:'gate',in:'today'}},
      {label:'Waiting',value:gate.filter(row=>row.status==='PENDING').length,tone:gate.some(row=>row.status==='PENDING')?'warn':'',list:{k:'requests',kind:'gate',status:'PENDING'}},
      ...top(tally(gate.filter(row=>inMonth(row,'passDate')),row=>row.passType||'Type not named'),4).map(([label,value])=>({label,value,list:{k:'requests',kind:'gate',in:'month',pass:String(label).slice(0,120)}}))]:[],{width:'third',empty:'Gate passes could not be read just now.'}));
    out.push(lines('Comp off',requests.compOff?[
      {label:'Waiting',value:compOff.filter(row=>row.status==='PENDING').length,tone:compOff.some(row=>row.status==='PENDING')?'warn':'',list:{k:'compOffWaiting'}},
      {label:`Approved, off day in ${monthWords(month)}`,value:compOff.filter(row=>row.status==='APPROVED'&&monthOf(row.off||'')===month).length,tone:'good',list:{k:'compOff',status:'APPROVED',in:'month'}},
      {label:'Approved days in this month',value:sum(compOff.filter(row=>row.status==='APPROVED'&&monthOf(row.off||'')===month),row=>row.part),list:{k:'compOff',status:'APPROVED',in:'month'}},
      {label:'Rejected',value:compOff.filter(row=>row.status==='REJECTED').length,list:{k:'compOff',status:'REJECTED'}},{label:'Cancelled',value:compOff.filter(row=>row.status==='CANCELLED').length,list:{k:'compOff',status:'CANCELLED'}}]:[],{width:'third',empty:'Comp off could not be read just now.'}));
    const longest=waiting.filter(row=>['leaveRequests','outDutyRequests','gatePasses'].includes(row.kind)).sort((a,b)=>b.age-a.age).slice(0,15);
    out.push(table('Longest waiting requests',[['what','Request'],['employee','Employee'],['site','Site'],['asked','Asked on'],['step','Waiting at'],['age','Waiting']],longest.map(row=>({open:{k:'request',id:row.record_id},what:`${kindName(row.kind)} · ${row.code}`,
      employee:row.employee_name||row.name||'',site:ctx.siteName(row.site),asked:showTime(row.created_at),step:row.step,age:ageWords(row.age),tone:tone(row.age)})),{width:'wide',toneKey:'age',empty:'No request is waiting.'}));
    const holidays=await ctx.read('holidays',`SELECT name,data->>'date' AS day,COALESCE(data->>'siteId','') AS site,status FROM hr_records WHERE kind='holidays' AND status IN ('ACTIVE','PENDING') AND data->>'date'>=$1 ORDER BY 2 LIMIT 40`,[today]);
    const siteKeys=new Set(ctx.sites.flatMap(site=>[site.id,lower(site.code),lower(site.name)]));
    out.push(holidays?table('Holidays coming',[['day','Date'],['name','Holiday'],['site','For'],['state','State']],holidays.filter(row=>ctx.everything||!row.site||siteKeys.has(lower(row.site))||siteKeys.has(row.site))
      .map(row=>({day:showDay(isoDate(row.day)),name:row.name,site:row.site?ctx.base.sites.find(site=>site.id===row.site||lower(site.code)===lower(row.site))?.name||row.site:'All sites',state:row.status==='PENDING'?'Waiting for approval':'Approved',tone:row.status==='PENDING'?'warn':'good'})).slice(0,20),
      {width:'narrow',toneKey:'state',empty:'No holiday is entered from today on.'}):notRead('Holidays coming',{width:'narrow'}));
    if(ctx.everything){
      const allocations=await ctx.read('leave allocations',`SELECT status,COALESCE(data->>'__importDraft','') AS draft,count(*)::int AS n FROM hr_records WHERE kind='leaveAllocations' GROUP BY 1,2`);
      out.push(allocations?lines('Leave allocations, all sites',[{label:'In force',value:sum(allocations.filter(row=>row.status==='ACTIVE'&&row.draft!=='true'),row=>row.n),tone:'good',list:{k:'allocations',f:'active'}},
        {label:'Imported, still a draft (not counted in any balance)',value:sum(allocations.filter(row=>row.draft==='true'),row=>row.n),tone:allocations.some(row=>row.draft==='true'&&row.n)?'bad':'good',list:{k:'allocations',f:'imported'}},
        {label:'Other drafts',value:sum(allocations.filter(row=>row.status==='DRAFT'&&row.draft!=='true'),row=>row.n),list:{k:'allocations',f:'draft'}}],{note:'A leave balance is worked out for one person when their leave screen is opened; a total balance for everybody is not kept.'}):notRead('Leave allocations'));
    }
    return out;
  }

  // ---- Payroll (Pulse-II, as the person) --------------------------------------------------------------------------
  const HEADS=[['basic','Basic'],['otherAllowance','Other allowance'],['otherIncome','Other income'],['arrear','Arrear'],['gross','Gross'],['epf','PF'],['esic','ESI'],['pt','Professional tax'],['tds','TDS'],['mess','Mess'],
    ['salaryAdvance','Salary advance'],['loanAdvance','Loan / advance'],['otherDeduction','Other deduction'],['deductions','Total deductions'],['net','Net'],['exGratia','Ex gratia (OT days + PH worked)'],['toPay','To pay']];
  async function payrollTab(ctx){
    if(!(ctx.profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))return [missing('Payroll','Payroll Management is not assigned to your login, so the salary figures are not shown.')];
    const today=ctx.today,asked=String(ctx.params.get('month')||''),month=/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)?asked:monthsBack(monthOf(today),2)[0];
    const ask=(base,path,params)=>payrollRead(ctx.profile,base,path,params).then(value=>({value}),error=>({error:error.message}));
    const [status,tracker,exceptions,sheets]=await Promise.all([ask('payroll-dashboard','/api/payroll-dashboard/status',{month}),ask('payroll-dashboard','/api/salary/tracker',{month}),
      ask('payroll-dashboard','/api/payroll-dashboard/exceptions',{month}),ask('salary-processing','/api/salary',{month})]);
    const out=[],words=monthWords(month);
    const runs=(sheets.value?.runs||[]).filter(run=>run?.totals&&Object.keys(run.totals).length),money=key=>sum(runs,run=>run.totals[key]);
    const lines1=status.value?.sites||[];
    out.push(tiles([
      {label:`Sites, ${words}`,value:status.value?lines1.length:'—',note:status.value?`${lines1.filter(line=>line.rosterLocked).length} with the roster locked for salary`:status.error,list:{k:'paySites'}},
      {label:'Salary sheets saved',value:status.value?sum(lines1,line=>line.sheets):'—',note:`${lines1.filter(line=>line.sheets).length} sites have a sheet`,list:sheets.value?{k:'paySheets'}:{k:'paySites',f:'sheets'}},
      {label:'People on the salary master',value:status.value?sum(lines1,line=>line.people):'—',note:`${sum(lines1,line=>line.notOnMaster)} not ready on the master`,tone:sum(lines1,line=>line.notOnMaster)?'bad':'',list:{k:'paySites',f:'people'}},
      {label:'No bank account',value:status.value?sum(lines1,line=>line.noBank):'—',note:'on the salary master',tone:sum(lines1,line=>line.noBank)?'bad':'good',list:{k:'paySites',f:'noBank'}},
      {label:'To pay, saved sheets',value:sheets.value?rupees(money('toPay')):'—',note:sheets.value?`${sum(runs,run=>run.totals.employees)} people · ${runs.length} sheets`:sheets.error,list:{k:'paySheets'}},
      {label:'Gross / deductions',value:sheets.value?rupees(money('gross')):'—',note:sheets.value?`deductions ${rupees(money('deductions'))}`:'',list:{k:'paySheets'}},
    ]));
    if(status.value){
      const rows=lines1.map(line=>({site:line.site,locked:`${line.daysLocked} / ${line.daysWindow}`,waiting:line.daysWaiting,roster:line.roster,salary:line.salary,with:line.waitingWith,people:line.people,scheme:line.withScheme,
        notOnMaster:line.notOnMaster,noBank:line.noBank,tone:line.rosterLocked?'good':'warn',list:{k:'pay',list:'days',site:line.site},
        lists:Object.fromEntries([['locked','days'],['waiting','days'],['roster','roster'],['salary','sheets'],['with','sheets'],['people','people'],['scheme','with-scheme'],['notOnMaster','not-on-master'],['noBank','no-bank']].map(([key,list])=>[key,{k:'pay',list,site:line.site}]))}));
      const total=status.value.total;
      out.push(table(`Sr 1 · Salary status, site-wise · ${words}`,[['site','Site'],['locked','Days locked'],['waiting','Days waiting'],['roster','Roster'],['salary','Salary sheets'],['with','Waiting with'],['people','People',1],['scheme','With scheme',1],['notOnMaster','Not on master',1],['noBank','No bank',1]],rows,
        {toneKey:'roster',totalLists:{locked:{k:'paySites'},roster:{k:'paySites',f:'locked'},salary:{k:'paySites',f:'sheets'},people:{k:'paySites',f:'people'},scheme:{k:'paySites',f:'people'},notOnMaster:{k:'paySites',f:'notOnMaster'},noBank:{k:'paySites',f:'noBank'}},total:total?{site:total.site,locked:`${total.daysLocked} / ${total.daysWindow}`,waiting:total.daysWaiting,roster:total.roster,salary:total.salary,with:'',people:total.people,scheme:total.withScheme,notOnMaster:total.notOnMaster,noBank:total.noBank}:null,
         note:'Read live from Pulse-II, for the sites whose salary your Pulse-II login may see. Every figure of a site opens that site\'s own list.',empty:'Pulse-II gives your login no site for this month.',
         drill:[['days','Days'],['roster','Roster'],['sheets','Salary sheets'],['people','People'],['not-on-master','Not on master'],['no-bank','No bank']]}));
    }else out.push(missing('Sr 1 · Salary status, site-wise',status.error));
    if(tracker.value){
      const sites=tracker.value.sites||[];
      out.push(steps(`Sr 2 · Salary Tracker · where the sites stand, ${words}`,top(tally(sites,site=>site.standsAt?`${site.standsAt.sr} · ${site.standsAt.title}`:'All steps done'),8).map(([label,value])=>({label,value,tone:label==='All steps done'?'good':'warn',list:{k:'payTracker',stands:String(label).slice(0,120)}})),{width:'half'}));
      out.push(table('Sr 2 · Salary Tracker, site-wise',[['site','Site'],['stands','Stands at'],['with','Waiting with'],['stops','Stops'],['moved','Last movement']],sites.map(site=>({list:{k:'pay',list:'days',site:String(site.site).slice(0,120)},site:site.site,stands:site.standsAt?`Sr ${site.standsAt.sr} · ${site.standsAt.title}`:'All steps done',
        with:site.waitingWith||'',stops:Array.isArray(site.stops)?site.stops.length:number(site.stops),moved:showTime(site.lastMovementAt),tone:site.standsAt?'warn':'good'})),{width:'half',toneKey:'stands',empty:'The Salary Tracker gives your login no site.'}));
    }else out.push(missing('Sr 2 · Salary Tracker',tracker.error+' The Salary Tracker is for an MIS administrator, or the site\'s RHR or Director.'));
    if(exceptions.value){
      const groups=exceptions.value.groups||[];
      out.push(table(`Sr 3 · Exceptions, site-wise · ${words}`,[['site','Site'],...groups.map(group=>[group.key,group.label,1]),['all','All',1]],(exceptions.value.sites||[]).map(site=>({site:site.site,...Object.fromEntries(groups.map(group=>[group.key,number(site.counts?.[group.key])])),all:number(site.counts?.all),list:{k:'pay',list:'days',site:String(site.site).slice(0,120)},
          lists:Object.fromEntries([...groups.map(group=>group.key),'all'].map(key=>[key,{k:'pay',list:'days',site:String(site.site).slice(0,120)}]))})),
        {note:[(exceptions.value.standing||[]).join(' '),'A figure opens the days of that site; what was done differently is written against each day.'].filter(Boolean).join(' '),empty:'Nothing was done differently this month.'}));
    }else out.push(missing('Sr 3 · Exceptions',exceptions.error));
    if(sheets.value){
      const bySite=new Map();for(const run of runs){const list=bySite.get(run.site)||[];list.push(run);bySite.set(run.site,list);}
      const rows=[...bySite].map(([site,list])=>({site,sheets:list.map(run=>`${run.calcNo} ${run.schemeLabel||run.scheme} · ${run.stage||run.status}`).join('; '),people:sum(list,run=>run.totals.employees),gross:rupees(sum(list,run=>run.totals.gross)),
        deductions:rupees(sum(list,run=>run.totals.deductions)),net:rupees(sum(list,run=>run.totals.net)),exGratia:rupees(sum(list,run=>run.totals.exGratia)),toPay:rupees(sum(list,run=>run.totals.toPay)),
        each:sum(list,run=>run.totals.employees)?rupees(sum(list,run=>run.totals.toPay)/sum(list,run=>run.totals.employees)):'',list:{k:'pay',list:'sheets',site:String(site).slice(0,120)},
        lists:{sheets:{k:'pay',list:'sheets',site:String(site).slice(0,120)},people:{k:'pay',list:'people',site:String(site).slice(0,120)},...Object.fromEntries(['gross','deductions','net','exGratia','toPay','each'].map(key=>[key,{k:'paySheets',name:String(site).slice(0,120)}]))}}));
      out.push(table(`Saved salary sheets, site-wise · ${words}`,[['site','Site'],['sheets','Sheets'],['people','People',1],['gross','Gross',1],['deductions','Deductions',1],['net','Net',1],['exGratia','Ex gratia',1],['toPay','To pay',1],['each','Per person',1]],rows,
        {empty:'No salary sheet is saved for this month, or none your login may see with its amounts.',totalLists:Object.fromEntries(['sheets','people','gross','deductions','net','exGratia','toPay'].map(key=>[key,{k:'paySheets'}])),total:rows.length>1?{site:`All ${rows.length} sites`,sheets:`${runs.length} sheets`,people:sum(runs,run=>run.totals.employees),gross:rupees(money('gross')),deductions:rupees(money('deductions')),
          net:rupees(money('net')),exGratia:rupees(money('exGratia')),toPay:rupees(money('toPay')),each:''}:null}));
      out.push(lines(`Heads of the saved sheets, ${words}`,HEADS.map(([key,label])=>({label,value:rupees(money(key)),list:{k:'paySheets',head:key}})),{width:'half',note:'Summed over the saved sheets your login may see. Overtime has no rupee head of its own: it is inside ex gratia.'}));
    }else out.push(missing('Saved salary sheets',sheets.error));
    const loans=await ctx.read('loans',`SELECT l.site_id::text AS site_id,count(*)::int AS n,sum(l.amount)::float AS given,COALESCE(sum(r.recovered),0)::float AS recovered FROM hr_loans l
      LEFT JOIN (SELECT loan_id,sum(amount) AS recovered FROM hr_loan_recoveries WHERE removed_at IS NULL GROUP BY 1) r ON r.loan_id=l.id WHERE l.cancelled_at IS NULL AND l.approval_status='APPROVED' GROUP BY 1`);
    const training=await ctx.read('paid training',`SELECT site_id::text AS site_id,count(*)::int AS n,COALESCE(sum(amount),0)::float AS amount FROM hr_paid_trainings WHERE cancelled_at IS NULL AND from_date<$2::date AND to_date>=$1::date GROUP BY 1`,[month+'-01',nextMonth(month)+'-01']);
    const increments=await ctx.read('increments',`SELECT site_id::text AS site_id,status,count(*)::int AS n FROM hr_salary_increments GROUP BY 1,2`);
    const scoped=rows=>(rows||[]).filter(row=>ctx.inScope(row.site_id||''));
    out.push(lines('Kept in HR Pulse',[
      {label:'Loans and advances running',value:loans?sum(scoped(loans),row=>row.n):'—',list:{k:'loans'}},{label:'Given in all',value:loans?rupees(sum(scoped(loans),row=>row.given)):'—',list:{k:'loans'}},
      {label:'Recovered so far',value:loans?rupees(sum(scoped(loans),row=>row.recovered)):'—',tone:'good',list:{k:'loans'}},{label:'Still to recover',value:loans?rupees(sum(scoped(loans),row=>row.given-row.recovered)):'—',tone:'warn',list:{k:'loans'}},
      {label:`Paid training in ${words}`,value:training?`${sum(scoped(training),row=>row.n)} · ${rupees(sum(scoped(training),row=>row.amount))}`:'—',list:training&&sum(scoped(training),row=>row.n)?{k:'training'}:undefined},
      ...(increments?top(tally(scoped(increments).flatMap(row=>Array(row.n).fill(row.status)),status=>status),5).map(([label,value])=>({label:`Salary increments · ${String(label).toLowerCase()}`,value,list:{k:'increments',status:String(label).slice(0,120)}})):[]),
    ],{width:'half',note:'Loans: the amounts given less the recoveries entered, for loans not cancelled. Salary on hold is on Payroll Management › Salary Hold; Pulse-II gives its ledger one site and scheme at a time.'}));
    return out;
  }

  // ---- Approvals -------------------------------------------------------------------------------------------------
  async function approvalsTab(ctx){
    const requests=await ctx.requests(),{month}=ctx;
    if(!requests.waiting)return [notRead('Approvals')];
    const waiting=waitingOf(ctx,requests),me=lower(ctx.profile.actor);
    const decided=(requests.decided||[]).filter(row=>ctx.inScope(ctx.siteOf(row.site_id,row.employee_id))&&monthOf(istDay(new Date(row.updated_at).getTime()))===month);
    const took=decided.map(row=>(new Date(row.updated_at)-new Date(row.created_at))/86_400_000);
    const compOff=(requests.compOff||[]).filter(row=>row.status==='PENDING'&&ctx.inScope(row.site_id||''));
    const out=[tiles([
      {label:'Waiting in all',value:waiting.length,note:`${new Set(waiting.map(row=>row.kind)).size} kinds of request`,list:{k:'waiting'}},
      {label:'Older than 3 days',value:waiting.filter(row=>row.age>3).length,note:`${waiting.filter(row=>row.age>7).length} older than a week`,tone:waiting.some(row=>row.age>3)?'bad':'good',list:{k:'waiting',age:'old'}},
      {label:`Approved, ${monthWords(month)}`,value:decided.filter(row=>row.state==='APPROVED').length,note:decided.length?`${Math.round(decided.filter(row=>row.state==='APPROVED').length/decided.length*100)}% of those decided`:'',tone:'good',list:{k:'decided',state:'APPROVED'}},
      {label:`Rejected, ${monthWords(month)}`,value:decided.filter(row=>row.state==='REJECTED').length,note:'sent back or refused',list:{k:'decided',state:'REJECTED'}},
      {label:'Usual time to decide',value:took.length?`${(sum(took,one=>one)/took.length).toFixed(1)} days`:'—',note:'from sending to the final decision',list:took.length?{k:'decided'}:undefined},
      {label:'Waiting with me',value:waiting.filter(row=>row.approvers.map(lower).includes(me)).length,note:'at a step where I am an approver',list:{k:'waiting',approver:me}},
    ])];
    const kinds=[...new Set(waiting.map(row=>row.kind))].sort((a,b)=>kindName(a).localeCompare(kindName(b)));
    const rows=kinds.map(kind=>{const here=waiting.filter(row=>row.kind===kind),done=decided.filter(row=>row.kind===kind),oldest=Math.max(...here.map(row=>row.age));
      return {kind:kindName(kind),today:here.filter(row=>row.age===0).length,few:here.filter(row=>row.age>=1&&row.age<=3).length,week:here.filter(row=>row.age>=4&&row.age<=7).length,more:here.filter(row=>row.age>7).length,total:here.length,
        oldest:ageWords(oldest),step:top(tally(here,row=>row.step||'Step not named'),1)[0]?.[0]||'',approved:done.filter(row=>row.state==='APPROVED').length,tone:tone(oldest),list:{k:'waiting',kind:kindName(kind)},
        lists:{today:{k:'waiting',kind:kindName(kind),age:'d0'},few:{k:'waiting',kind:kindName(kind),age:'d3'},week:{k:'waiting',kind:kindName(kind),age:'d7'},more:{k:'waiting',kind:kindName(kind),age:'d8'},total:{k:'waiting',kind:kindName(kind)},oldest:{k:'waiting',kind:kindName(kind)},step:{k:'waiting',kind:kindName(kind)},approved:{k:'decided',state:'APPROVED',kind:kindName(kind)}}};});
    out.push(table('Waiting, by type and age',[['kind','Type'],['today','Today',1],['few','1 to 3 days',1],['week','4 to 7 days',1],['more','Over 7 days',1],['total','Total',1],['oldest','Oldest'],['step','Mostly at'],['approved',`Approved, ${monthWords(month)}`,1]],rows,
      {toneKey:'oldest',empty:'No approval is waiting.',totalLists:{today:{k:'waiting',age:'d0'},few:{k:'waiting',age:'d3'},week:{k:'waiting',age:'d7'},more:{k:'waiting',age:'d8'},total:{k:'waiting'},approved:{k:'decided',state:'APPROVED'}},total:rows.length>1?{kind:'All types',...Object.fromEntries(['today','few','week','more','total','approved'].map(key=>[key,sum(rows,row=>row[key])])),oldest:'',step:''}:null,
       note:'Comp off and attendance rectification are decided in one step of their own and are counted on the Leave & Requests and Attendance tabs.'}));
    const holders=new Map();
    for(const row of waiting)for(const approver of row.approvers.length?row.approvers:['(no approver named)']){const one=holders.get(approver)||{rows:[]};one.rows.push(row);holders.set(approver,one);}
    const linked=await ctx.read('telegram accounts','SELECT lower(actor) AS actor FROM hr_telegram_accounts'),hasTelegram=linked?new Set(linked.map(row=>row.actor)):null;
    out.push(table('Waiting with whom',[['who','Login'],['leave','Leave',1],['od','OD',1],['employee','New employee',1],['other','Other',1],['total','Total',1],['oldest','Oldest'],['telegram','Telegram']],[...holders].map(([who,{rows:mine}])=>({who,
      leave:mine.filter(row=>row.kind==='leaveRequests').length,od:mine.filter(row=>row.kind==='outDutyRequests').length,employee:mine.filter(row=>row.kind==='employees').length,
      other:mine.filter(row=>!['leaveRequests','outDutyRequests','employees'].includes(row.kind)).length,total:mine.length,oldest:ageWords(Math.max(...mine.map(row=>row.age))),tone:tone(Math.max(...mine.map(row=>row.age))),
      telegram:hasTelegram?hasTelegram.has(lower(who))?'Linked':'Not linked':'',list:{k:'waiting',approver:lower(who)},
      lists:{leave:{k:'waiting',approver:lower(who),kind:'Leave'},od:{k:'waiting',approver:lower(who),kind:'Out duty (OD)'},employee:{k:'waiting',approver:lower(who),kind:'New employee'},other:{k:'waiting',approver:lower(who),kind:'other'},total:{k:'waiting',approver:lower(who)},oldest:{k:'waiting',approver:lower(who)}}})).sort((a,b)=>b.total-a.total).slice(0,40),
      {width:'wide',toneKey:'oldest',empty:'Nobody holds a waiting approval.',note:'Where a step can be approved by any one of several logins, the request is counted for each of them.'}));
    out.push(steps('Waiting, by step',top(tally(waiting,row=>row.step||'Step not named'),8).map(([label,value])=>({label,value,tone:'warn',list:{k:'waiting',step:label}})),{width:'narrow',empty:'No approval is waiting.'}));
    const days=Array.from({length:14},(_,index)=>addDays(ctx.today,index-13));
    const decidedAll=(requests.decided||[]).filter(row=>ctx.inScope(ctx.siteOf(row.site_id,row.employee_id)));
    out.push(bars('Decided each day, last 14 days',days.map(day=>({label:day.slice(8,10),value:decidedAll.filter(row=>istDay(new Date(row.updated_at).getTime())===day).length,list:{k:'decided',day}})),{width:'half',note:'Approved or rejected at the final step.'}));
    const hierarchies=await ctx.read('telegram hierarchies',"SELECT site_id::text AS site_id,COALESCE(data->>'enabled','') AS enabled FROM hr_telegram_hierarchies");
    const noFlow=hierarchies?ctx.sites.filter(site=>!hierarchies.some(row=>row.site_id===site.id&&row.enabled!=='false')):[];
    const unlinked=hasTelegram?[...holders.keys()].filter(who=>!who.startsWith('(')&&!hasTelegram.has(lower(who))):[];
    out.push(lines('Gaps to close',[
      {label:'Sites with no leave approval flow switched on',value:hierarchies?noFlow.length:'—',tone:noFlow.length?'bad':'good',note:noFlow.slice(0,6).map(site=>site.name).join(', '),list:{k:'sites',f:'noFlow'}},
      {label:'Approvers holding requests with no Telegram linked',value:hasTelegram?unlinked.length:'—',tone:unlinked.length?'warn':'good',note:unlinked.slice(0,6).join(', '),list:{k:'approvers',f:'noTelegram'}},
      {label:'Requests with no approver named at their step',value:waiting.filter(row=>!row.approvers.length).length,tone:waiting.some(row=>!row.approvers.length)?'bad':'good',list:{k:'waiting',approver:'(none)'}},
      {label:'Active employees with no reporting manager',value:ctx.active.filter(person=>!person.manager).length,tone:'warn',list:{k:'people',f:'noManager'}},
      {label:'Comp off requests waiting',value:compOff.length,list:{k:'compOffWaiting'}},
    ],{width:'half'}));
    return out;
  }

  // ---- Documents -------------------------------------------------------------------------------------------------
  async function documentsTab(ctx){
    const {active,today}=ctx,docs=documentsDue(ctx),count=(key,state,siteId)=>docs.filter(one=>one.key===key&&one.state===state&&(!siteId||one.person.siteId===siteId)).length;
    const drivers=active.filter(person=>person.group==='Drivers'||person.group==='Operators');
    const out=[tiles([
      {label:'Licences expired',value:count('dl','expired'),note:'active employees',tone:count('dl','expired')?'bad':'good',list:{k:'docs',doc:'dl',state:'expired'}},
      {label:'Licences due in 30 days',value:count('dl','30'),note:'renew now',tone:count('dl','30')?'warn':'good',list:{k:'docs',doc:'dl',state:'30'}},
      {label:'VT certificate',value:count('vtc','expired')+count('vtc','30'),note:`expired ${count('vtc','expired')} · 30 days ${count('vtc','30')}`,tone:count('vtc','expired')?'bad':'',list:{k:'docs',doc:'vtc',state:'soon'}},
      {label:'Medical fitness',value:count('med','expired')+count('med','30'),note:`expired ${count('med','expired')} · 30 days ${count('med','30')}`,tone:count('med','expired')?'bad':'',list:{k:'docs',doc:'med',state:'soon'}},
      {label:'UAN missing',value:active.filter(person=>!person.uan).length,note:'active employees',tone:'warn',list:{k:'people',f:'noUan'}},
      {label:'Bank account missing',value:active.filter(person=>!person.bank).length,note:'active employees',tone:'warn',list:{k:'people',f:'noBank'}},
    ])];
    const rows=ctx.sites.map(site=>({site:site.name,dlX:count('dl','expired',site.id),dl30:count('dl','30',site.id),dl90:count('dl','90',site.id),vtcX:count('vtc','expired',site.id),vtc30:count('vtc','30',site.id),
      medX:count('med','expired',site.id),med30:count('med','30',site.id),all:DOCUMENTS.reduce((total,[key])=>total+count(key,'expired',site.id)+count(key,'30',site.id),0),list:{k:'docs',state:'soon',site:site.id},
      lists:{dlX:{k:'docs',doc:'dl',state:'expired',site:site.id},dl30:{k:'docs',doc:'dl',state:'30',site:site.id},dl90:{k:'docs',doc:'dl',state:'90',site:site.id},vtcX:{k:'docs',doc:'vtc',state:'expired',site:site.id},vtc30:{k:'docs',doc:'vtc',state:'30',site:site.id},
        medX:{k:'docs',doc:'med',state:'expired',site:site.id},med30:{k:'docs',doc:'med',state:'30',site:site.id},all:{k:'docs',state:'soon',site:site.id}}})).filter(row=>row.all||row.dl90);
    const columns=[['dlX','Licence expired'],['dl30','Licence 30 days'],['dl90','Licence 90 days'],['vtcX','VTC expired'],['vtc30','VTC 30 days'],['medX','Medical expired'],['med30','Medical 30 days'],['all','To act on']];
    out.push(table('Expiring documents, site-wise',[['site','Site'],...columns.map(([key,label])=>[key,label,1])],rows,{empty:'No document on record expires in the next 90 days.',
      totalLists:{dlX:{k:'docs',doc:'dl',state:'expired'},dl30:{k:'docs',doc:'dl',state:'30'},dl90:{k:'docs',doc:'dl',state:'90'},vtcX:{k:'docs',doc:'vtc',state:'expired'},vtc30:{k:'docs',doc:'vtc',state:'30'},medX:{k:'docs',doc:'med',state:'expired'},med30:{k:'docs',doc:'med',state:'30'},all:{k:'docs',state:'soon'}},
      total:rows.length>1?{site:`All ${rows.length} sites`,...Object.fromEntries(columns.map(([key])=>[key,sum(rows,row=>row[key])]))}:null,note:'Active employees only. Every figure opens its own list.'}));
    const first=docs.filter(one=>one.state==='expired'||one.state==='30').sort((a,b)=>a.day.localeCompare(b.day)).slice(0,25);
    out.push(table('Due first',[['employee','Employee'],['site','Site'],['document','Document'],['day','Valid till'],['state','State']],first.map(one=>{const gap=daysBetween(today,one.day);
      return {open:{k:'person',id:one.person.id},employee:`${one.person.code} · ${one.person.name}`,site:one.person.site,document:one.label,day:showDay(one.day),state:gap<0?`Expired ${ageWords(-gap)} ago`:gap===0?'Expires today':`${ageWords(gap)} left`,tone:gap<0?'bad':'warn'};}),
      {width:'wide',toneKey:'state',empty:'Nothing is expired or due in 30 days.'}));
    out.push(lines('How many have a date on record',DOCUMENTS.map(([key,label,field])=>{const pool=key==='med'?active:drivers,have=pool.filter(person=>person[field]).length;
      return {label:`${label} · ${key==='med'?'all active':'drivers and operators'}`,value:`${have} of ${pool.length}`,tone:have<pool.length?'warn':'good',list:{k:'people',f:'no:'+field,group:key==='med'?'':'driving'}};}),
      {width:'narrow',note:'A person with no date on record cannot be warned about. The driving licence is kept as one "valid up to" date; separate TR and NT dates are not kept on the employee.'}));
    out.push(lines('Statutory and identity details missing',MISSING_DETAILS.filter(([key])=>['noUan','noEsic','noAadhaar','noPan','noBank','noNominee','noDob'].includes(key)).map(([key,label,test])=>{const value=active.filter(test).length;return {label,value,tone:value?'warn':'good',list:{k:'people',f:key}};}),{width:'half'}));
    out.push(notKept('Uploaded documents, police verification and letters','HR Pulse keeps uploaded files only for employees who joined through the joining form, and counting them means opening every file, which is too slow for this page. Police verification is only a file in that checklist. Appointment, confirmation, warning and relieving letters are not kept as records.',{width:'half'}));
    return out;
  }

  // ---- Hiring & Training -----------------------------------------------------------------------------------------
  async function hiringTab(ctx){
    const {month,today}=ctx,from=month+'-01',until=nextMonth(month)+'-01';
    const trials=await ctx.read('trial forms',TRIALS_SQL,[from]);
    const siteKeys=new Set(ctx.sites.flatMap(site=>[lower(site.code),lower(site.name)]));
    const mine=(trials||[]).filter(row=>ctx.everything||siteKeys.has(lower(row.site))),open=mine.filter(row=>row.status==='ACTIVE'&&!['CLEARED','REJECTED'].includes(row.stage||''));
    const inMonth=mine.filter(row=>{const day=istDay(new Date(row.created_at).getTime());return day>=from&&day<until;});
    const training=await ctx.read('paid training',`SELECT site_id::text AS site_id,training_type,count(*)::int AS n,COALESCE(sum(days),0)::float AS days,COALESCE(sum(amount),0)::float AS amount
      FROM hr_paid_trainings WHERE cancelled_at IS NULL AND from_date<$2::date AND to_date>=$1::date GROUP BY 1,2`,[from,until]);
    const trained=(training||[]).filter(row=>ctx.inScope(row.site_id||''));
    const kinds=Object.keys(managementModules);
    const generic=await ctx.read('module entries',`SELECT kind,COALESCE(data->>'siteId','') AS site_id,count(*)::int AS n FROM hr_records WHERE kind=ANY($1::text[]) AND status<>'INACTIVE' GROUP BY 1,2`,[kinds]);
    const entries=kind=>sum((generic||[]).filter(row=>row.kind===kind&&ctx.inScope(row.site_id)),row=>row.n);
    const requests=await ctx.requests(),joining=waitingOf(ctx,requests).filter(row=>row.kind==='employees');
    const out=[tiles([
      {label:`Trials started, ${monthWords(month)}`,value:trials?inMonth.length:'—',note:'trial forms made in the month',list:{k:'trials',f:'month'}},
      {label:'Passed',value:inMonth.filter(row=>row.result==='PASS').length,note:inMonth.length?`${Math.round(inMonth.filter(row=>row.result==='PASS').length/inMonth.length*100)}% of the month's trials`:'',tone:'good',list:{k:'trials',f:'month',result:'PASS'}},
      {label:'Failed',value:inMonth.filter(row=>row.result==='FAIL').length,note:'result FAIL',list:{k:'trials',f:'month',result:'FAIL'}},
      {label:'Trials in progress',value:open.length,note:'not yet cleared or rejected',tone:open.length?'warn':'',list:{k:'trials',f:'open'}},
      {label:'Joining forms waiting',value:requests.waiting?joining.length:'—',note:'sent, waiting for approval',list:{k:'waiting',kind:'New employee'}},
      {label:`Paid training, ${monthWords(month)}`,value:training?sum(trained,row=>row.n):'—',note:training?`${sum(trained,row=>row.days)} days · ${rupees(sum(trained,row=>row.amount))}`:'',list:{k:'training'}},
    ])];
    if(trials){
      out.push(steps('Trial forms, by stage',TRIAL_STAGES.map(([key,label])=>({label,value:mine.filter(row=>(row.stage||'PART1')===key).length,tone:key==='CLEARED'?'good':key==='REJECTED'?'bad':'warn',list:{k:'trials',stage:key}})),{width:'half',note:'Trial forms of the last four months, and every older one still open.'}));
      out.push(steps('Open trials are waiting with',top(tally(open,row=>TRIAL_ROLES[row.role]||'Not named'),6).map(([label,value])=>({label,value,tone:'warn',list:{k:'trials',f:'open',role:label}})),{width:'half',empty:'No trial is open.'}));
      const sites=[...new Set(inMonth.map(row=>row.site||'Site not written'))].sort();
      out.push(table(`Trials, site-wise · ${monthWords(month)}`,[['site','Site'],['trials','Trials',1],['passed','Passed',1],['failed','Failed',1],['waiting','Result awaited',1],['rate','Pass %',1]],sites.map(site=>{const here=inMonth.filter(row=>(row.site||'Site not written')===site),passed=here.filter(row=>row.result==='PASS').length;
        const name=String(site).slice(0,120);
        return {site,trials:here.length,passed,failed:here.filter(row=>row.result==='FAIL').length,waiting:here.filter(row=>!row.result).length,rate:here.length?Math.round(passed/here.length*100)+'%':'',list:{k:'trials',f:'month',name},
          lists:{trials:{k:'trials',f:'month',name},passed:{k:'trials',f:'month',name,result:'PASS'},failed:{k:'trials',f:'month',name,result:'FAIL'},waiting:{k:'trials',f:'month',name,result:'none'},rate:{k:'trials',f:'month',name}}};}),{width:'half',empty:'No trial form was made in this month.'}));
      out.push(meter(`Post applied for, ${monthWords(month)}`,top(tally(inMonth,row=>row.post||'Not written'),8).map(([label,value])=>({label,value,list:{k:'trials',f:'month',post:String(label).slice(0,120)}})),{width:'half',empty:'No trial form was made in this month.'}));
    }else out.push(notRead('Trial forms'));
    out.push(training?table(`Paid training, ${monthWords(month)}`,[['type','Type'],['people','People',1],['days','Days',1],['amount','Amount',1]],top(tally(trained.flatMap(row=>Array(row.n).fill(row.training_type)),type=>type),8).map(([type,people])=>({list:{k:'training',type:String(type).slice(0,120)},lists:Object.fromEntries(['people','days','amount'].map(key=>[key,{k:'training',type:String(type).slice(0,120)}])),type,people,
      days:sum(trained.filter(row=>row.training_type===type),row=>row.days),amount:rupees(sum(trained.filter(row=>row.training_type===type),row=>row.amount))})),{width:'half',empty:'No paid training runs in this month.'}):notRead('Paid training',{width:'half'}));
    const out2=requests.od?(requests.od||[]).filter(row=>/vtc/i.test(row.dutyType||'')&&monthOf(isoDate(row.outDutyDate))===month&&ctx.inScope(ctx.siteOf(row.siteId,row.employeeId))):[];
    const vtcDue=ctx.active.filter(person=>['expired','30'].includes(due(person.vtcTill,today))).length;
    out.push(lines('VT certificate',[{label:`VTC training sent on OD, ${monthWords(month)}`,value:out2.length,list:{k:'requests',kind:'od',in:'month',duty:'vtc'}},{label:'VT certificate expired or due in 30 days',value:vtcDue,tone:vtcDue?'warn':'good',list:{k:'docs',doc:'vtc',state:'soon'}},
      {label:'Drivers and operators with no VTC date on record',value:ctx.active.filter(person=>(person.group==='Drivers'||person.group==='Operators')&&!person.vtcTill).length,tone:'warn',list:{k:'people',f:'no:vtcTill',group:'driving'}}],{width:'half'}));
    const MODULE_GROUPS=[['Recruitment',['manpowerRequisitions','jobPostings','applicants','interviewSchedules','offerLetters','joiningFormalities']],['Training',['trainingSessions','trainingRequests','trainingRecords','safetyTraining','skillAssessments']],
      ['Performance',['performanceIndicators','employeeGoals','employeeAppraisals','annualReviews','promotionRecommendations']]];
    for(const [title,list] of MODULE_GROUPS)out.push(generic?lines(`${title} entries`,list.filter(kind=>kinds.includes(kind)).map(kind=>({label:managementModules[kind]?.label||managementModules[kind]?.title||kind.replace(/([A-Z])/g,' $1').replace(/^./,letter=>letter.toUpperCase()),value:entries(kind),list:{k:'entries',kind}})),
      {width:'third',note:'Counted from the entries saved on these screens; nothing here until the screens are used.'}):notRead(`${title} entries`,{width:'third'}));
    out.push(notKept('Attendance rating of everybody','A person\'s attendance rating is worked out when their attendance is opened; a rating for everybody is not kept, so it cannot be counted here.'));
    return out;
  }

  // ---- Mess & Assets ---------------------------------------------------------------------------------------------
  async function messAssetsTab(ctx){
    const mess=await ctx.read('mess master','SELECT sites,updated_by,updated_at FROM hr_mess_master WHERE id=1');
    const assets=await ctx.read('assets',`SELECT a.site_id::text AS site_id,c.name AS category,a.status,count(*)::int AS n FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id GROUP BY 1,2,3`);
    const withLeft=await ctx.read('assets with left employees',`SELECT a.site_id::text AS site_id,count(*)::int AS n FROM hr_asset_register a JOIN hr_records e ON e.id=a.employee_id WHERE a.status='Assigned' AND e.status='INACTIVE' GROUP BY 1`);
    const mine=(assets||[]).filter(row=>ctx.inScope(row.site_id)),status=name=>sum(mine.filter(row=>row.status===name),row=>row.n);
    const siteNames=new Set(ctx.sites.map(site=>lower(site.name)));
    const messSites=(Array.isArray(mess?.[0]?.sites)?mess[0].sites:[]).filter(site=>ctx.everything||siteNames.has(lower(site.site)));
    const out=[tiles([
      {label:'Sites on the Mess Master',value:mess?messSites.length:'—',note:mess?.[0]?`saved ${showTime(mess[0].updated_at)} by ${mess[0].updated_by||''}`:'not saved yet',list:{k:'mess'}},
      {label:'Sites with no mess rate',value:mess?messSites.filter(site=>!(site.rules||[]).some(rule=>number(rule.rate)>0)).length:'—',note:'food deduction comes to ₹ 0 there',tone:messSites.some(site=>!(site.rules||[]).some(rule=>number(rule.rate)>0))?'bad':'good',list:{k:'mess',f:'noRate'}},
      {label:'Assets on the register',value:assets?sum(mine,row=>row.n):'—',note:`${new Set(mine.map(row=>row.category)).size} categories`,list:{k:'assets'}},
      {label:'Assigned',value:assets?status('Assigned'):'—',note:`${status('Available')} available`,list:{k:'assets',status:'Assigned'}},
      {label:'Under repair / lost',value:assets?`${status('Under Repair')} / ${status('Lost')}`:'—',note:`${status('Disposed')} disposed`,tone:status('Lost')?'warn':'',list:status('Under Repair')+status('Lost')?{k:'assets',status:'repairLost'}:undefined},
      {label:'With employees who left',value:withLeft?sum(withLeft.filter(row=>ctx.inScope(row.site_id)),row=>row.n):'—',note:'still marked Assigned',tone:withLeft&&sum(withLeft.filter(row=>ctx.inScope(row.site_id)),row=>row.n)?'bad':'good',list:{k:'assets',f:'left'}},
    ])];
    out.push(mess?table('Mess Master, site-wise',[['site','Site'],['company','Company'],['rules','Rate lines',1],['rates','Rates']],messSites.map(site=>({list:{k:'mess',name:String(site.site).slice(0,120)},site:site.site,company:site.company||'',rules:(site.rules||[]).length,
      rates:(site.rules||[]).map(rule=>`${rule.category||''} ${rule.duty||''}${rule.designation?' '+rule.designation:''}: ₹ ${number(rule.rate)} / ${rule.per||'day'}`).join(' · ')||'No rate set',tone:(site.rules||[]).some(rule=>number(rule.rate)>0)?'good':'bad'})),
      {toneKey:'rates',empty:'The Mess Master has not been saved yet.',note:'The mess deduction of a month is worked out in the salary sheet (Payroll tab, head "Mess").'}):notRead('Mess Master'));
    if(assets){
      const STATES=['Available','Assigned','Under Repair','Lost','Disposed'],categories=[...new Set(mine.map(row=>row.category))].sort();
      const rows=categories.map(category=>({category,...Object.fromEntries(STATES.map(state=>[state,sum(mine.filter(row=>row.category===category&&row.status===state),row=>row.n)])),total:sum(mine.filter(row=>row.category===category),row=>row.n),
        list:{k:'assets',category:String(category).slice(0,120)},lists:{...Object.fromEntries(STATES.map(state=>[state,{k:'assets',category:String(category).slice(0,120),status:state}])),total:{k:'assets',category:String(category).slice(0,120)}}}));
      out.push(table('Assets, by category',[['category','Category'],...STATES.map(state=>[state,state,1]),['total','Total',1]],rows,{width:'wide',empty:'No asset is on the register for your sites.',totalLists:{...Object.fromEntries(STATES.map(state=>[state,{k:'assets',status:state}])),total:{k:'assets'}},
        total:rows.length>1?{category:'All categories',...Object.fromEntries([...STATES,'total'].map(key=>[key,sum(rows,row=>row[key])]))}:null}));
      out.push(meter('Assets, by site',top(tally(mine.flatMap(row=>Array(row.n).fill(row.site_id)),site=>site),12).map(([siteId,value])=>({label:ctx.siteName(siteId),value,list:{k:'assets',site:siteId}})),{width:'narrow',empty:'No asset is on the register.'}));
    }else out.push(notRead('Assets'));
    return out;
  }

  // ---- System ----------------------------------------------------------------------------------------------------
  async function systemTab(ctx){
    if(!isAllSiteAdmin(ctx.profile))return [missing('System','This tab is for a login that has every site at Admin level.')];
    const {today,month}=ctx,dayStart=`($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`;
    const acts=await ctx.read('audit today',`SELECT action,kind,count(*)::int AS n FROM hr_audit WHERE created_at>=${dayStart} GROUP BY 1,2`,[today]);
    const who=await ctx.read('audit people',`SELECT actor,count(*)::int AS n,max(created_at) AS last FROM hr_audit WHERE created_at>=${dayStart} GROUP BY 1 ORDER BY 2 DESC LIMIT 15`,[today]);
    const last=await ctx.read('audit last','SELECT actor,action,kind,created_at FROM hr_audit ORDER BY id DESC LIMIT 40');
    const SENSITIVE=[['BANK_IMPORT','Bank details imported'],['EMPLOYEE_DELETED','Employees deleted permanently (owner\'s OTP)'],['PERMANENT_DELETE','Records deleted for good'],['REMOVE','Employee Master lines removed'],['REMOVE_ALL','Employee Master cleared'],['DEACTIVATE','Records made inactive'],
      ['UNLOCK_DAT_ATTENDANCE','Attendance days unlocked'],['DELETE_DAT_IMPORT','Imported .DAT files deleted'],['EXCEL_UPDATE','Employee Master updated from Excel'],['SET_MESS_MASTER','Mess Master saved'],['CONFIGURE_HIERARCHY','Approval hierarchy changed'],['FORECLOSE','Loans foreclosed']];
    const sensitive=await ctx.read('audit month',`SELECT action,count(*)::int AS n FROM hr_audit WHERE created_at>=${dayStart} AND action=ANY($2::text[]) GROUP BY 1`,[month+'-01',SENSITIVE.map(([action])=>action)]);
    const logins=await ctx.read('logins',`SELECT count(*)::int AS n,count(*) FILTER (WHERE seen_at>=now()-interval '3 minutes')::int AS live,count(*) FILTER (WHERE seen_at>=${dayStart})::int AS today,
      count(*) FILTER (WHERE seen_at<now()-interval '30 days')::int AS old FROM hr_working_now`,[today]);
    const outbox=await ctx.read('telegram outbox',`SELECT state,count(*)::int AS n FROM hr_telegram_outbox WHERE id>(SELECT COALESCE(max(id),0)-5000 FROM hr_telegram_outbox) GROUP BY 1`);
    const accounts=await ctx.read('telegram accounts','SELECT count(*)::int AS n FROM hr_telegram_accounts');
    const attendance=await ctx.attendance(),machines=attendance.machines||[];
    const filesToday=machines.filter(machine=>machine.imported_at&&istDay(new Date(machine.imported_at).getTime())===today).length;
    const out=[tiles([
      {label:'Working now',value:logins?logins[0]?.live||0:'—',note:'HR Pulse logins, last 3 minutes',list:{k:'logins',f:'live'}},
      {label:'Logins today',value:logins?logins[0]?.today||0:'—',note:`${logins?.[0]?.n||0} logins have ever opened HR Pulse`,list:{k:'logins',f:'today'}},
      {label:'Changes today',value:acts?sum(acts,row=>row.n):'—',note:'entries in the audit record',list:{k:'audit'}},
      {label:'Machines with a file today',value:attendance.machines?`${filesToday} / ${machines.filter(machine=>machine.active!==false).length}`:'—',note:'.DAT files imported today',tone:filesToday<machines.filter(machine=>machine.active!==false).length?'warn':'good',list:{k:'machines'}},
      {label:'Telegram messages waiting',value:outbox?sum(outbox.filter(row=>row.state==='PENDING'),row=>row.n):'—',note:`${sum((outbox||[]).filter(row=>/FAIL|ERROR|DEAD/i.test(row.state)),row=>row.n)} failed, of the last 5,000`,tone:outbox&&outbox.some(row=>/FAIL|ERROR|DEAD/i.test(row.state))?'warn':'good',list:outbox&&sum(outbox.filter(row=>row.state==='PENDING'),row=>row.n)?{k:'outbox',state:'PENDING'}:{k:'outbox'}},
      {label:'Telegram accounts linked',value:accounts?accounts[0]?.n||0:'—',note:'logins that get approvals on Telegram',list:{k:'telegramAccounts'}},
    ])];
    out.push(last?table('What was done last',[['at','When'],['who','Who'],['what','What'],['where','On']],last.map(row=>({list:{k:'audit',actor:lower(row.actor).slice(0,120)},lists:{who:{k:'audit',actor:lower(row.actor).slice(0,120)},what:{k:'audit',action:String(row.action||'').slice(0,120)}},at:showTime(row.created_at),who:row.actor,what:String(row.action||'').replace(/_/g,' ').toLowerCase(),where:kindName(row.kind)})),{width:'wide',note:'The last 40 entries of the audit record, every site. A click on a login or on what was done lists today\'s changes of that kind.'}):notRead('What was done last',{width:'wide'}));
    out.push(who?table('Most active today',[['who','Login'],['n','Changes',1],['last','Last at']],who.map(row=>({who:row.actor,n:row.n,last:showTime(row.last),list:{k:'audit',actor:lower(row.actor).slice(0,120)},lists:{n:{k:'audit',actor:lower(row.actor).slice(0,120)}}})),{width:'narrow',empty:'Nothing has been changed today.'}):notRead('Most active today',{width:'narrow'}));
    out.push(sensitive?lines(`Sensitive changes, ${monthWords(month)}`,SENSITIVE.map(([action,label])=>{const value=sum(sensitive.filter(row=>row.action===action),row=>row.n);return {label,value,tone:value&&['PERMANENT_DELETE','REMOVE_ALL','DELETE_DAT_IMPORT'].includes(action)?'bad':'',list:{k:'audit',action,f:'month'}};}),{width:'half'}):notRead('Sensitive changes',{width:'half'}));
    out.push(acts?meter('Today, by kind of change',top(tally(acts.flatMap(row=>Array(row.n).fill(String(row.action||'').replace(/_/g,' ').toLowerCase())),action=>action),12).map(([label,value])=>({label,value,list:{k:'audit',action:String(label).slice(0,120)}})),{width:'half',empty:'Nothing has been changed today.'}):notRead('Today, by kind of change',{width:'half'}));
    out.push(lines('Logins',logins?[{label:'Have opened HR Pulse at least once',value:logins[0]?.n||0,list:{k:'logins'}},{label:'Seen today',value:logins[0]?.today||0,tone:'good',list:{k:'logins',f:'today'}},{label:'Not seen for 30 days',value:logins[0]?.old||0,tone:logins[0]?.old?'warn':'',list:{k:'logins',f:'old'}}]:[],
      {width:'half',empty:'Logins could not be read just now.',note:'Logins, their rights and their sites are kept in Pulse, not here. A wrong password is refused by Pulse and is not recorded in HR Pulse, so failed sign-ins cannot be counted.'}));
    out.push(lines('Records the dashboard read',[{label:'Lines on the Employee Master',value:ctx.base.people.length,list:{k:'people',f:'all'}},{label:'Sites in the Site Master',value:ctx.base.sites.length,list:{k:'sites'}},{label:'Biometric machines',value:machines.length,list:{k:'machines'}}],{width:'half',note:'Figures on every tab are kept for up to 5 minutes (people) or 2 minutes (requests and attendance) before they are read again.'}));
    return out;
  }

  // ---- HR Analytics: the Dashboard and HR Analytics as one page ---------------------------------------------------
  /* Owner, 15 Dec 2026: "MOST OF THE THINGS ARE SAME IN BOTH ... MAKE THIS BOTH IN ONE SINGLE DASHBOARD AND NAME IT HR
     ANALYTICS ... REMOVE DUPLICATE"; shown docs/HR-Analytics-Merged-Preview.html, "Yes, build it". Each tab takes the
     Dashboard's parts above for where things stand and HR Analytics' parts (hr-analytics.mjs) for how they moved, each
     figure once. A part is found by the start of its title; one that is not there is left out, and a tab or part that
     could not be read keeps its own card saying so. */
  const find=(sections,title)=>sections.find(section=>String(section.title||'').startsWith(title));
  const exact=(sections,title)=>sections.find(section=>section.title===title);
  const tilesOf=sections=>sections.find(section=>section.type==='tiles')?.items||[];
  const tileOf=(sections,label)=>tilesOf(sections).find(item=>String(item.label).startsWith(label));
  const lone=sections=>sections.length===1&&sections[0].type==='missing'?sections[0]:null;
  const put=(part,more={})=>part?{...part,...more}:null;
  const heading=title=>({type:'heading',title});
  /** Two site-wise tables as one: the first one's columns, then the second one's, a line for each site of either. */
  function joinSites(title,first,second,prefix,more={}){
    if(!first||first.type!=='table')return second?{...second,...more,title}:null;
    if(!second||second.type!=='table')return {...first,...more,title};
    const bySite=new Map(first.rows.map(row=>[row.site,{...row,lists:{...(row.lists||{})}}]));
    for(const row of second.rows){
      const one=bySite.get(row.site)||{site:row.site,list:row.list,lists:{}};
      for(const [key,value] of Object.entries(row))if(!['site','list','lists','tone','open'].includes(key))one[prefix+key]=value;
      for(const [key,spec] of Object.entries(row.lists||{}))one.lists[prefix+key]=spec;
      one.list=one.list||row.list;bySite.set(row.site,one);
    }
    const columns=[...first.columns,...second.columns.filter(column=>column.key!=='site').map(column=>({...column,key:prefix+column.key}))];
    const rows=[...bySite.values()].map(row=>({...row,...Object.fromEntries(columns.filter(column=>column.num&&row[column.key]===undefined).map(column=>[column.key,0]))}));
    return {...first,...more,title,columns,rows,total:null,totalLists:undefined,bar:undefined};
  }
  async function merged(key,ctx,w,people){
    const A=analytics.parts;
    if(key==='overview'){
      const d=await overview(ctx),a=await A.overview(ctx,w,people);
      const needs=find(d,'Needs your attention'),stands=find(a,'What stands out');
      return [tiles([...tilesOf(d).filter(item=>item.label!=='Comp off waiting'),tileOf(a,'Marked Left')].filter(Boolean)),
        alerts('Needs your attention',[...(needs?.items||[]).map(item=>({...item,group:'To act on'})),...(stands?.items||[]).map(item=>({...item,group:'What stands out'}))],
          {width:'full',empty:'Nothing needs action and nothing stands out just now.',note:'To act on: most serious first. What stands out: worked out from the months of Trend over.'}),
        /* Owner, 15 Dec 2026, on the long attention list beside a short chart: "you have left to much gaps fix that". The list is
           across the page under the figures; the cards below go two by two, each pair about one height; Who we have (its ring and insight)
           is as tall as the two beside it together. */
        put(find(a,'Headcount, month by month'),{width:'half'}),put(find(a,'Joined and left'),{width:'half'}),put(find(d,'Who we have'),{width:'half',tall:true}),put(find(d,'Approvals waiting, by type'),{width:'half'}),
        put(find(d,'People who punched'),{width:'half'}),find(d,'Site-wise position')].filter(Boolean);
    }
    if(key==='people'){
      const d=await peopleTab(ctx),a=A.workforce(ctx,w,people);
      return [d.find(section=>section.type==='tiles'),put(find(d,'Headcount, site by kind of work'),{title:'Who works where, by kind of work'}),put(find(d,'By kind of work'),{width:'third'}),
        put(find(a,'Length of service'),{width:'third'}),put(find(a,'Age'),{width:'third'}),put(find(a,'Salary scheme'),{width:'third'}),put(find(a,'Largest departments'),{width:'third'}),
        put(find(a,'Largest designations'),{width:'third'}),find(d,'New employees waiting'),find(d,'Working at another site now')].filter(Boolean);
    }
    if(key==='attrition')return A.attrition(ctx,w,people);
    if(key==='attendance'){
      const d=await attendanceTab(ctx),a=await A.attendance(ctx,w);
      return [find(d,'Biometric status'),heading('Today'),d.find(section=>section.type==='tiles'),find(d,'Biometric attendance, site-wise'),find(d,'Present %, locked days'),find(d,'Biometric machines'),find(d,'Rectification,'),
        find(d,'Rectification requests waiting'),find(d,'Trip card days'),heading(`Month by month · ${w.label}`),lone(a),a.find(section=>section.type==='tiles'),find(a,'Absent by month'),find(a,'Locked days, by month'),
        find(a,'Absent by day of the week'),find(d,'Late coming')].filter(Boolean);
    }
    if(key==='leave'){
      const d=await leaveTab(ctx),a=await A.leave(ctx,w);
      const sites=joinSites('Leave and out duty, site-wise',find(d,'Today, site-wise'),find(a,'Leave and out duty, site-wise'),'p_',{width:'full',empty:'Nobody is away today and no leave or out duty is approved in these months.',
        note:`On leave, On OD and Requests waiting are today; the days are of ${w.label}. Every figure opens its own list.`});
      return [d.find(section=>section.type==='tiles'),exact(d,'Leave'),lone(a),find(a,'Days away'),find(a,'Leave by type'),find(d,'Leave starting in'),find(d,'Leave waiting, by step'),put(find(d,'Who is away'),{width:'full'}),sites,
        find(d,'Out duty,'),find(d,'Gate pass,'),exact(d,'Comp off'),find(d,'Longest waiting'),find(d,'Holidays coming'),put(find(d,'Leave allocations'),{width:'full'})].filter(Boolean);
    }
    if(key==='payroll'){
      const d=await payrollTab(ctx);
      if(lone(d))return d;
      const a=await A.cost(ctx,w);
      return [tiles([...tilesOf(d).filter(item=>!/^(Sites, |People on the salary master)/.test(item.label)),tileOf(a,'Loans still to recover'),tileOf(a,'Increments approved')].filter(Boolean)),
        ...d.filter(section=>/^Sr \d/.test(section.title||'')),find(d,'Saved salary sheets'),put(find(d,'Heads of the saved sheets'),{width:'full'}),put(find(a,'Salary sheets, month by month'),{width:'half'}),put(find(a,'Loans given and recovered'),{width:'half'})].filter(Boolean);
    }
    if(key==='approvals')return approvalsTab(ctx);
    if(key==='documents'){
      const d=await documentsTab(ctx),a=A.quality(ctx,w,people);
      return [d.find(section=>section.type==='tiles'),find(a,'Details missing, site-wise'),find(d,'Expiring documents'),find(d,'Due first'),find(d,'How many have a date'),find(a,'Why it matters'),put(find(d,'Uploaded documents'),{width:'full'})].filter(Boolean);
    }
    if(key==='hiring'){
      const d=await hiringTab(ctx),a=await A.hiring(ctx,w,people);
      const items=lone(a)?tilesOf(d):[tileOf(a,'Trial forms'),tileOf(d,'Trials in progress'),tileOf(a,'Passed the trial'),tileOf(a,'Failed'),tileOf(a,'Joined'),tileOf(d,'Joining forms waiting')].filter(Boolean);
      return [tiles(items),lone(a),exact(d,'Trial forms'),find(a,'From trial form'),find(d,'Trial forms, by stage'),find(d,'Open trials are waiting with'),find(a,'Pass rate by post'),find(a,'Trial forms, month by month'),
        find(a,'Trial forms, site-wise'),put(find(d,'Paid training'),{width:'full'}),...d.filter(section=>/ entries$/.test(section.title||'')),find(d,'Attendance rating')].filter(Boolean);
    }
    if(key==='mess-assets')return messAssetsTab(ctx);
    return systemTab(ctx);
  }

  async function dashboard(profile,params){
    const tab=String(params.get('tab')||'overview');
    // Serial No. 1, Driver Master Details (driver-master.mjs): always every site of the login and every kind of work.
    if(DRIVER_REPORTS.includes(tab))return {tab,asOf:showTime(now()),...await driverMaster.report(await driverContext(profile,params),tab,params)};
    // Serial No. 4, License Compliance – Category Wise (licence-compliance.mjs): the same, from DL Valid Upto.
    if(LICENCE_REPORTS.includes(tab))return {tab,asOf:showTime(now()),...licenceCompliance.report(await driverContext(profile,params),tab,params)};
    if(!DASHBOARD_TABS.some(([key])=>key===tab))fail('Choose a tab of HR Analytics.');
    const ctx=await context(profile,params);
    const w=analytics.parts.periodOf(ctx,params),people=analytics.parts.scoped(ctx,w);
    const sections=await merged(tab,ctx,w,people);
    const trends=await analytics.parts.heroOf(ctx,w,people,await analytics.parts.finals(ctx,w));
    // The band on top of every tab and the counts on the tab buttons, from readings the tabs already keep.
    const requests=await ctx.requests(),waiting=waitingOf(ctx,requests),six=monthsBack(ctx.month,6),inMonth=(one,pick)=>ctx.people.filter(person=>pick(person,one)).length;
    const cameIn=(person,one)=>monthOf(person.joined)===one,wentOut=(person,one)=>person.gone&&monthOf(person.left)===one;
    const headAt=one=>{const end=nextMonth(one)+'-01';return ctx.people.filter(person=>(!person.joined||person.joined<end)&&!(person.gone&&(!person.left||person.left<end))).length;};
    const joinedNow=inMonth(ctx.month,cameIn),leftNow=inMonth(ctx.month,wentOut);
    const expired=documentsDue(ctx).filter(one=>one.state==='expired').length,leaveWaiting=waiting.filter(row=>row.kind==='leaveRequests').length;
    /* The band of HR Analytics: two figures of where things stand, two of how they moved, and what waits. "Away today"
       is gone: it is On leave today and On OD today, the first two cards of the Overview. */
    const hero=[
      {label:'Active employees',value:ctx.active.length,note:`${joinedNow} joined in ${monthWords(ctx.month)}`,spark:six.map(headAt),list:{k:'people',f:'active'}},
      {label:`Joined · left, ${monthWords(ctx.month)}`,value:`${joinedNow} · ${leftNow}`,note:`${w.months} months: ${trends[1].value}`,spark:six.map(one=>inMonth(one,cameIn)),list:{k:'people',f:'joined'}},
      trends[2],trends[3],
      {label:'Approvals waiting',value:requests.waiting?waiting.length:'—',note:`${waiting.filter(row=>row.age>3).length} older than 3 days`,list:{k:'waiting'}}];
    const badges={approvals:{n:waiting.length,tone:waiting.some(row=>row.age>7)?'bad':''},documents:{n:expired,tone:'bad'},leave:{n:leaveWaiting,tone:''}};
    const payrollMonths=monthsBack(monthOf(ctx.today),12).reverse().filter(month=>month>='2026-11');
    return {tab,title:DASHBOARD_TABS.find(([key])=>key===tab)[1],asOf:showTime(now()),month:tab==='payroll'?(/^\d{4}-(0[1-9]|1[0-2])$/.test(String(params.get('month')||''))?params.get('month'):monthsBack(monthOf(ctx.today),2)[0]):ctx.month,
      months:(tab==='payroll'?payrollMonths:monthsBack(monthOf(ctx.today),12).reverse()).map(month=>({key:month,label:monthWords(month)})),sites:ctx.siteChoices,site:String(params.get('site')||''),everySite:ctx.ids===null,hero,badges,
      tabs:DASHBOARD_TABS.filter(([key])=>(key!=='system'||isAllSiteAdmin(profile))&&(key!=='payroll'||(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))).map(([key,label])=>({key,label})),
      kind:ctx.kind,period:{months:w.months,from:w.list[0],to:w.end,label:w.label},sections};
  }

  // ---- the people or records behind one number -------------------------------------------------------------------
  const PEOPLE_COLUMNS=[['code','Employee code'],['name','Name'],['site','Site'],['department','Department'],['designation','Designation'],['joined','Joined'],['detail','Detail']];
  const answer=(title,columns,rows,note='')=>({title,columns:columns.map(([key,label,num])=>({key,label,num:Boolean(num)})),rows,note});
  async function peopleList(ctx,spec){
    const f=String(spec.f||'active'),month=/^\d{4}-\d{2}$/.test(String(spec.month||''))?spec.month:ctx.month,today=ctx.today;
    let rows=ctx.people,title='Employees',detail=()=>'';
    const missingOne=MISSING_DETAILS.find(([key])=>key===f);
    if(f==='active'){rows=ctx.active;title='Active employees';}
    else if(f==='all'){title='Every line of the Employee Master';detail=person=>person.gone?(person.left?'Left '+showDay(person.left):'Left'):'Active';}
    else if(f==='service'){rows=ctx.active.filter(person=>person.joined&&person.joined<=today);title='Active employees, by length of service';detail=person=>{const days=daysBetween(person.joined,today);return days<365?`${Math.floor(days/30.4)} months`:`${(days/365.25).toFixed(1)} years`;};}
    else if(f==='gone'){rows=rows.filter(person=>person.gone);title='Left, still on the Employee Master';detail=person=>person.left?'Left '+showDay(person.left):'No leaving date';}
    else if(f==='joined'){rows=rows.filter(person=>monthOf(person.joined)===month);title=`Joined in ${monthWords(month)}`;detail=person=>person.gone?'Has left':'';}
    else if(f==='left'){rows=rows.filter(person=>person.gone&&monthOf(person.left)===month);title=`Left in ${monthWords(month)}`;detail=person=>'Left '+showDay(person.left);}
    else if(f==='noBankOrUan'){rows=ctx.active.filter(person=>!person.bank||!person.uan);title='Active employees with no bank account or no UAN';detail=person=>[!person.bank&&'No bank account',!person.uan&&'No UAN'].filter(Boolean).join(', ');}
    else if(AWAY_LISTS[f]){
      const all=await ctx.status(),word=f.slice(6);
      if(!all)fail('The Employee Status could not be read just now. Press Refresh in a minute.');
      rows=ctx.active.filter(person=>all.get(person.id)?.status===word);title=AWAY_LISTS[f];detail=person=>statusWords(all.get(person.id));
    }
    else if(missingOne){rows=ctx.active.filter(missingOne[2]);title=`Active employees with no ${missingOne[1].toLowerCase()} on record`;}
    else if(/^no:(dlTill|vtcTill|medTill)$/.test(f)){const field=f.slice(3);rows=ctx.active.filter(person=>!person[field]);title=`Active employees with no ${DOCUMENTS.find(one=>one[2]===field)[1].toLowerCase()} date on record`;}
    else fail('This list is not known.');
    if(spec.site)rows=rows.filter(person=>person.siteId===spec.site);
    if(spec.group==='driving')rows=rows.filter(person=>person.group==='Drivers'||person.group==='Operators');else if(spec.group==='others')rows=rows.filter(person=>person.group==='Helpers'||person.group==='Other staff');else if(spec.group)rows=rows.filter(person=>person.group===spec.group);
    if(spec.department)rows=rows.filter(person=>(person.department||'Not set')===spec.department);
    if(spec.designation)rows=rows.filter(person=>(person.designation||'Not set')===spec.designation);
    if(spec.scheme)rows=rows.filter(person=>(person.scheme||'Not set')===spec.scheme);
    if(spec.service)rows=rows.filter(person=>person.joined&&person.joined<=today&&bandOf(SERVICE_BANDS,daysBetween(person.joined,today))===spec.service);
    if(spec.age)rows=rows.filter(person=>person.dob&&bandOf(AGE_BANDS,daysBetween(person.dob,today)/365.25)===spec.age);
    const extra=[spec.site&&ctx.siteName(spec.site),spec.group&&!['driving','others'].includes(spec.group)&&spec.group,spec.group==='driving'&&'drivers and operators',spec.group==='others'&&'helpers and other staff',spec.department,spec.designation,spec.scheme,spec.service,spec.age].filter(Boolean).join(' · ');
    return answer(title+(extra?' · '+extra:''),PEOPLE_COLUMNS,rows.map(person=>({code:person.code,name:person.name,site:person.site,department:person.department,designation:person.designation,joined:showDay(person.joined),detail:detail(person),siteId:person.siteId,group:person.group,open:{k:'person',id:person.id},...(f==='no:dlTill'?{licence:1}:{})}))
      .sort((a,b)=>a.site.localeCompare(b.site)||a.name.localeCompare(b.name)));
  }
  async function dashboardList(profile,params){
    const spec=readSpec(params);
    // A list of report B reads the leave of its own month (`of`), whatever month the page shows.
    const ctx=await context(profile,new URLSearchParams({month:String((spec.k==='leftAdded'&&spec.of)||params.get('month')||''),site:String(params.get('site')||''),kind:String(params.get('kind')||'')}));
    if(spec.site&&spec.k!=='pay'&&!ctx.siteSet.has(spec.site))fail('This site is not assigned to your login.',403);
    if(spec.k==='person')return personCard(ctx,spec);
    if(spec.k==='request')return requestCard(ctx,spec);
    if(spec.k==='trial')return more.trialCard(ctx,spec);
    if(spec.k==='bioDay')return bio.dayCard(ctx,spec);
    const got=await listOf(profile,params,ctx,spec);
    if(spec.k==='pay')return {...got,total:got.rows.length,rows:got.rows.slice(0,LIST_LIMIT)};
    // A list asked for one site holds that site only; a list of several sites says how many each has, and a list of
    // people how many of each kind of work: a click on one of those narrows the same list down.
    let rows=got.rows;const sited=rows.some(row=>row.siteId!==undefined);
    if(spec.site&&sited)rows=rows.filter(row=>row.siteId===spec.site);
    const breakups=[],share=(pick,name,key)=>top(tally(rows,pick),40).map(([value,count])=>({label:name(value),value:count,list:{...spec,[key]:value}}));
    if(!spec.site&&sited){const items=share(row=>row.siteId||'',value=>value?ctx.siteName(value):'Unassigned','site').filter(item=>item.list.site);if(items.length>1)breakups.push({title:'By site',items});}
    if(spec.k==='people'&&!spec.group){const items=share(row=>row.group,value=>value,'group');if(items.length>1)breakups.push({title:'By kind of work',items});}
    const title=got.title+(spec.site&&spec.k!=='people'?' · '+ctx.siteName(spec.site):'');
    return {title,columns:got.columns,rows:rows.slice(0,LIST_LIMIT).map(({siteId,group,...row})=>row),total:Math.max(rows.length,spec.site?0:number(got.total)),breakups,note:rows.length>LIST_LIMIT?`The first ${LIST_LIMIT} of ${rows.length} are shown. ${got.note}`:got.note};
  }
  const readSpec=params=>{
    let spec;try{spec=JSON.parse(String(params.get('list')||''));}catch{fail('This list is not known.');}
    if(!spec||typeof spec!=='object'||Array.isArray(spec)||Object.values(spec).some(value=>typeof value!=='string'||value.length>120))fail('This list is not known.');
    return spec;
  };
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const dueWords=(day,today)=>{if(!day)return {note:'',tone:''};const gap=daysBetween(today,day);return {note:gap<0?`Expired ${ageWords(-gap)} ago`:gap===0?'Expires today':`${ageWords(gap)} left`,tone:gap<0?'bad':gap<=30?'warn':'good'};};
  const STATUS_WORDS={PENDING:'Waiting for approval',APPROVED:'Approved',REJECTED:'Rejected',CANCELLED:'Cancelled',ACTIVE:'Active'};
  const statusOf=status=>({value:STATUS_WORDS[status]||String(status||''),tone:status==='APPROVED'||status==='ACTIVE'?'good':status==='PENDING'?'warn':status==='REJECTED'?'bad':''});
  /** One employee: what the Employee Master holds, the documents, this month's locked biometric marks, the requests. */
  async function personCard(ctx,spec){
    const person=ctx.base.byId.get(String(spec.id||''));
    if(!person)fail('This employee is not on the Employee Master any more.',404);
    if(!ctx.inScope(person.siteId))fail('This employee is not at a site assigned to your login.',403);
    const today=ctx.today,have=value=>value?{value:'On record',tone:'good'}:{value:'Missing',tone:'warn'},plain=value=>({value:value||'Not set',tone:value?'':'warn'});
    const served=person.joined&&person.joined<=today?daysBetween(person.joined,today):null,age=person.dob?Math.floor(daysBetween(person.dob,today)/365.25):null;
    const documents=DOCUMENTS.map(([,label,field])=>({label,value:person[field]?showDay(person[field]):'No date on record',...dueWords(person[field],today)}));
    const sections=[
      {title:'Job',items:[{label:'Site',value:person.site},{label:'Department',...plain(person.department)},{label:'Designation',...plain(person.designation)},{label:'Kind of work',value:person.group},
        {label:'Date of joining',value:person.joined?showDay(person.joined):'Not set',note:served===null?'':served<365?`${Math.floor(served/30.4)} months`:`${(served/365.25).toFixed(1)} years`,tone:person.joined?'':'warn'},
        ...(person.gone?[{label:'Left on',value:person.left?showDay(person.left):'No leaving date',tone:'bad'}]:[]),{label:'Salary scheme',...plain(person.scheme)},{label:'Working hours',...plain(person.hours)},{label:'Reporting to',...plain(person.manager)}]},
      {title:'Identity and statutory',note:'Shown as on record or missing; the numbers themselves are on the Employee Master.',items:[{label:'Bank account',...have(person.bank)},{label:'UAN',...have(person.uan)},{label:'ESIC number',...have(person.esic)},
        {label:'Aadhaar number',...have(person.aadhaar)},{label:'PAN',...have(person.pan)},{label:'Mobile number',...have(person.mobile)},{label:'Date of birth',value:age===null?'Missing':`${age} years old`,tone:age===null?'warn':''},{label:'Nominee',...have(person.nominee)}]},
      {title:'Documents',items:documents}];
    const number=person.number,codes=[...new Set([String(person.code||'').toUpperCase().replace(/\s/g,''),number,number&&'CMPL'+number,number&&'CMLL'+number].filter(Boolean))];
    if(UUID.test(person.siteId)&&codes.length){
      const marks=await ctx.read('marks of one employee',`SELECT status,count(*)::int AS n FROM hr_dat_final WHERE site_id=$1::uuid AND day>=$2::date AND day<$3::date AND upper(replace(employee_code,' ',''))=ANY($4::text[]) GROUP BY 1`,[person.siteId,ctx.month+'-01',ctx.until,codes]);
      if(marks){const of=codes=>sum(marks.filter(row=>codes.includes(row.status)),row=>row.n),all=sum(marks,row=>row.n),named=of(['P','P*','HD','A','MP','DO','HM','PL','L','CO','C','HC']);
        sections.push({title:`Biometric attendance, locked days · ${monthWords(ctx.month)}`,note:all?'':'No locked biometric day holds this employee code this month. Drivers and operators are marked from trip cards in Pulse-II.',
          items:all?[{label:'Present',value:of(['P','P*']),tone:'good'},{label:'Half day',value:of(['HD'])},{label:'Absent',value:of(['A','MP','DO','HM']),tone:of(['A','MP','DO','HM'])?'bad':''},{label:'Leave',value:of(['PL','L','CO','C','HC'])},{label:'Week off, holiday and other',value:all-named}]:[]});}
    }
    const requests=await ctx.requests(),ids=new Set([person.id,person.joinedId].filter(Boolean)),types=new Map((requests.types||[]).map(type=>[type.id,type.code||type.name]));
    const mine=[
      ...(requests.leave||[]).filter(row=>ids.has(String(row.employeeId||''))).map(row=>({kind:'Leave',code:row.code,from:showDay(isoDate(row.fromDate)),to:showDay(isoDate(row.toDate)||isoDate(row.fromDate)),detail:types.get(row.leaveTypeId)||'',status:statusOf(row.status).value,tone:statusOf(row.status).tone,open:{k:'request',id:row.id}})),
      ...(requests.od||[]).filter(row=>ids.has(String(row.employeeId||''))).map(row=>({kind:'Out duty',code:row.code,from:showDay(isoDate(row.outDutyDate)),to:showDay(isoDate(row.toDate)||isoDate(row.outDutyDate)),detail:row.dutyType||'',status:statusOf(row.status).value,tone:statusOf(row.status).tone,open:{k:'request',id:row.id}})),
      ...(requests.gate||[]).filter(row=>ids.has(String(row.employeeId||''))).map(row=>({kind:'Gate pass',code:row.code,from:showDay(isoDate(row.passDate)),to:'',detail:row.passType||'',status:statusOf(row.status).value,tone:statusOf(row.status).tone,open:{k:'request',id:row.id}}))];
    sections.push({title:`Requests, waiting or from ${monthWords(ctx.month)} on`,empty:'No leave, out duty or gate pass request in this period.',toneKey:'status',
      columns:[['kind','Type'],['code','No.'],['from','From'],['to','To'],['detail','Detail'],['status','Status']].map(([key,label])=>({key,label})),rows:mine});
    const chips=[{text:person.gone?'Left':'Active',tone:person.gone?'bad':'good'},...documents.filter(one=>one.tone==='bad').map(one=>({text:one.label+' expired',tone:'bad'})),...(!person.bank?[{text:'No bank account',tone:'warn'}]:[])];
    return {title:person.name,columns:[],rows:[],total:0,detail:{name:person.name,sub:[person.code,person.designation,person.site].filter(Boolean).join(' · '),chips,sections,hint:'To change anything, open this person in Employee Master.',
      // The form on the card (person-form.mjs): only the id is sent here; the numbers are read by the form, for a login that may edit.
      ...(mayEditPerson(ctx.profile)?{form:person.id}:{})}};
  }
  /** One request: what was asked, and where its approval stands, step by step. */
  async function requestCard(ctx,spec){
    if(!UUID.test(String(spec.id||'')))fail('This request is not known.');
    const found=await ctx.read('one request',`SELECT r.id::text AS id,r.kind,r.code,r.name,r.status,r.created_at,r.data->>'employeeId' AS employee_id,r.data->>'employeeName' AS employee_name,r.data->>'siteId' AS site_id,
        r.data->>'fromDate' AS from_date,r.data->>'toDate' AS to_date,r.data->>'days' AS days,r.data->>'leaveTypeId' AS leave_type,r.data->>'outDutyDate' AS od_date,r.data->>'dutyType' AS duty_type,r.data->>'passDate' AS pass_date,
        r.data->>'passType' AS pass_type,r.data->>'outTime' AS out_time,r.data->>'returnTime' AS return_time,COALESCE(r.data->>'reason',r.data->>'purpose','') AS reason,
        a.state,a.stage,a.approval_steps AS steps,a.history,a.requested_by,a.created_at AS sent_at
      FROM hr_records r LEFT JOIN LATERAL (SELECT state,stage,approval_steps,history,requested_by,created_at FROM hr_approvals WHERE record_id=r.id ORDER BY created_at DESC LIMIT 1) a ON true WHERE r.id=$1::uuid`,[spec.id]);
    if(!found)fail('This request could not be read just now. Try again in a minute.',503);
    const row=found[0];if(!row)fail('This request is not there any more.',404);
    const siteId=row.kind==='employees'?ctx.siteOf(row.site_id,row.id):ctx.siteOf(row.site_id,row.employee_id);
    if(!ctx.inScope(siteId))fail('This request is not of a site assigned to your login.',403);
    const person=ctx.base.byId.get(String(row.kind==='employees'?row.id:row.employee_id||'')),requests=await ctx.requests(),types=new Map((requests.types||[]).map(type=>[type.id,type.name||type.code]));
    const state=statusOf(row.state||row.status),items=[{label:'Type',value:kindName(row.kind)},{label:'No.',value:row.code},{label:'Employee',value:row.employee_name||person?.name||row.name||''},{label:'Site',value:ctx.siteName(siteId)}];
    if(row.kind==='leaveRequests')items.push({label:'From',value:showDay(isoDate(row.from_date))},{label:'To',value:showDay(isoDate(row.to_date)||isoDate(row.from_date))},{label:'Days',value:row.days||''},{label:'Leave type',value:types.get(row.leave_type)||''});
    if(row.kind==='outDutyRequests')items.push({label:'From',value:showDay(isoDate(row.od_date))},{label:'To',value:showDay(isoDate(row.to_date)||isoDate(row.od_date))},{label:'Duty',value:row.duty_type||''});
    if(row.kind==='gatePasses')items.push({label:'Date',value:showDay(isoDate(row.pass_date))},{label:'Pass',value:row.pass_type||''},{label:'Out · back',value:[row.out_time,row.return_time].filter(Boolean).join(' · ')});
    if(row.reason)items.push({label:'Reason',value:String(row.reason).slice(0,300)});
    items.push({label:'Status',...state});
    const stepsOf=Array.isArray(row.steps)?row.steps:[],history=Array.isArray(row.history)?row.history:[],waited=row.sent_at?Math.max(0,Math.floor((now()-new Date(row.sent_at).getTime())/86_400_000)):0;
    const timeline=row.sent_at?[{label:'Sent for approval',note:[showTime(row.sent_at),row.requested_by&&'by '+row.requested_by].filter(Boolean).join(' · '),state:'done'}]:[];
    stepsOf.forEach((step,index)=>{
      const done=history.find(entry=>Number(entry?.stage)===index+1),people=Array.isArray(step?.approvers)?step.approvers.map(String):[];
      if(done)timeline.push({label:stepLabel(step?.label),note:[done.decision==='REJECTED'?'Rejected':'Approved','by '+(done.actor||''),showTime(done.at),done.comments&&String(done.comments).slice(0,200)].filter(Boolean).join(' · '),state:done.decision==='REJECTED'?'bad':'done'});
      else if(row.state==='PENDING'&&index===Number(row.stage))timeline.push({label:stepLabel(step?.label),note:`Waiting with ${people.join(', ')||'nobody named at this step'} · sent ${waited===0?'today':ageWords(waited)+' ago'}`,state:'wait'});
      else timeline.push({label:stepLabel(step?.label),note:row.state==='PENDING'?'Not reached yet':'Not needed',state:'todo'});
    });
    return {title:`${kindName(row.kind)} ${row.code}`,columns:[],rows:[],total:0,detail:{name:`${kindName(row.kind)} · ${row.code}`,sub:[row.employee_name||person?.name||row.name,ctx.siteName(siteId)].filter(Boolean).join(' · '),chips:[{text:state.value,tone:state.tone}],
      sections:[{title:'Request',items}],timeline,timelineNote:row.sent_at?'':'No approval is recorded for this request.',links:person?[{label:'Open '+person.name,open:{k:'person',id:person.id}}]:[]}};
  }
  async function listOf(profile,params,ctx,spec){
    if(spec.k==='hrMistakes'){
      const got=await salaryRecon.headcountMistakes(profile);
      if(!got)fail('This list is for the Directors.',403);
      return answer(`HR mistakes in the salary headcount, ${got.monthLabel}`,[['who','HR person'],['id','Caliber ID'],['site','Site'],['what','Mistake'],['code','Employee ID'],['name','Employee'],['why','Named because']],
        got.lines.sort((a,b)=>a.who.localeCompare(b.who)||a.site.localeCompare(b.site)||a.what.localeCompare(b.what)),
        `${got.worked} of ${got.sites} sites are worked out for ${got.monthLabel}, ${got.passed} passed by the RHR. Open Payroll Management › Salary Headcount Reconciliation for the reasons.`);
    }
    const driverList=await driverMaster.list(ctx,spec);
    if(driverList)return driverList;
    const licenceList=await licenceCompliance.list(ctx,spec);
    if(licenceList)return licenceList;
    const analysed=await analytics.list(ctx,spec);
    if(analysed)return analysed;
    const extra=await more.moreLists(profile,params,ctx,spec);
    if(extra)return extra;
    const status=await bio.lists(ctx,spec);
    if(status)return status;
    if(spec.k==='people')return peopleList(ctx,spec);
    if(spec.k==='docs'){
      const rows=documentsDue(ctx).filter(one=>(!spec.doc||one.key===spec.doc)&&(spec.state==='soon'?['expired','30'].includes(one.state):one.state===spec.state)&&(!spec.site||one.person.siteId===spec.site)&&(!spec.group||one.person.group===spec.group)).sort((a,b)=>a.day.localeCompare(b.day));
      return answer('Documents'+(spec.state==='expired'?' expired':spec.state==='90'?' due in 31 to 90 days':spec.state==='30'?' due in 30 days':' expired or due in 30 days'),[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['document','Document'],['day','Valid till'],['state','State']],
        rows.map(one=>{const gap=daysBetween(ctx.today,one.day);return {code:one.person.code,name:one.person.name,site:one.person.site,designation:one.person.designation,document:one.label,day:showDay(one.day),state:gap<0?`Expired ${ageWords(-gap)} ago`:gap===0?'Expires today':`${ageWords(gap)} left`,siteId:one.person.siteId,open:{k:'person',id:one.person.id},...(one.key==='dl'?{licence:1}:{})};}));
    }
    if(spec.k==='machines'||spec.k==='rectification'){
      const attendance=await ctx.attendance();
      if(spec.k==='machines')return answer('Biometric machines',[['site','Site'],['machine','Machine'],['location','Location'],['file','Last file'],['at','Imported on'],['by','By'],['state','State']],(attendance.machines||[]).filter(machine=>ctx.inScope(machine.site_id)).map(machine=>{
        const gap=machine.imported_at?daysBetween(istDay(new Date(machine.imported_at).getTime()),ctx.today):null;
        return {site:ctx.siteName(machine.site_id),machine:`${machine.machine_no} · ${machine.name||''}`,location:machine.location||'',file:machine.file_name||'',at:showTime(machine.imported_at),by:machine.imported_by||'',
          state:machine.active===false?'Switched off':gap===null?'No file yet':gap===0?'File today':gap===1?'File yesterday':`No file for ${gap} days`,siteId:machine.site_id};}));
      return answer('Attendance rectification requests waiting for an OTP',[['site','Site'],['what','Request'],['days','Days'],['by','Asked by'],['at','Asked on']],(attendance.editWaiting||[]).filter(row=>ctx.inScope(row.site_id)).map(row=>({site:ctx.siteName(row.site_id),
        what:row.action||'Change',days:row.from_day===row.to_day?showDay(row.from_day):`${showDay(row.from_day)} to ${showDay(row.to_day)}`,by:row.requested_name||'',at:showTime(row.requested_at),siteId:row.site_id})));
    }
    const requests=await ctx.requests();
    if(spec.k==='leaveToday'||spec.k==='odToday'||spec.k==='awayToday'){
      const types=new Map((requests.types||[]).map(type=>[type.id,type.code||type.name])),both=spec.k==='awayToday';
      const line=(row,leave)=>({code:row.code,name:row.employeeName||ctx.base.byId.get(row.employeeId)?.name||'',site:ctx.siteName(ctx.siteOf(row.siteId,row.employeeId)),from:showDay(isoDate(leave?row.fromDate:row.outDutyDate)),
        to:showDay(isoDate(row.toDate)||isoDate(leave?row.fromDate:row.outDutyDate)),detail:(both?(leave?'Leave':'Out duty')+' · ':'')+(leave?types.get(row.leaveTypeId)||'':row.dutyType||''),siteId:ctx.siteOf(row.siteId,row.employeeId),open:{k:'request',id:row.id}});
      const rows=[...(spec.k!=='odToday'?leaveOn(ctx,requests,ctx.today).map(row=>line(row,true)):[]),...(spec.k!=='leaveToday'?odOn(ctx,requests,ctx.today).map(row=>line(row,false)):[])];
      return answer(both?'Away today, on leave or out duty':spec.k==='leaveToday'?'On leave today':'On out duty today',[['code','Request'],['name','Employee'],['site','Site'],['from','From'],['to','To'],['detail',both?'Detail':spec.k==='leaveToday'?'Leave type':'Duty']],rows);
    }
    if(spec.k==='compOffWaiting')return answer('Comp off requests waiting',[['code','Employee code'],['name','Name'],['site','Site'],['worked','Worked on'],['off','Off day asked'],['asked','Asked on']],
      (requests.compOff||[]).filter(row=>row.status==='PENDING'&&ctx.inScope(row.site_id||'')).map(row=>({code:row.employee_code,name:row.name,site:row.site||ctx.siteName(row.site_id),worked:showDay(row.worked||''),off:showDay(row.off||''),asked:showTime(row.requested_at),siteId:row.site_id||''})));
    if(spec.k==='waiting'){
      const rows=waitingOf(ctx,requests).filter(row=>(!spec.kind||(spec.kind==='other'?!['leaveRequests','outDutyRequests','employees'].includes(row.kind):kindName(row.kind)===spec.kind))&&(!spec.step||(row.step||'Step not named')===spec.step)&&(!spec.approver||(spec.approver.startsWith('(')?!row.approvers.length:row.approvers.map(lower).includes(spec.approver)))&&(spec.age!=='old'||row.age>3)&&(spec.age!=='d0'||row.age===0)&&(spec.age!=='d3'||(row.age>=1&&row.age<=3))&&(spec.age!=='d7'||(row.age>=4&&row.age<=7))&&(spec.age!=='d8'||row.age>7)).sort((a,b)=>b.age-a.age);
      return answer('Approvals waiting'+[spec.kind,spec.step,spec.approver&&'with '+spec.approver,spec.age==='old'&&'older than 3 days',{d0:'sent today',d3:'1 to 3 days',d7:'4 to 7 days',d8:'over 7 days'}[spec.age]].filter(Boolean).map(part=>' · '+part).join(''),[['kind','Type'],['code','No.'],['name','Employee'],['site','Site'],['step','Waiting at'],['with','With'],['asked','Sent on'],['age','Waiting']],
        rows.map(row=>({kind:kindName(row.kind),code:row.code,name:row.employee_name||row.name||'',site:ctx.siteName(row.site),step:row.step,with:row.approvers.join(', '),asked:showTime(row.created_at),age:ageWords(row.age),siteId:row.site,open:{k:'request',id:row.record_id}})));
    }
    if(spec.k==='pay'){
      if(!(profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))fail('Payroll Management is not assigned to your account.',403);
      const LISTS={days:'Days',roster:'Roster',sheets:'Salary sheets',people:'People','with-scheme':'With scheme','not-on-master':'Not on master','no-bank':'No bank'};
      if(!LISTS[spec.list]||!spec.site)fail('This list is not known.');
      const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(params.get('month')||''))?params.get('month'):monthsBack(monthOf(ctx.today),2)[0];
      const got=await payrollRead(profile,'payroll-dashboard','/api/payroll-dashboard/site',{site:spec.site,month,list:spec.list}),title=`${spec.site} · ${LISTS[spec.list]} · ${monthWords(month)}`;
      if(spec.list==='days')return answer(title,[['day','Date'],['state','State'],['batches','Batches',1],['shifts','Shifts'],['locked','Locked on'],['by','Locked by'],['counted','Register'],['different','Done differently']],(got.boxes||[]).map(box=>({day:showDay(box.date),state:box.label,batches:box.batches,shifts:(box.shifts||[]).join(', '),
        locked:showTime(box.lockedAt),by:box.lockedBy||'',counted:box.countedLabel||'',different:box.different||''})),(got.holders||[]).filter(holder=>holder.days).map(holder=>`${holder.label}: ${holder.days} days (${(holder.names||[]).join(', ')})`).join(' · '));
      if(spec.list==='roster')return answer(title,[['n','No.',1],['what','What'],['by','By'],['at','When'],['reason','Reason']],(got.history||[]).map(line=>({n:line.n,what:line.what,by:line.by||'',at:showTime(line.at),reason:line.reason||''})),got.locked?'The roster is locked for salary.':'The roster is not locked.');
      if(spec.list==='sheets')return answer(title,[['calcNo','Sheet'],['scheme','Scheme'],['stage','Stage'],['employees','People',1],['saved','Saved'],['passed','RHR passed'],['approved','Director approved'],['onHold','On hold',1],['bank','Bank file']],(got.sheets||[]).map(sheet=>({calcNo:sheet.calcNo,scheme:sheet.scheme,
        stage:sheet.stale?'Out of date, to be saved again':sheet.stage,employees:sheet.employees,saved:[sheet.savedBy,showTime(sheet.savedAt)].filter(Boolean).join(' · '),passed:[sheet.passedBy,showTime(sheet.passedAt)].filter(Boolean).join(' · '),
        approved:[sheet.approvedBy,showTime(sheet.approvedAt)].filter(Boolean).join(' · '),onHold:number(sheet.onHold),bank:[sheet.bankFile,showTime(sheet.bankAt)].filter(Boolean).join(' · ')})));
      return answer(title,[['number','Number'],['employeeId','Employee ID'],['name','Name'],['designation','Designation'],['department','Department'],['detail','Detail']],(got.people||[]).map(person=>({number:person.number,employeeId:person.employeeId,name:person.name,designation:person.designation||'',
        department:person.department||'',open:more.openOf(ctx,person.employeeId)||more.openOf(ctx,person.number),detail:person.missing||[person.scheme,person.onMaster===false&&'not on master',person.bank===false&&'no bank'].filter(Boolean).join(' · ')})));
    }
    fail('This list is not known.');
  }
  const bio=createBiometricStatus({fail,answer,showDay,showTime,sum,monthWords});
  const more=createMoreLists({fail,answer,showDay,showTime,rupees,number,sum,tally,top,lower,kindName,monthWords,ageWords,statusOf,waitingOf,payrollRead,now,HEADS});
  const analytics=createAnalytics({keep,now,payrollRead,fail,answer,showDay,showTime,rupees,number,sum,tally,top,monthWords,openOf:(ctx,code)=>more.openOf(ctx,code),daysBetween,bandOf,SERVICE_BANDS,AGE_BANDS,MISSING_DETAILS});
  const driverMaster=createDriverMaster({now,salarySheet,fail,answer,showDay,showTime,monthWords,log});
  const licenceCompliance=createLicenceCompliance({answer,fail,showDay});
  const driverContext=(profile,params)=>context(profile,new URLSearchParams({month:String(params.get('month')||'')}));
  /** Reports › HR Analytics: one tab, for the login's own sites (hr-analytics.mjs). */
  const hrAnalytics=async(profile,params)=>analytics.tab(await context(profile,new URLSearchParams({site:String(params.get('site')||'')})),params);
  /* Update licence (licence-update.mjs): the lists' own reading of the people, dropped once a licence is saved. */
  const licenceUpdate=createLicenceUpdate(pool,{now,people:()=>keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool)),saved:()=>{keep.forget('people');keep.forget('updated');keep.forget('saves');keep.forget('scans');},
    ...(licenceCheck?{checker:createLicenceCheck(pool,{now,...licenceCheck})}:{})});
  // The employee's form on the person card (person-form.mjs): saved where the Employee Master reads, then the people are read again.
  // The Aadhaar card and driving licence scans of the form (person-scans.mjs): Send OTP waits for them.
  const personScans=createPersonScans(pool,{now,people:()=>keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool))});
  const personForm=createPersonForm(pool,{now,scans:personScans,people:()=>keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool)),saved:()=>{keep.forget('people');keep.forget('updated');keep.forget('saves');keep.forget('scans');},writeJoined,status:async person=>(await statuses()).get(person.id)});
  // Bank accounts of an employee (bank-accounts.mjs): the Active one is written through the form's own write; the people are read again after.
  const bankAccounts=createBankAccounts(pool,{now,log,form:personForm,sheet:salarySheet,received:bankReceived,banks:()=>keep('banks',LIVE_KEEP_MS,()=>banksSent(pool)),people:()=>keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool)),saved:()=>{keep.forget('people');keep.forget('updated');keep.forget('saves');keep.forget('banks');}});
  // Delete permanently in Employee Master (employee-delete.mjs): the people are read again once somebody is deleted.
  const employeeDelete=createEmployeeDelete(pool,{now,saved:()=>{keep.forget('people');keep.forget('updated');keep.forget('saves');keep.forget('scans');}});
  /* Employee Master's column: the same kept reading. Its list never waits long for it: after 4 seconds the column says "Not read"
     and the reading goes on for the next open. */
  const employeeStatuses=(wait=4000)=>{let timer;
    return Promise.race([statuses().catch(error=>{log('Employee status: '+error.message);return null;}),new Promise(done=>{timer=setTimeout(()=>done(null),wait);timer.unref?.();})]).finally(()=>clearTimeout(timer));};
  /* The Excel import's "Mandatory missing" (26 Dec 2026): what each line of the Employee Master still lacks of the file's mandatory boxes,
     from the kept reading of the people, as "Still missing" reads it. null when it could not be read. */
  const mandatoryMissing=()=>keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool)).then(base=>id=>{const person=base.byId.get(String(id));return person?missingKeysOf(person):null;},
    error=>{log('Mandatory missing: '+error.message);return null;});
  /* Payroll Management › Salary Headcount Reconciliation (salary-reconciliation.mjs, owner 30 Dec 2026): the same kept reading of the people. */
  const salaryRecon=createSalaryReconciliation(pool,{now,log,sheet:salarySheet,rosterStates,roster:roster||(async()=>fail('The Final Attendance Roster is not connected on this server.',503)),
    people:()=>keep('people',PEOPLE_KEEP_MS,()=>loadPeople(pool)),leave:from=>keep('requests:'+from,LIVE_KEEP_MS,()=>loadRequests(pool,from,log)).then(all=>all.leave||[])});
  return {...salaryRecon,dashboard,dashboardList,hrAnalytics,employeeStatuses,mandatoryMissing,...licenceUpdate,personForm:personForm.personForm,personFormSave:personForm.personFormSave,...bankAccounts,personScans:personScans.personScans,personScanSave:async(...args)=>{const out=await personScans.personScanSave(...args);keep.forget('scans');return out;},...employeeDelete};
}
