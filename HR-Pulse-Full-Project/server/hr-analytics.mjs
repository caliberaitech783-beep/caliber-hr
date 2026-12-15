/* HR Analytics (owner, 15 Dec 2026: "cretae the HR analatics, show preview", then, after the clickable preview
   docs/HR-Analytics-Preview.html, "Yes, build it"). Reports › HR Analytics: how the figures move month by month, where
   the Dashboard shows where things stand today.
   GET /api/hr-analytics?tab=&months=3|6|12&site=&kind=all|driving|others    one tab, as parts the page only draws
   The lists behind its figures are asked at /api/dashboard/list, like the Dashboard's (k:'a…' below, and the
   Dashboard's own people lists). It is made inside createDashboard (dashboard.mjs), so it shares its readings of the
   Employee Master, its access check (Dashboard or Reports & MIS) and the login's sites.
   The months shown are whole months: the last one is the month before this one. Nothing is estimated: what HR Pulse
   does not keep (the reason for leaving, late coming) is said in a grey card, a person marked Left with no leaving
   date is counted apart, and a part that cannot be read says so on its own card. Nothing here writes. */
import {monthOf,nextMonth,monthsBack,isoDate,addDays,KIND_SQL} from './dashboard-data.mjs';

export const ANALYTICS_TABS=[['overview','Overview'],['workforce','Workforce mix'],['attrition','Attrition & retention'],['attendance','Attendance'],
  ['leave','Leave & OD'],['cost','Pay & cost'],['hiring','Hiring funnel'],['quality','Data health']];
export const ANALYTICS_PERIODS=[3,6,12];
const KINDS={all:'Everyone',driving:'Drivers & operators',others:'Other staff'};
const KEEP_MS=10*60_000;
// The marks of the locked Final Report (hr_dat_final), counted the way the Final Report counts them.
const WORKED=['P','P*'],HALF=['HD'],ABSENT=['A','MP'],UNSETTLED=['DO','HM'],LEAVE=['PL','L','CO','C','HC'];
const DUE=[...WORKED,...HALF,...ABSENT,...UNSETTLED];
const MARKS={absent:ABSENT,present:[...WORKED,...HALF],pstar:['P*'],unsettled:UNSETTLED,leave:LEAVE,due:DUE};
const MARK_WORDS={absent:'absent (A, MP)',present:'present (P, P*, HD)',pstar:'corrected to P*',unsettled:'not settled (DO, HM)',leave:'on leave',due:'days to work'};
const WEEKDAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const EXIT_BANDS=[['Under 3 months',0,90],['3 to 6 months',90,182],['6 to 12 months',182,365],['1 to 3 years',365,1095],['Over 3 years',1095,Infinity]];
const COHORT_STEPS=[1,3,6,12];
const MISSING_GRID=['noBank','noUan','noAadhaar','noPan','noHours','noJoinDate','noDob','noMobile','noDepartment'];
const POST_CLASSES=/\b(VLB|ELB|LMV|DLB|HMV|HEMM)\b/i;
const pct=(part,whole)=>whole?Math.round(part/whole*1000)/10:null;
const pctText=value=>value===null||value===undefined?'—':`${value}%`;
/** A detail's name inside a sentence: UAN, PAN and Aadhaar keep their capitals, other words do not. */
const detailWords=label=>/^([A-Z]{2,}|Aadhaar)\b/.test(label)?label:label.charAt(0).toLowerCase()+label.slice(1);
const regionOf=site=>/^NCL/i.test(site?.code||'')?'NCL':/^WCL/i.test(site?.code||'')?'WCL':'Offices and others';
const plusMonths=(month,count)=>{let one=month;for(let i=0;i<count;i++)one=nextMonth(one);return one;};

export function createAnalytics({keep,now,payrollRead,fail,answer,showDay,showTime,rupees,number,sum,tally,top,monthWords,openOf,daysBetween,bandOf,SERVICE_BANDS,AGE_BANDS,MISSING_DETAILS}){
  // The parts a tab is made of, as dashboard.mjs makes them; 'trend' and 'grid' are drawn only here so far.
  const tiles=items=>({type:'tiles',items});
  const table=(title,columns,rows,more={})=>({type:'table',title,columns:columns.map(([key,label,num])=>({key,label,num:Boolean(num)})),rows,...more});
  const meter=(title,items,more={})=>({type:'meter',title,items,...more});
  const alerts=(title,items,more={})=>({type:'alerts',title,items,...more});
  const missing=(title,text,more={})=>({type:'missing',title,text,...more});
  const notKept=(title,text)=>missing(title,text,{kept:false});
  const columns=(title,series,rows,more={})=>({type:'columns',title,series,rows,...more});
  /** A line chart: one value for each month of each series, each point opening its list. */
  const trend=(title,labels,series,more={})=>({type:'trend',title,labels,series,...more});
  /** A grid of rows and columns, darker for a larger value, each box opening its list. */
  const grid=(title,cols,rows,more={})=>({type:'grid',title,columns:cols,rows,...more});

  /** What the page asked: how many months, which kind of work; the months themselves end with last month. */
  function periodOf(ctx,source){
    const asked=Number(source.get?source.get('months'):source.months),months=ANALYTICS_PERIODS.includes(asked)?asked:12;
    const kindAsked=String((source.get?source.get('kind'):source.kind)||'all'),kind=KINDS[kindAsked]?kindAsked:'all';
    const end=monthsBack(monthOf(ctx.today),2)[0],list=monthsBack(end,months);
    return {months,kind,end,list,from:list[0]+'-01',until:nextMonth(end)+'-01',label:`${monthWords(list[0])} – ${monthWords(end)}`};
  }
  const fits=(kind,group)=>kind==='driving'?group==='Drivers'||group==='Operators':kind==='others'?group==='Helpers'||group==='Other staff':true;
  const kindSql=KIND_SQL;
  const endOf=month=>nextMonth(month)+'-01';
  /** On the Employee Master at the end of the month: joined by then (or no joining date) and not gone before then.
      A person marked Left with no leaving date is never counted, as on the Dashboard. */
  const onBooksAt=(person,month)=>(!person.joined||person.joined<endOf(month))&&!(person.gone&&(!person.left||person.left<endOf(month)));
  const cameIn=(person,month)=>monthOf(person.joined)===month;
  const wentOut=(person,month)=>person.gone&&monthOf(person.left)===month;
  const inWindow=(day,w)=>Boolean(day)&&day>=w.from&&day<w.until;
  const early=person=>person.gone&&person.left&&person.joined&&person.joined<=person.left&&daysBetween(person.joined,person.left)<90;

  function peopleFigures(ctx,w,people){
    const head=w.list.map(month=>people.filter(person=>onBooksAt(person,month)).length);
    const joined=w.list.map(month=>people.filter(person=>cameIn(person,month)).length);
    const left=w.list.map(month=>people.filter(person=>wentOut(person,month)).length);
    const average=head.length?sum(head,value=>value)/head.length:0,exits=sum(left,value=>value);
    const rate=average?Math.round(exits/average*(12/w.months)*1000)/10:null;
    const leavers=people.filter(person=>person.gone&&inWindow(person.left,w));
    return {head,joined,left,average,exits,rate,leavers,early:leavers.filter(early),joiners:people.filter(person=>inWindow(person.joined,w)),noLeaveDate:people.filter(person=>person.gone&&!person.left)};
  }
  const scoped=(ctx,w)=>ctx.people.filter(person=>fits(w.kind,person.group));

  // ---- the readings of this page, kept for everybody --------------------------------------------------------------
  const finals=(ctx,w)=>keep(`a-final:${w.from}:${w.until}`,KEEP_MS,async()=>{
    const [months,weekdays]=await Promise.all([
      ctx.read('analytics: final marks by month',`SELECT site_id::text AS site_id,to_char(day,'YYYY-MM') AS month,${kindSql} AS kind,status,count(*)::int AS n
        FROM hr_dat_final WHERE day>=$1::date AND day<$2::date GROUP BY 1,2,3,4`,[w.from,w.until]),
      ctx.read('analytics: final marks by weekday',`SELECT site_id::text AS site_id,extract(isodow FROM day)::int AS dow,${kindSql} AS kind,
        count(*) FILTER (WHERE status=ANY($3::text[]))::int AS absent,count(*) FILTER (WHERE status=ANY($4::text[]))::int AS due
        FROM hr_dat_final WHERE day>=$1::date AND day<$2::date GROUP BY 1,2,3`,[w.from,w.until,ABSENT,DUE])]);
    if(!months||!weekdays)throw new Error('The locked Final Report could not be read.');
    return {months,weekdays};
  }).catch(()=>null);
  const requests=(ctx,w)=>keep(`a-requests:${w.from}`,KEEP_MS,async()=>{
    const [rows,types]=await Promise.all([
      ctx.read('analytics: leave and out duty',`SELECT r.id::text AS id,r.kind,r.code,x."employeeId" AS employee_id,x."employeeName" AS employee_name,x."siteId" AS site_id,
        x."fromDate" AS from_date,x."toDate" AS to_date,x.days,x."leaveTypeId" AS leave_type,x."outDutyDate" AS od_date,x."dutyType" AS duty_type
        FROM hr_records r,LATERAL jsonb_to_record(r.data) AS x("employeeId" text,"employeeName" text,"siteId" text,"fromDate" text,"toDate" text,days text,"leaveTypeId" text,
          "outDutyDate" text,"dutyType" text,"__importDraft" text)
        WHERE r.kind IN ('leaveRequests','outDutyRequests') AND r.status='APPROVED' AND COALESCE(x."__importDraft",'')<>'true'`),
      ctx.read('analytics: leave types',"SELECT id::text AS id,code,name FROM hr_records WHERE kind='leaveTypes'")]);
    if(!rows)throw new Error('The leave requests could not be read.');
    return {rows,types:new Map((types||[]).map(type=>[type.id,type.code||type.name]))};
  }).catch(()=>null);
  const trials=(ctx,w)=>keep(`a-trials:${w.from}`,KEEP_MS,async()=>{
    const rows=await ctx.read('analytics: trial forms',`SELECT r.id::text AS id,r.code,r.name,to_char(r.created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS month,x.stage,x.site,
        x.fields->>'Result' AS result,x.fields->>'Post applied for' AS post
      FROM hr_records r,LATERAL jsonb_to_record(r.data) AS x(stage text,site text,fields jsonb) WHERE r.kind='trialForms' AND r.code<>'SETTINGS' AND r.created_at>=$1::date - interval '1 day'`,[w.from]);
    if(!rows)throw new Error('The trial forms could not be read.');
    return rows;
  }).catch(()=>null);
  const money=(ctx,w)=>keep(`a-money:${w.from}`,KEEP_MS,async()=>{
    const [issued,recovered,running,increments,training]=await Promise.all([
      ctx.read('analytics: loans given',`SELECT site_id::text AS site_id,to_char(issue_date,'YYYY-MM') AS month,count(*)::int AS n,sum(amount)::float AS amount FROM hr_loans
        WHERE cancelled_at IS NULL AND approval_status='APPROVED' AND issue_date>=$1::date AND issue_date<$2::date GROUP BY 1,2`,[w.from,w.until]),
      ctx.read('analytics: loans recovered',`SELECT l.site_id::text AS site_id,r.month,sum(r.amount)::float AS amount FROM hr_loan_recoveries r JOIN hr_loans l ON l.id=r.loan_id
        WHERE r.removed_at IS NULL AND l.cancelled_at IS NULL AND l.approval_status='APPROVED' AND r.month>=$1 AND r.month<=$2 GROUP BY 1,2`,[w.list[0],w.end]),
      ctx.read('analytics: loans running',`SELECT l.site_id::text AS site_id,count(*)::int AS n,sum(l.amount)::float AS given,COALESCE(sum(r.recovered),0)::float AS recovered FROM hr_loans l
        LEFT JOIN (SELECT loan_id,sum(amount) AS recovered FROM hr_loan_recoveries WHERE removed_at IS NULL GROUP BY 1) r ON r.loan_id=l.id WHERE l.cancelled_at IS NULL AND l.approval_status='APPROVED' GROUP BY 1`),
      ctx.read('analytics: increments',`SELECT site_id::text AS site_id,effective_month AS month,count(*)::int AS n,sum(new_amount-old_amount)::float AS rise FROM hr_salary_increments
        WHERE status='APPROVED' AND effective_month>=$1 AND effective_month<=$2 GROUP BY 1,2`,[w.list[0],w.end]),
      ctx.read('analytics: paid training',`SELECT site_id::text AS site_id,to_char(from_date,'YYYY-MM') AS month,count(*)::int AS n,sum(amount)::float AS amount FROM hr_paid_trainings
        WHERE cancelled_at IS NULL AND from_date>=$1::date AND from_date<$2::date GROUP BY 1,2`,[w.from,w.until])]);
    return {issued,recovered,running,increments,training};
  });
  /* Salary sheets saved in Pulse-II, month by month, as the person's own Pulse-II login may see them. Pulse-II's
     Salary Processing holds sheets from November 2026; earlier months are not asked. */
  const SHEETS_FROM='2026-11';
  const sheets=(ctx,month)=>keep(`a-sheets:${String(ctx.profile?.actor||'').toLowerCase()}:${month}`,KEEP_MS,
    ()=>payrollRead(ctx.profile,'salary-processing','/api/salary',{month})).then(value=>({value}),error=>({error:error.message}));

  // ---- the days of a leave or out duty, month by month -------------------------------------------------------------
  /** The dates of one approved request that fall in the months shown, each with its share of a day (a half day leave
      of 0.5 over one date gives 0.5). At most 92 dates are walked. */
  function datesOf(row,w){
    const start=isoDate(row.kind==='leaveRequests'?row.from_date:row.od_date),stop=isoDate(row.to_date)||start;
    if(!start||stop<start)return [];
    const all=[];for(let day=start;day<=stop&&all.length<92;day=addDays(day,1))all.push(day);
    const typed=Number(row.days),share=row.kind==='leaveRequests'&&typed>0&&typed<all.length?typed/all.length:1;
    return all.filter(day=>inWindow(day,w)).map(day=>({day,share}));
  }
  const whatOf=row=>row.kind==='leaveRequests'?'leave':/vtc/i.test(row.duty_type||'')?'vtc':'od';
  function requestLines(ctx,w,read){
    return (read?.rows||[]).map(row=>{
      const siteId=ctx.siteOf(row.site_id,row.employee_id),person=ctx.base.byId.get(String(row.employee_id||''));
      return {...row,siteId,group:person?.group||'',name:row.employee_name||person?.name||'',what:whatOf(row),type:row.kind==='leaveRequests'?read.types.get(row.leave_type)||'Type not set':row.duty_type||'On duty',dates:datesOf(row,w)};
    }).filter(row=>row.dates.length&&ctx.inScope(row.siteId)&&(w.kind==='all'||(row.group?fits(w.kind,row.group):false)));
  }

  // ---- the band on top of every tab -------------------------------------------------------------------------------
  async function heroOf(ctx,w,people,final){
    const figures=peopleFigures(ctx,w,people),kind=w.kind==='all'?undefined:w.kind;
    const last=final?finalCounts(ctx,w,final,{month:w.end}):null;
    return [
      {label:'Active employees',value:people.filter(person=>!person.gone).length,note:`${figures.head.at(-1)} at the end of ${monthWords(w.end)}`,spark:figures.head,list:{k:'people',f:'active',...(kind?{group:kind}:{})}},
      {label:`Joined · left, ${w.months} months`,value:`${figures.joiners.length} · ${figures.leavers.length}`,note:`net ${figures.joiners.length-figures.leavers.length>0?'+':''}${figures.joiners.length-figures.leavers.length}`,spark:figures.joined,
        list:{k:'aPeople',f:'joined',from:w.list[0],to:w.end,kind:w.kind}},
      {label:'Attrition, yearly rate',value:pctText(figures.rate),note:'left ÷ average headcount',list:{k:'aPeople',f:'left',from:w.list[0],to:w.end,kind:w.kind}},
      {label:`Absent, ${monthWords(w.end)}`,value:last?pctText(pct(last.absent,last.due)):'—',note:last?'locked biometric days':'could not be read',list:last&&last.absent?{k:'aMarks',mark:'absent',from:w.end,to:w.end,kind:w.kind}:undefined},
    ];
  }

  /** The locked marks of the months shown: counted for the sites of the login (one site, one month, when asked). */
  function finalCounts(ctx,w,final,{site,month,region}={}){
    const rows=final.months.filter(row=>ctx.inScope(row.site_id)&&(!site||row.site_id===site)&&(!month||row.month===month)&&(w.kind==='all'||row.kind===w.kind)&&(!region||regionOf(ctx.sites.find(one=>one.id===row.site_id))===region));
    const of=codes=>sum(rows.filter(row=>codes.includes(row.status)),row=>row.n);
    return {all:sum(rows,row=>row.n),due:of(DUE),absent:of(ABSENT),present:of([...WORKED,...HALF]),pstar:of(['P*']),unsettled:of(UNSETTLED),leave:of(LEAVE)};
  }

  // ---- Overview -------------------------------------------------------------------------------------------------
  async function overview(ctx,w,people){
    const final=await finals(ctx,w),figures=peopleFigures(ctx,w,people),labels=w.list.map(monthWords),period={from:w.list[0],to:w.end,kind:w.kind};
    const out=[tiles([
      {label:`Headcount, end of ${monthWords(w.end)}`,value:figures.head.at(-1),note:`${figures.head.at(-1)-figures.head[0]>=0?'+':''}${figures.head.at(-1)-figures.head[0]} since ${monthWords(w.list[0])}`,list:{k:'aPeople',f:'head',from:w.end,to:w.end,kind:w.kind}},
      {label:'Joined',value:figures.joiners.length,note:`in ${w.months} months`,tone:'good',list:{k:'aPeople',f:'joined',...period}},
      {label:'Left',value:figures.leavers.length,note:`in ${w.months} months`,list:{k:'aPeople',f:'left',...period}},
      {label:'Attrition, yearly rate',value:pctText(figures.rate),note:'left ÷ average headcount',tone:figures.rate>=30?'bad':figures.rate>=20?'warn':'good',list:{k:'aPeople',f:'left',...period}},
      {label:'Left within 90 days',value:figures.early.length,note:figures.leavers.length?`${Math.round(figures.early.length/figures.leavers.length*100)}% of those who left`:'of joining',tone:figures.early.length?'warn':'good',list:{k:'aPeople',f:'early',...period}},
      {label:'Marked Left, no leaving date',value:figures.noLeaveDate.length,note:'not in any month above',tone:figures.noLeaveDate.length?'warn':'good',list:{k:'aPeople',f:'noLeaveDate',kind:w.kind}},
    ])];
    out.push(trend('Headcount, month by month',labels,[{name:'Headcount',values:figures.head,lists:w.list.map(month=>({k:'aPeople',f:'head',from:month,to:month,kind:w.kind}))}],
      {width:'wide',note:'On the Employee Master at the end of each month: joined by then and not left before then.'}));
    out.push(alerts('What stands out',findings(ctx,w,people,final),{width:'narrow',empty:'Nothing stands out in these months.'}));
    out.push(columns('Joined and left, month by month',['Joined','Left'],w.list.map((month,index)=>({label:monthWords(month),values:[figures.joined[index],figures.left[index]],
      lists:[{k:'aPeople',f:'joined',from:month,to:month,kind:w.kind},{k:'aPeople',f:'left',from:month,to:month,kind:w.kind}]})),{width:'half',note:'By the date of joining and the leaving date.'}));
    out.push(siteTable(ctx,w,people,final,'Sites side by side',{width:'half'}));
    return out;
  }
  function siteTable(ctx,w,people,final,title,more={}){
    const rows=ctx.sites.map(site=>{
      const here=people.filter(person=>person.siteId===site.id),figures=peopleFigures(ctx,w,here),marks=final?finalCounts(ctx,w,final,{site:site.id}):null,period={from:w.list[0],to:w.end,kind:w.kind,site:site.id};
      return {site:site.name,head:figures.head.at(-1),joined:figures.joiners.length,left:figures.leavers.length,rate:figures.rate===null?'':pctText(figures.rate),early:figures.early.length,
        absent:marks&&marks.due?pctText(pct(marks.absent,marks.due)):'',tone:figures.rate>=30?'bad':figures.rate>=20?'warn':figures.rate===null?'':'good',
        list:{k:'aPeople',f:'head',from:w.end,to:w.end,kind:w.kind,site:site.id},
        lists:{head:{k:'aPeople',f:'head',from:w.end,to:w.end,kind:w.kind,site:site.id},joined:{k:'aPeople',f:'joined',...period},left:{k:'aPeople',f:'left',...period},rate:{k:'aPeople',f:'left',...period},
          early:{k:'aPeople',f:'early',...period},absent:{k:'aMarks',mark:'absent',from:w.list[0],to:w.end,kind:w.kind,site:site.id}}};
    }).filter(row=>row.head||row.joined||row.left);
    const all=peopleFigures(ctx,w,people),marks=final?finalCounts(ctx,w,final):null;
    return table(title,[['site','Site'],['head','Headcount',1],['joined','Joined',1],['left','Left',1],['rate','Attrition',1],['early','Left within 90 days',1],['absent','Absent',1]],rows,
      {bar:'head',toneKey:'rate',total:rows.length>1?{site:`All ${rows.length} sites`,head:all.head.at(-1),joined:all.joiners.length,left:all.leavers.length,rate:pctText(all.rate),early:all.early.length,absent:marks&&marks.due?pctText(pct(marks.absent,marks.due)):''}:null,
        totalLists:{head:{k:'aPeople',f:'head',from:w.end,to:w.end,kind:w.kind},joined:{k:'aPeople',f:'joined',from:w.list[0],to:w.end,kind:w.kind},left:{k:'aPeople',f:'left',from:w.list[0],to:w.end,kind:w.kind},
          early:{k:'aPeople',f:'early',from:w.list[0],to:w.end,kind:w.kind},absent:{k:'aMarks',mark:'absent',from:w.list[0],to:w.end,kind:w.kind}},
        note:'Attrition is a yearly rate: left in these months ÷ the average headcount × 12 ÷ the months. Absent: A and MP of the locked biometric days to work.',...more});
  }
  /** A few plain sentences worked out from the figures above, each opening the people it is about. */
  function findings(ctx,w,people,final){
    const out=[],period={from:w.list[0],to:w.end,kind:w.kind},all=peopleFigures(ctx,w,people);
    const bySite=ctx.sites.map(site=>({site,figures:peopleFigures(ctx,w,people.filter(person=>person.siteId===site.id))})).filter(one=>one.figures.average>=20&&one.figures.rate!==null);
    if(bySite.length>1&&all.rate!==null){
      const worst=[...bySite].sort((a,b)=>b.figures.rate-a.figures.rate)[0];
      if(worst.figures.rate>all.rate)out.push({text:`${worst.site.name} loses people fastest`,sub:`${pctText(worst.figures.rate)} a year against ${pctText(all.rate)} for all your sites`,n:worst.figures.leavers.length,unit:'left',tone:worst.figures.rate>=30?'bad':'warn',list:{k:'aPeople',f:'left',...period,site:worst.site.id}});
    }
    if(all.leavers.length&&all.early.length)out.push({text:`${Math.round(all.early.length/all.leavers.length*100)}% of those who left went within 90 days of joining`,sub:'early leavers, by joining and leaving date',n:all.early.length,unit:'people',tone:'warn',list:{k:'aPeople',f:'early',...period}});
    if(all.joiners.length&&all.leavers.length)out.push({text:all.joiners.length>=all.leavers.length?`${all.joiners.length-all.leavers.length} more joined than left`:`${all.leavers.length-all.joiners.length} more left than joined`,sub:`${all.joiners.length} joined, ${all.leavers.length} left in ${w.months} months`,n:all.joiners.length-all.leavers.length,unit:'net',tone:all.joiners.length>=all.leavers.length?'good':'bad',list:{k:'aPeople',f:all.joiners.length>=all.leavers.length?'joined':'left',...period}});
    if(final){
      const sites=ctx.sites.map(site=>({site,marks:finalCounts(ctx,w,final,{site:site.id,month:w.end})})).filter(one=>one.marks.due>=100);
      const worst=sites.sort((a,b)=>b.marks.absent/b.marks.due-a.marks.absent/a.marks.due)[0];
      if(worst&&worst.marks.absent)out.push({text:`Absence is highest at ${worst.site.name}`,sub:`${pctText(pct(worst.marks.absent,worst.marks.due))} of its locked days to work in ${monthWords(w.end)} were A or MP`,n:worst.marks.absent,unit:'days',tone:pct(worst.marks.absent,worst.marks.due)>=10?'bad':'warn',list:{k:'aMarks',mark:'absent',from:w.end,to:w.end,kind:w.kind,site:worst.site.id}});
    }
    const active=people.filter(person=>!person.gone),noHours=active.filter(person=>!person.hours);
    if(noHours.length)out.push({text:`${noHours.length} active people have no working hours`,sub:'their biometric days are HM until the hours are filled',n:noHours.length,unit:'people',tone:'warn',list:{k:'people',f:'noHours',...(w.kind==='all'?{}:{group:w.kind})}});
    if(all.noLeaveDate.length)out.push({text:`${all.noLeaveDate.length} people are marked Left with no leaving date`,sub:'they are in no month of these figures until the date is filled',n:all.noLeaveDate.length,unit:'people',tone:'warn',list:{k:'aPeople',f:'noLeaveDate',kind:w.kind}});
    return out.slice(0,6);
  }

  // ---- Workforce mix --------------------------------------------------------------------------------------------
  function workforce(ctx,w,people){
    const active=people.filter(person=>!person.gone),group=w.kind==='all'?{}:{group:w.kind},today=ctx.today;
    const groups=['Drivers','Operators','Helpers','Other staff'];
    const rows=ctx.sites.map(site=>{const here=active.filter(person=>person.siteId===site.id),count=tally(here,person=>person.group);
      return {site:site.name,...Object.fromEntries(groups.map(one=>[one,count.get(one)||0])),total:here.length,list:{k:'people',f:'active',site:site.id,...group},
        lists:{...Object.fromEntries(groups.map(one=>[one,{k:'people',f:'active',site:site.id,group:one}])),total:{k:'people',f:'active',site:site.id,...group}}};}).filter(row=>row.total);
    const out=[table('Who works where, by kind of work',[['site','Site'],...groups.map(one=>[one,one,1]),['total','Total',1]],rows,{bar:'total',
      total:rows.length>1?{site:`All ${rows.length} sites`,...Object.fromEntries(groups.map(one=>[one,sum(rows,row=>row[one])])),total:sum(rows,row=>row.total)}:null,
      totalLists:{...Object.fromEntries(groups.map(one=>[one,{k:'people',f:'active',group:one}])),total:{k:'people',f:'active',...group}},note:'Active employees. Kind of work is read from the designation and category.'})];
    const served=active.filter(person=>person.joined&&person.joined<=today),born=active.filter(person=>person.dob);
    out.push(meter('Length of service',SERVICE_BANDS.map(([label])=>({label,value:served.filter(person=>bandOf(SERVICE_BANDS,daysBetween(person.joined,today))===label).length,list:{k:'people',f:'active',service:label,...group}})),
      {width:'half',note:active.length>served.length?`${active.length-served.length} active people have no date of joining on record.`:''}));
    out.push(meter('Age',AGE_BANDS.map(([label])=>({label,value:born.filter(person=>bandOf(AGE_BANDS,daysBetween(person.dob,today)/365.25)===label).length,list:{k:'people',f:'active',age:label,...group}})),
      {width:'half',note:active.length>born.length?`${active.length-born.length} active people have no date of birth on record.`:''}));
    out.push(meter('Salary scheme',top(tally(active,person=>person.scheme||'Not set'),8).map(([label,value])=>({label,value,tone:label==='Not set'?'warn':'',list:{k:'people',f:'active',scheme:String(label).slice(0,120),...group}})),{width:'half'}));
    out.push(meter('Largest departments',top(tally(active,person=>person.department||'Not set'),10).map(([label,value])=>({label,value,tone:label==='Not set'?'warn':'',list:{k:'people',f:'active',department:String(label).slice(0,120),...group}})),{width:'half'}));
    out.push(meter('Largest designations',top(tally(active,person=>person.designation||'Not set'),12).map(([label,value])=>({label,value,tone:label==='Not set'?'warn':'',list:{k:'people',f:'active',designation:String(label).slice(0,120),...group}})),{width:'full'}));
    return out;
  }

  // ---- Attrition & retention ------------------------------------------------------------------------------------
  function attrition(ctx,w,people){
    const figures=peopleFigures(ctx,w,people),period={from:w.list[0],to:w.end,kind:w.kind},labels=w.list.map(monthWords);
    const out=[tiles([
      {label:'Left',value:figures.leavers.length,note:`in ${w.months} months`,list:{k:'aPeople',f:'left',...period}},
      {label:'Attrition, yearly rate',value:pctText(figures.rate),note:`average headcount ${Math.round(figures.average)}`,tone:figures.rate>=30?'bad':figures.rate>=20?'warn':'good',list:{k:'aPeople',f:'left',...period}},
      {label:'Left within 90 days',value:figures.early.length,note:'of joining',tone:figures.early.length?'warn':'good',list:{k:'aPeople',f:'early',...period}},
      {label:'Drivers & operators who left',value:figures.leavers.filter(person=>fits('driving',person.group)).length,note:'of those who left',list:{k:'aPeople',f:'left',...period,kind:'driving'}},
      {label:'Joined and already left',value:figures.joiners.filter(person=>person.gone).length,note:`of ${figures.joiners.length} who joined in these months`,tone:figures.joiners.some(person=>person.gone)?'warn':'good',list:{k:'aPeople',f:'joinedGone',...period}},
      {label:'Marked Left, no leaving date',value:figures.noLeaveDate.length,note:'counted in no month',tone:figures.noLeaveDate.length?'warn':'good',list:{k:'aPeople',f:'noLeaveDate',kind:w.kind}},
    ])];
    const regions=[...new Set(ctx.sites.map(regionOf))].sort();
    out.push(trend('Attrition by month, yearly rate',labels,regions.map(region=>{const here=people.filter(person=>regionOf(ctx.sites.find(site=>site.id===person.siteId))===region),one=peopleFigures(ctx,w,here);
      return {name:region,values:w.list.map((month,index)=>one.head[index]?Math.round(one.left[index]/one.head[index]*1200*10)/10:0),lists:w.list.map(month=>({k:'aPeople',f:'left',from:month,to:month,kind:w.kind,region}))};}).filter(series=>series.values.some(Boolean)||regions.length===1),
      {width:'wide',unit:'%',note:'Left in the month × 12 ÷ the headcount at its end. A point opens the people who left that month.'}));
    out.push(meter('Service when they left',EXIT_BANDS.map(([label])=>({label,value:figures.leavers.filter(person=>person.joined&&person.joined<=person.left&&bandOf(EXIT_BANDS,daysBetween(person.joined,person.left))===label).length,list:{k:'aPeople',f:'exitBand',band:label,...period}})),
      {width:'narrow',note:(count=>count?`${count} who left have no usable date of joining.`:'')(figures.leavers.filter(person=>!person.joined||person.joined>person.left).length)}));
    // Who is still here: the joiners of each month, and how many of them are not gone 1, 3, 6 and 12 months later.
    const cohortRows=w.list.map(month=>{
      const joiners=people.filter(person=>cameIn(person,month));
      return {label:`${monthWords(month)} · ${joiners.length} joined`,cells:COHORT_STEPS.map(after=>{const at=endOf(plusMonths(month,after-1));
        if(at>ctx.today||!joiners.length)return null;
        return pct(joiners.filter(person=>!person.gone||(person.left&&person.left>=at)).length,joiners.length);}),
        lists:COHORT_STEPS.map(after=>({k:'aPeople',f:'cohort',month,after:String(after),kind:w.kind}))};
    }).filter(row=>!row.label.endsWith(' 0 joined'))
      // A box opens a list only when somebody left: 100% stayed has nobody behind it.
      .map(row=>({...row,lists:row.lists.map((spec,index)=>row.cells[index]===null||row.cells[index]===100?null:spec)}));
    out.push(grid('Who is still here, by month of joining',COHORT_STEPS.map(after=>after===1?'After 1 month':`After ${after} months`),cohortRows,
      {unit:'%',low:'fewer stayed',high:'more stayed',empty:'Nobody joined in these months.',note:'Share of each month\'s joiners not gone by then. A box opens those who left. A month not reached yet is blank.'}));
    out.push(siteTable(ctx,w,people,null,'Attrition, site-wise'));
    out.push(notKept('Reason for leaving','The Employee Master keeps Status LEFT and the leaving date only, so why people leave cannot be shown. A reason chosen when a person is set to LEFT would let this tab show it.'));
    return out;
  }

  // ---- Attendance -----------------------------------------------------------------------------------------------
  async function attendance(ctx,w){
    const final=await finals(ctx,w);
    if(!final)return [missing('Attendance','The locked biometric days could not be read just now. Press Refresh in a minute.')];
    const all=finalCounts(ctx,w,final),last=finalCounts(ctx,w,final,{month:w.end}),period={from:w.list[0],to:w.end,kind:w.kind},labels=w.list.map(monthWords);
    const out=[tiles([
      {label:`Absent, ${monthWords(w.end)}`,value:pctText(pct(last.absent,last.due)),note:`${last.absent} of ${last.due} days to work`,tone:pct(last.absent,last.due)>=10?'bad':pct(last.absent,last.due)>=6?'warn':'good',list:{k:'aMarks',mark:'absent',from:w.end,to:w.end,kind:w.kind}},
      {label:`Absent, ${w.months} months`,value:pctText(pct(all.absent,all.due)),note:`${all.absent} days, A and MP`,list:{k:'aMarks',mark:'absent',...period}},
      {label:'Present',value:pctText(pct(all.present,all.due)),note:'P, P* and HD of the days to work',tone:'good',list:{k:'aMarks',mark:'present',...period}},
      {label:'Corrected to P*',value:all.pstar,note:'by the Directors\' OTP',list:{k:'aMarks',mark:'pstar',...period}},
      {label:'Not settled (DO, HM)',value:all.unsettled,note:'machine had no log, or no working hours',tone:all.unsettled?'warn':'good',list:{k:'aMarks',mark:'unsettled',...period}},
      {label:'Leave days',value:all.leave,note:'PL, L, comp off on locked days',list:{k:'aMarks',mark:'leave',...period}},
    ])];
    const monthly=w.list.map(month=>finalCounts(ctx,w,final,{month}));
    out.push(trend('Absent by month',labels,[{name:'Absent',values:monthly.map(one=>pct(one.absent,one.due)||0),lists:w.list.map(month=>({k:'aMarks',mark:'absent',from:month,to:month,kind:w.kind}))}],
      {width:'wide',unit:'%',note:'A and MP as a share of the locked days to work (P, P*, HD, A, MP, DO, HM). A month with no locked day shows 0.'}));
    out.push(columns('Locked days, by month',['Present','Absent'],w.list.map((month,index)=>({label:monthWords(month),values:[monthly[index].present,monthly[index].absent],
      lists:[{k:'aMarks',mark:'present',from:month,to:month,kind:w.kind},{k:'aMarks',mark:'absent',from:month,to:month,kind:w.kind}]})),{width:'narrow'}));
    const rows=ctx.sites.map(site=>{const one=finalCounts(ctx,w,final,{site:site.id}),here={...period,site:site.id};
      return {site:site.name,due:one.due,present:one.present,absent:one.absent,rate:pctText(pct(one.absent,one.due)),pstar:one.pstar,unsettled:one.unsettled,leave:one.leave,tone:pct(one.absent,one.due)>=10?'bad':pct(one.absent,one.due)>=6?'warn':'good',
        list:{k:'aMarks',mark:'due',...here},lists:Object.fromEntries([['due','due'],['present','present'],['absent','absent'],['rate','absent'],['pstar','pstar'],['unsettled','unsettled'],['leave','leave']].map(([key,mark])=>[key,{k:'aMarks',mark,...here}]))};}).filter(row=>row.due||row.leave);
    out.push(table('Locked biometric days, site-wise',[['site','Site'],['due','Days to work',1],['present','Present',1],['absent','Absent',1],['rate','Absent %',1],['pstar','P*',1],['unsettled','DO, HM',1],['leave','Leave',1]],rows,
      {toneKey:'rate',bar:'due',empty:'No biometric day of these months is locked at your sites.',note:'Only days locked in Rectification › Final Report are counted. Drivers and operators on Pulse-II trip cards are marked there and are mostly not here.'}));
    const days=ctx.sites.map(site=>{const here=final.weekdays.filter(row=>row.site_id===site.id&&(w.kind==='all'||row.kind===w.kind));
      return {label:site.name,site:site.id,cells:WEEKDAYS.map((_,index)=>{const day=here.filter(row=>row.dow===index+1),due=sum(day,row=>row.due);return due?pct(sum(day,row=>row.absent),due):null;}),
        lists:WEEKDAYS.map((_,index)=>({k:'aMarks',mark:'absent',...period,site:site.id,dow:String(index+1)}))};}).filter(row=>row.cells.some(cell=>cell!==null));
    out.push(grid('Absent by day of the week',WEEKDAYS,days,{unit:'%',low:'fewer absent',high:'more absent',empty:'No biometric day of these months is locked at your sites.',note:'A and MP as a share of the days to work on that weekday. A box opens the people.'}));
    out.push(notKept('Late coming and shifts','From 1 November 2026 the first In to the last Out is Present whatever the hours, so no late mark is kept for site staff, and the DAT days carry no shift.'));
    return out;
  }

  // ---- Leave & OD -----------------------------------------------------------------------------------------------
  async function leaveTab(ctx,w){
    const read=await requests(ctx,w);
    if(!read)return [missing('Leave & OD','The leave and out duty requests could not be read just now. Press Refresh in a minute.')];
    const lines=requestLines(ctx,w,read),days=(rows,month)=>Math.round(sum(rows,row=>sum(row.dates.filter(one=>!month||monthOf(one.day)===month),one=>one.share))*10)/10;
    const of=what=>lines.filter(row=>row.what===what),period={from:w.list[0],to:w.end,kind:w.kind};
    const leave=of('leave'),od=of('od'),vtc=of('vtc');
    const out=[tiles([
      {label:'Leave days',value:days(leave),note:`${leave.length} approved leaves`,list:{k:'aLeave',what:'leave',...period}},
      {label:'People on leave',value:new Set(leave.map(row=>row.employee_id)).size,note:`at least one day in ${w.months} months`,list:{k:'aLeave',what:'leave',...period}},
      {label:'Out duty days',value:days(od),note:`${od.length} approved OD`,list:{k:'aLeave',what:'od',...period}},
      {label:'VTC training days',value:days(vtc),note:`${vtc.length} approved, never paid`,list:{k:'aLeave',what:'vtc',...period}},
      {label:`Leave days, ${monthWords(w.end)}`,value:days(leave,w.end),note:'last month shown',list:{k:'aLeave',what:'leave',from:w.end,to:w.end,kind:w.kind}},
      {label:'Leave a person',value:leave.length?Math.round(days(leave)/new Set(leave.map(row=>row.employee_id)).size*10)/10:0,note:'days, of those who took leave',list:{k:'aLeave',what:'leave',...period}},
    ])];
    out.push(columns('Days away, month by month',['Leave','Out duty','VTC'],w.list.map(month=>({label:monthWords(month),values:[days(leave,month),days(od,month),days(vtc,month)],
      lists:['leave','od','vtc'].map(what=>({k:'aLeave',what,from:month,to:month,kind:w.kind}))})),{width:'wide',note:'Approved requests only, by the dates they cover. A half day counts as half.'}));
    out.push(meter('Leave by type',top(tally(leave.flatMap(row=>row.dates.map(()=>row.type)),type=>type),8).map(([label])=>({label,value:days(leave.filter(row=>row.type===label)),list:{k:'aLeave',what:'leave',type:String(label).slice(0,120),...period}})),{width:'narrow'}));
    const rows=ctx.sites.map(site=>{const here=lines.filter(row=>row.siteId===site.id),one=what=>here.filter(row=>row.what===what),sited={...period,site:site.id};
      return {site:site.name,leave:days(one('leave')),people:new Set(one('leave').map(row=>row.employee_id)).size,od:days(one('od')),vtc:days(one('vtc')),
        list:{k:'aLeave',what:'leave',...sited},lists:{leave:{k:'aLeave',what:'leave',...sited},people:{k:'aLeave',what:'leave',...sited},od:{k:'aLeave',what:'od',...sited},vtc:{k:'aLeave',what:'vtc',...sited}}};}).filter(row=>row.leave||row.od||row.vtc);
    out.push(table('Leave and out duty, site-wise',[['site','Site'],['leave','Leave days',1],['people','People on leave',1],['od','Out duty days',1],['vtc','VTC days',1]],rows,{bar:'leave',empty:'No approved leave or out duty in these months at your sites.'}));
    return out;
  }

  // ---- Pay & cost -----------------------------------------------------------------------------------------------
  async function cost(ctx,w){
    if(!(ctx.profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))return [missing('Pay & cost','Payroll Management is not assigned to your login, so the salary figures are not shown.')];
    const asked=w.list.filter(month=>month>=SHEETS_FROM),read=await Promise.all(asked.map(month=>sheets(ctx,month)));
    const kept=await money(ctx,w),scope=rows=>(rows||[]).filter(row=>ctx.inScope(row.site_id||'')),labels=w.list.map(monthWords);
    const runsOf=index=>(read[index]?.value?.runs||[]).filter(run=>run?.totals&&Object.keys(run.totals).length);
    const months=asked.map((month,index)=>({month,runs:runsOf(index),error:read[index]?.error}));
    const lastSheet=[...months].reverse().find(one=>one.runs.length),totals=one=>({gross:sum(one.runs,run=>run.totals.gross),toPay:sum(one.runs,run=>run.totals.toPay),people:sum(one.runs,run=>run.totals.employees)});
    const running=scope(kept.running),given=sum(running,row=>row.given),back=sum(running,row=>row.recovered);
    const out=[tiles([
      {label:lastSheet?`Gross, ${monthWords(lastSheet.month)}`:'Gross of saved sheets',value:lastSheet?rupees(totals(lastSheet).gross):'—',note:lastSheet?`${totals(lastSheet).people} people · ${lastSheet.runs.length} sheets`:months.find(one=>one.error)?.error||'no sheet saved in these months',list:lastSheet?{k:'aSheets',month:lastSheet.month}:undefined},
      {label:lastSheet?`To pay, ${monthWords(lastSheet.month)}`:'To pay',value:lastSheet?rupees(totals(lastSheet).toPay):'—',note:lastSheet&&totals(lastSheet).people?`${rupees(totals(lastSheet).toPay/totals(lastSheet).people)} a person`:'',list:lastSheet?{k:'aSheets',month:lastSheet.month}:undefined},
      {label:'Loans still to recover',value:kept.running?rupees(given-back):'—',note:kept.running?`${sum(running,row=>row.n)} loans and advances running`:'could not be read',tone:'warn',list:{k:'loans'}},
      {label:`Loans given, ${w.months} months`,value:kept.issued?rupees(sum(scope(kept.issued),row=>row.amount)):'—',note:kept.issued?`${sum(scope(kept.issued),row=>row.n)} given`:'could not be read',list:{k:'loans'}},
      {label:'Increments approved',value:kept.increments?sum(scope(kept.increments),row=>row.n):'—',note:kept.increments?`${rupees(sum(scope(kept.increments),row=>row.rise))} more a month, in all`:'could not be read',list:{k:'aIncrements',from:w.list[0],to:w.end}},
      {label:`Paid training, ${w.months} months`,value:kept.training?rupees(sum(scope(kept.training),row=>row.amount)):'—',note:kept.training?`${sum(scope(kept.training),row=>row.n)} forms`:'could not be read',list:{k:'training'}},
    ])];
    if(months.some(one=>one.runs.length))out.push(columns('Salary sheets, month by month',['Gross','To pay'],months.map(one=>({label:monthWords(one.month),values:[Math.round(totals(one).gross),Math.round(totals(one).toPay)],
      lists:[{k:'aSheets',month:one.month},{k:'aSheets',month:one.month}]})),{width:'half',note:`Read from Pulse-II's Salary Processing as your own Pulse-II login may see it (the Site filter above does not apply), from ${monthWords(SHEETS_FROM)}, when its sheets start.`}));
    else out.push(missing('Salary sheets, month by month',months.find(one=>one.error)?.error||`No salary sheet is saved in Pulse-II for these months (its sheets start in ${monthWords(SHEETS_FROM)}).`,{width:'half'}));
    const issued=w.list.map(month=>sum(scope(kept.issued).filter(row=>row.month===month),row=>row.amount)),recovered=w.list.map(month=>sum(scope(kept.recovered).filter(row=>row.month===month),row=>row.amount));
    out.push(trend('Loans given and recovered, month by month',labels,[{name:'Given',values:issued.map(Math.round),lists:w.list.map(()=>({k:'loans'}))},{name:'Recovered',values:recovered.map(Math.round),lists:w.list.map(()=>({k:'loans'}))}],
      {width:'half',unit:'₹',note:'Loans, advances and salary advances of Payroll Management › Loan and Advances, not cancelled.'}));
    if(lastSheet){
      const bySite=new Map();for(const run of lastSheet.runs){const list=bySite.get(run.site)||[];list.push(run);bySite.set(run.site,list);}
      out.push(table(`Cost a person, site-wise · ${monthWords(lastSheet.month)}`,[['site','Site'],['people','People',1],['gross','Gross',1],['toPay','To pay',1],['each','To pay a person',1]],[...bySite].map(([site,list])=>{const people=sum(list,run=>run.totals.employees),pay=sum(list,run=>run.totals.toPay);
        return {site,people,gross:rupees(sum(list,run=>run.totals.gross)),toPay:rupees(pay),each:people?rupees(pay/people):'',list:{k:'aSheets',month:lastSheet.month,name:String(site).slice(0,120)},
          lists:Object.fromEntries(['people','gross','toPay','each'].map(key=>[key,{k:'aSheets',month:lastSheet.month,name:String(site).slice(0,120)}]))};}),{note:'The saved sheets of the month, HPC and Non-HPC together.'}));
    }
    return out;
  }

  // ---- Hiring funnel --------------------------------------------------------------------------------------------
  async function hiring(ctx,w,people){
    const read=await trials(ctx,w);
    const keys=new Set(ctx.sites.flatMap(site=>[String(site.code||'').toLowerCase(),String(site.name||'').toLowerCase()]));
    const mine=(read||[]).filter(row=>w.list.includes(row.month)&&(ctx.everything||keys.has(String(row.site||'').toLowerCase())));
    const period={from:w.list[0],to:w.end},passed=mine.filter(row=>row.result==='PASS'),cleared=mine.filter(row=>row.stage==='CLEARED'),rejected=mine.filter(row=>row.stage==='REJECTED');
    const joiners=peopleFigures(ctx,w,people).joiners;
    if(!read)return [missing('Hiring funnel','The trial forms could not be read just now. Press Refresh in a minute.')];
    const out=[tiles([
      {label:'Trial forms',value:mine.length,note:`made in ${w.months} months`,list:{k:'aTrials',...period}},
      {label:'Passed the trial',value:passed.length,note:mine.length?`${Math.round(passed.length/mine.length*100)}% of the forms`:'',tone:'good',list:{k:'aTrials',...period,result:'PASS'}},
      {label:'Failed',value:mine.filter(row=>row.result==='FAIL').length,note:'result FAIL',list:{k:'aTrials',...period,result:'FAIL'}},
      {label:'Cleared by the Directors',value:cleared.length,note:passed.length?`${Math.round(cleared.length/passed.length*100)}% of those who passed`:'',tone:'good',list:{k:'aTrials',...period,stage:'CLEARED'}},
      {label:'Rejected on the way',value:rejected.length,note:'at any approval step',tone:rejected.length?'warn':'good',list:{k:'aTrials',...period,stage:'REJECTED'}},
      {label:'Joined',value:joiners.length,note:'any route, by date of joining',list:{k:'aPeople',f:'joined',...period,kind:w.kind}},
    ])];
    out.push({type:'steps',title:'From trial form to Directors\' clearance',width:'half',items:[
      {label:'Trial forms',value:mine.length,list:{k:'aTrials',...period}},{label:'Result entered',value:mine.filter(row=>row.result).length,list:{k:'aTrials',...period,result:'any'}},
      {label:'Passed',value:passed.length,tone:'good',list:{k:'aTrials',...period,result:'PASS'}},{label:'Cleared by the Directors',value:cleared.length,tone:'good',list:{k:'aTrials',...period,stage:'CLEARED'}}],
      note:'A trial person is known by the TF form number until joining, so a joining is not yet linked to its trial form here.'});
    const posts=top(tally(mine,row=>(String(row.post||'').match(POST_CLASSES)?.[1]||row.post||'Not written').toUpperCase()),8);
    out.push(meter('Pass rate by post applied for',posts.map(([label,count])=>{const here=mine.filter(row=>(String(row.post||'').match(POST_CLASSES)?.[1]||row.post||'Not written').toUpperCase()===label);
      return {label:`${label} · ${count} forms`,value:here.length?Math.round(here.filter(row=>row.result==='PASS').length/here.length*100):0,list:{k:'aTrials',...period,post:String(label).slice(0,120)}};}),{width:'half',note:'Per cent who passed, of the forms of each post.'}));
    out.push(columns('Trial forms, month by month',['Forms','Passed','Cleared'],w.list.map(month=>{const here=mine.filter(row=>row.month===month);
      return {label:monthWords(month),values:[here.length,here.filter(row=>row.result==='PASS').length,here.filter(row=>row.stage==='CLEARED').length],
        lists:[{k:'aTrials',from:month,to:month},{k:'aTrials',from:month,to:month,result:'PASS'},{k:'aTrials',from:month,to:month,stage:'CLEARED'}]};}),{width:'full'}));
    const sites=[...new Set(mine.map(row=>row.site||'Site not written'))].sort();
    out.push(table('Trial forms, site-wise',[['site','Site'],['forms','Forms',1],['passed','Passed',1],['rate','Pass %',1],['cleared','Cleared',1],['rejected','Rejected',1]],sites.map(site=>{
      const here=mine.filter(row=>(row.site||'Site not written')===site),name=String(site).slice(0,120),pass=here.filter(row=>row.result==='PASS').length;
      return {site,forms:here.length,passed:pass,rate:here.length?Math.round(pass/here.length*100)+'%':'',cleared:here.filter(row=>row.stage==='CLEARED').length,rejected:here.filter(row=>row.stage==='REJECTED').length,list:{k:'aTrials',...period,name},
        lists:{forms:{k:'aTrials',...period,name},passed:{k:'aTrials',...period,name,result:'PASS'},rate:{k:'aTrials',...period,name},cleared:{k:'aTrials',...period,name,stage:'CLEARED'},rejected:{k:'aTrials',...period,name,stage:'REJECTED'}}};}),
      {empty:'No trial form was made in these months at your sites.',note:'Trial forms are of drivers and operators: the Kind of work filter does not change this tab.'}));
    return out;
  }

  // ---- Data health ----------------------------------------------------------------------------------------------
  function quality(ctx,w,people){
    const active=people.filter(person=>!person.gone),group=w.kind==='all'?{}:{group:w.kind},details=MISSING_GRID.map(key=>MISSING_DETAILS.find(([name])=>name===key)).filter(Boolean);
    const out=[tiles(details.slice(0,6).map(([key,label,test])=>{const n=active.filter(test).length,share=pct(n,active.length);
      return {label:`No ${detailWords(label)}`,value:n,note:active.length?`${pctText(share)} of active people`:'',tone:share>=15?'bad':share>=5?'warn':'good',list:{k:'people',f:key,...group}};}))];
    const rows=ctx.sites.map(site=>{const here=active.filter(person=>person.siteId===site.id);
      return {label:`${site.name} · ${here.length}`,cells:details.map(([,,test])=>here.length?pct(here.filter(test).length,here.length):null),lists:details.map(([key])=>({k:'people',f:key,site:site.id,...group}))};}).filter(row=>!row.label.endsWith(' · 0'));
    out.push(grid('Details missing, site-wise',details.map(([,label])=>label),rows,{unit:'%',low:'complete',high:'more missing',empty:'Nobody is active at your sites.',
      note:'Share of each site\'s active people with the detail blank, read as the Employee Master reads it (the line first, then its workbook columns). A box opens the people to fix.'}));
    const noLeave=people.filter(person=>person.gone&&!person.left);
    out.push(table('Why it matters',[['what','Detail missing'],['effect','What it holds up'],['n','People',1]],[
      {what:'Bank account',effect:'The salary bank file leaves them out',n:active.filter(person=>!person.bank).length,list:{k:'people',f:'noBank',...group}},
      {what:'Working hours',effect:'Their biometric days are HM until filled',n:active.filter(person=>!person.hours).length,list:{k:'people',f:'noHours',...group}},
      {what:'Date of joining',effect:'Missing from length of service and retention',n:active.filter(person=>!person.joined).length,list:{k:'people',f:'noJoinDate',...group}},
      {what:'Leaving date (status Left)',effect:'Counted in no month of Attrition',n:noLeave.length,list:{k:'aPeople',f:'noLeaveDate',kind:w.kind}},
      {what:'UAN',effect:'PF cannot be paid to their account',n:active.filter(person=>!person.uan).length,list:{k:'people',f:'noUan',...group}}].map(row=>({...row,lists:{n:row.list}})),{width:'full'}));
    return out;
  }

  // ---- the page --------------------------------------------------------------------------------------------------
  const TAB_READS={overview,workforce:(ctx,w,people)=>workforce(ctx,w,people),attrition:(ctx,w,people)=>attrition(ctx,w,people),attendance:(ctx,w)=>attendance(ctx,w),
    leave:(ctx,w)=>leaveTab(ctx,w),cost:(ctx,w)=>cost(ctx,w),hiring,quality:(ctx,w,people)=>quality(ctx,w,people)};
  async function tab(ctx,params){
    const key=String(params.get('tab')||'overview');
    if(!TAB_READS[key])fail('Choose a tab of HR Analytics.');
    const w=periodOf(ctx,params),people=scoped(ctx,w);
    const sections=await TAB_READS[key](ctx,w,people);
    const hero=await heroOf(ctx,w,people,await finals(ctx,w));
    return {tab:key,title:ANALYTICS_TABS.find(([name])=>name===key)[1],asOf:showTime(now()),period:{months:w.months,from:w.list[0],to:w.end,label:w.label},
      kind:w.kind,kinds:Object.entries(KINDS).map(([value,label])=>({value,label})),periods:ANALYTICS_PERIODS,sites:ctx.siteChoices,site:String(params.get('site')||''),hero,
      tabs:ANALYTICS_TABS.map(([name,label])=>({key:name,label})),sections};
  }

  // ---- the lists behind its figures ------------------------------------------------------------------------------
  const PEOPLE_COLUMNS=[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['joined','Joined'],['left','Left'],['detail','Detail']];
  const span=spec=>{const month=value=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(value||''))?String(value):'';const from=month(spec.from),to=month(spec.to)||from;
    if(!from||to<from)fail('This list is not known.');return {from,to,fromDay:from+'-01',untilDay:nextMonth(to)+'-01',words:from===to?monthWords(from):`${monthWords(from)} – ${monthWords(to)}`};};
  const kindOf=spec=>KINDS[spec.kind]?spec.kind:'all';
  function peopleList(ctx,spec){
    const kind=kindOf(spec),served=(from,to)=>from&&to&&from<=to?daysBetween(from,to):null;
    let rows=ctx.people.filter(person=>fits(kind,person.group)),title='',detail=()=>'';
    if(spec.f==='noLeaveDate'){rows=rows.filter(person=>person.gone&&!person.left);title='Marked Left with no leaving date';detail=()=>'Fill the leaving date in Employee Master';}
    else if(spec.f==='cohort'){
      const month=/^\d{4}-\d{2}$/.test(String(spec.month||''))?spec.month:fail('This list is not known.'),after=Number(spec.after);
      if(!COHORT_STEPS.includes(after))fail('This list is not known.');
      const at=endOf(plusMonths(month,after-1));
      rows=rows.filter(person=>cameIn(person,month)&&person.gone&&(!person.left||person.left<at));
      title=`Joined in ${monthWords(month)}, gone within ${after===1?'1 month':after+' months'}`;detail=person=>person.left?`Stayed ${served(person.joined,person.left)} days`:'No leaving date';
    }else{
      const {from,to,fromDay,untilDay,words}=span(spec);
      if(spec.f==='head'){rows=rows.filter(person=>onBooksAt(person,to));title=`On the Employee Master at the end of ${monthWords(to)}`;detail=person=>person.gone?'Left later':'';}
      else if(spec.f==='joined'){rows=rows.filter(person=>person.joined>=fromDay&&person.joined<untilDay);title=`Joined, ${words}`;detail=person=>person.gone?'Has left':'Still here';}
      else if(spec.f==='joinedGone'){rows=rows.filter(person=>person.joined>=fromDay&&person.joined<untilDay&&person.gone);title=`Joined in ${words} and already left`;detail=person=>person.left?`Stayed ${served(person.joined,person.left)} days`:'No leaving date';}
      else if(['left','early','exitBand'].includes(spec.f)){
        rows=rows.filter(person=>person.gone&&person.left>=fromDay&&person.left<untilDay);title=`Left, ${words}`;
        if(spec.f==='early'){rows=rows.filter(early);title=`Left within 90 days of joining, ${words}`;}
        if(spec.f==='exitBand'){if(!EXIT_BANDS.some(([label])=>label===spec.band))fail('This list is not known.');rows=rows.filter(person=>person.joined&&person.joined<=person.left&&bandOf(EXIT_BANDS,daysBetween(person.joined,person.left))===spec.band);title=`Left after ${spec.band.toLowerCase()} of service, ${words}`;}
        detail=person=>{const days=served(person.joined,person.left);return days===null?'No date of joining':days<365?`Stayed ${Math.max(1,Math.round(days/30.4))} months`:`Stayed ${(days/365.25).toFixed(1)} years`;};
      }else fail('This list is not known.');
    }
    if(spec.region)rows=rows.filter(person=>regionOf(ctx.sites.find(site=>site.id===person.siteId))===spec.region);
    if(spec.group)rows=rows.filter(person=>spec.group==='driving'?fits('driving',person.group):spec.group==='others'?fits('others',person.group):person.group===spec.group);
    const extra=[spec.region,kind!=='all'&&KINDS[kind]].filter(Boolean).join(' · ');
    return answer(title+(extra?' · '+extra:''),PEOPLE_COLUMNS,rows.map(person=>({code:person.code,name:person.name,site:person.site,designation:person.designation,joined:showDay(person.joined),left:showDay(person.left),detail:detail(person),
      siteId:person.siteId,group:person.group,open:{k:'person',id:person.id}})).sort((a,b)=>a.site.localeCompare(b.site)||a.name.localeCompare(b.name)));
  }
  async function marksList(ctx,spec){
    const {fromDay,untilDay,words}=span(spec),mark=MARKS[spec.mark]?spec.mark:fail('This list is not known.'),kind=kindOf(spec),dow=spec.dow?Number(spec.dow):0;
    if(dow&&!(dow>=1&&dow<=7))fail('This list is not known.');
    const title=`Locked days ${MARK_WORDS[mark]}, ${words}${dow?' · '+WEEKDAYS[dow-1]+'days':''}${kind!=='all'?' · '+KINDS[kind]:''}`;
    if(!spec.site){
      // Every site's people at once would be too many lines for one read: the sites first, each opening its people.
      const rows=await ctx.read('analytics: marks by site',`SELECT site_id::text AS site_id,count(*)::int AS days,count(DISTINCT person_key)::int AS people FROM hr_dat_final
        WHERE day>=$1::date AND day<$2::date AND status=ANY($3::text[]) AND ($4='all' OR ${kindSql}=$4) AND ($5=0 OR extract(isodow FROM day)::int=$5) GROUP BY 1`,[fromDay,untilDay,MARKS[mark],kind,dow]);
      if(!rows)fail('The locked days could not be read just now. Try again in a minute.',503);
      return answer(title,[['site','Site'],['people','People',1],['days','Days',1]],rows.filter(row=>ctx.inScope(row.site_id)).map(row=>({site:ctx.siteName(row.site_id),people:row.people,days:row.days,open:{...spec,site:row.site_id}}))
        .sort((a,b)=>b.days-a.days),'A click on a site opens its people.');
    }
    const rows=await ctx.read('analytics: marks of one site',`SELECT max(employee_code) AS code,max(name) AS name,max(designation) AS designation,count(*)::int AS days,
        string_agg(DISTINCT status,', ' ORDER BY status) AS marks,to_char(max(day),'YYYY-MM-DD') AS last FROM hr_dat_final
      WHERE site_id=$1::uuid AND day>=$2::date AND day<$3::date AND status=ANY($4::text[]) AND ($5='all' OR ${kindSql}=$5) AND ($6=0 OR extract(isodow FROM day)::int=$6)
      GROUP BY person_key ORDER BY 4 DESC LIMIT 2000`,[spec.site,fromDay,untilDay,MARKS[mark],kind,dow]);
    if(!rows)fail('The locked days could not be read just now. Try again in a minute.',503);
    return answer(title,[['code','Employee code'],['name','Name'],['designation','Designation'],['days','Days',1],['marks','Marks'],['last','Last day']],
      rows.map(row=>({code:row.code,name:row.name,designation:row.designation,days:row.days,marks:row.marks,last:showDay(row.last),siteId:spec.site,open:openOf(ctx,row.code)})),
      'From the locked Final Report. A name opens the person when the code is on the Employee Master.');
  }
  async function leaveList(ctx,spec){
    const {from,to,words}=span(spec),what=['leave','od','vtc'].includes(spec.what)?spec.what:fail('This list is not known.'),kind=kindOf(spec);
    const w={from:from+'-01',until:nextMonth(to)+'-01',kind},read=await requests(ctx,w);
    if(!read)fail('The leave requests could not be read just now. Try again in a minute.',503);
    const rows=requestLines(ctx,w,read).filter(row=>row.what===what&&(!spec.type||row.type===spec.type));
    const name={leave:'Approved leave',od:'Approved out duty',vtc:'Approved VTC training'}[what];
    return answer(`${name}, ${words}${spec.type?' · '+spec.type:''}${kind!=='all'?' · '+KINDS[kind]:''}`,[['code','Request'],['name','Employee'],['site','Site'],['from','From'],['to','To'],['days','Days in these months',1],['type','Type']],
      rows.map(row=>({code:row.code,name:row.name,site:ctx.siteName(row.siteId),from:showDay(row.dates[0].day),to:showDay(row.dates.at(-1).day),days:Math.round(sum(row.dates,one=>one.share)*10)/10,type:row.type,
        siteId:row.siteId,open:{k:'request',id:row.id}})).sort((a,b)=>a.site.localeCompare(b.site)||a.name.localeCompare(b.name)));
  }
  async function trialList(ctx,spec){
    const {from,to,words}=span(spec),read=await trials(ctx,{from:from+'-01'});
    if(!read)fail('The trial forms could not be read just now. Try again in a minute.',503);
    const keys=new Set(ctx.sites.flatMap(site=>[String(site.code||'').toLowerCase(),String(site.name||'').toLowerCase()])),postOf=row=>(String(row.post||'').match(POST_CLASSES)?.[1]||row.post||'Not written').toUpperCase();
    const rows=read.filter(row=>row.month>=from&&row.month<=to&&(ctx.everything||keys.has(String(row.site||'').toLowerCase()))&&(!spec.name||(row.site||'Site not written')===spec.name)
      &&(!spec.result||(spec.result==='any'?Boolean(row.result):row.result===spec.result))&&(!spec.stage||row.stage===spec.stage)&&(!spec.post||postOf(row)===spec.post));
    const STAGES={PART1:'Form filled',RESULT:'Result to enter',APPROVAL:'Under approval',CLEARED:'Cleared',REJECTED:'Rejected'};
    return answer(`Trial forms, ${words}${[spec.name,spec.post,spec.result&&spec.result!=='any'&&spec.result,spec.stage&&STAGES[spec.stage]].filter(Boolean).map(part=>' · '+part).join('')}`,
      [['code','Form'],['name','Candidate'],['site','Site'],['post','Post applied for'],['result','Result'],['stage','Stage']],
      rows.map(row=>({code:row.code,name:row.name,site:row.site||'',post:row.post||'',result:row.result||'',stage:STAGES[row.stage]||row.stage||'Form filled',open:{k:'trial',id:row.id}})));
  }
  async function sheetList(ctx,spec){
    if(!(ctx.profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))fail('Payroll Management is not assigned to your account.',403);
    const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(spec.month||''))?spec.month:fail('This list is not known.');
    const got=await sheets(ctx,month);
    if(got.error)fail(got.error,502);
    const runs=(got.value?.runs||[]).filter(run=>run?.totals&&Object.keys(run.totals).length&&(!spec.name||run.site===spec.name));
    return answer(`Salary sheets, ${monthWords(month)}${spec.name?' · '+spec.name:''}`,[['sheet','Sheet'],['site','Site'],['scheme','Scheme'],['stage','Stage'],['people','People',1],['gross','Gross',1],['toPay','To pay',1]],
      runs.map(run=>({sheet:run.calcNo,site:run.site,scheme:run.schemeLabel||run.scheme||'',stage:run.stage||run.status||'',people:number(run.totals.employees),gross:rupees(run.totals.gross),toPay:rupees(run.totals.toPay),
        open:{k:'pay',list:'sheets',site:String(run.site||'').slice(0,120)}})),'Read from Pulse-II as your own Pulse-II login may see it.');
  }
  async function incrementList(ctx,spec){
    if(!(ctx.profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))fail('Payroll Management is not assigned to your account.',403);
    const {from,to,words}=span(spec);
    const rows=await ctx.read('analytics: increments of the months',`SELECT employee_id,name,site_id::text AS site_id,designation,salary_type,old_amount::float AS old_amount,new_amount::float AS new_amount,effective_month
      FROM hr_salary_increments WHERE status='APPROVED' AND effective_month>=$1 AND effective_month<=$2 ORDER BY effective_month DESC,name LIMIT 2000`,[from,to]);
    if(!rows)fail('The salary increments could not be read just now. Try again in a minute.',503);
    return answer(`Salary increments approved, effective ${words}`,[['code','Employee ID'],['name','Name'],['site','Site'],['designation','Designation'],['type','Salary type'],['old','Before',1],['new','After',1],['month','Effective']],
      rows.filter(row=>ctx.inScope(row.site_id||'')).map(row=>({code:row.employee_id,name:row.name,site:ctx.siteName(row.site_id),designation:row.designation,type:row.salary_type,old:rupees(row.old_amount),new:rupees(row.new_amount),
        month:monthWords(row.effective_month),siteId:row.site_id||'',open:openOf(ctx,row.employee_id)})));
  }
  /** The list a click asks for, when it is one of this page's; undefined for the Dashboard's own lists. */
  async function list(ctx,spec){
    if(spec.k==='aPeople')return peopleList(ctx,spec);
    if(spec.k==='aMarks')return marksList(ctx,spec);
    if(spec.k==='aLeave')return leaveList(ctx,spec);
    if(spec.k==='aTrials')return trialList(ctx,spec);
    if(spec.k==='aSheets')return sheetList(ctx,spec);
    if(spec.k==='aIncrements')return incrementList(ctx,spec);
    return undefined;
  }
  // The parts the merged HR Analytics page (dashboard.mjs) puts together with the Dashboard's own.
  return {tab,list,parts:{periodOf,scoped,heroOf,finals,peopleFigures,overview,workforce,attrition,attendance,leave:leaveTab,cost,hiring,quality}};
}
