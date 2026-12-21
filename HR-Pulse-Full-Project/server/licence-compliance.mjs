/* Serial No. 2 of HR Analytics, "License Compliance – Category Wise" (owner, 21 Dec 2026). Site-wise, then category-wise
   (Volvo Driver, Operator, Dozer … as in Serial No. 1), then the names: whose driving licence has expired and whose
   expires soon. Read from the DL Valid Upto of the Employee Master (dlTill of dashboard-data.mjs); nothing is written.
   Who counts: every active driver and operator, and anybody else who has a DL date. A driver or operator with no DL date
   is "DL date not entered", never valid.
   Two ways to count, one bucket a person, so the buckets add up to the total:
     standard   Expired · within 15 days · 16 days to 1 month · 1 to 3 months · 3 to 6 months · valid beyond 6 months
     period     Expired · due in the period · valid beyond it. The period is the next 1 to 6 months from today, or a
                custom From–To ("we can put the date on our own, 6 months, 5 months … 1 month, and also give custom date").
   Expired is always shown on its own (owner: "the license which have been expired should also show separately").
   A date is compared in India time (ctx.today). The answer is small counted lines (site × category); the page adds them
   up and draws them (src/LicenceCompliance.tsx). */
import {categoryOf,cameFrom,updatedOf} from './driver-master.mjs';
import {siteDisplayName} from './site-names.mjs';

export const LICENCE_REPORTS=['licence-compliance'];
export const STANDARD=[['expired','Expired'],['d15','Within 15 days'],['m1','16 days to 1 month'],['m3','1 to 3 months'],['m6','3 to 6 months'],['valid','Valid beyond 6 months']];
const PERIOD=[['expired','Expired'],['due','Due in the period'],['later','Valid beyond the period']];
const NONE=['none','DL date not entered'];
const ISO=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** The same day n months on; the 31st of a month that has fewer days is its last day. */
export function addMonths(day,count){
  const [year,month,date]=day.split('-').map(Number),index=year*12+month-1+count,y=Math.floor(index/12),m=index%12+1;
  const last=new Date(Date.UTC(y,m,0)).getUTCDate();
  return `${y}-${String(m).padStart(2,'0')}-${String(Math.min(date,last)).padStart(2,'0')}`;
}
const addDays=(day,count)=>new Date(Date.parse(day+'T00:00:00Z')+count*86_400_000).toISOString().slice(0,10);
const daysBetween=(from,to)=>Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86_400_000);

/** What was asked: {kind:'standard'} or {kind:'period', from, to, months?}. Anything not understood is standard. */
export function periodOf(today,params){
  const asked=String(params.get?.('period')??params.period??'');
  if(/^[1-6]$/.test(asked))return {kind:'period',months:Number(asked),from:today,to:addMonths(today,Number(asked))};
  if(asked==='custom'){
    const from=String(params.get?.('from')??params.from??''),to=String(params.get?.('to')??params.to??'');
    if(ISO.test(from)&&ISO.test(to)&&from<=to)return {kind:'period',from,to};
  }
  return {kind:'standard'};
}

/** The one bucket of a licence date. */
export function bucketOf(day,today,period){
  if(!day)return 'none';
  if(day<today)return 'expired';
  if(period.kind==='period')return day>=period.from&&day<=period.to?'due':day<period.from?'valid':'later';
  return day<=addDays(today,15)?'d15':day<=addMonths(today,1)?'m1':day<=addMonths(today,3)?'m3':day<=addMonths(today,6)?'m6':'valid';
}

export function createLicenceCompliance({answer,fail,showDay}){
  const placeOf=site=>siteDisplayName(site?.name||'Unassigned',site?.code||'');
  const places=ctx=>{const names=new Map(ctx.base.sites.map(site=>[site.id,placeOf(site)]));return person=>names.get(person.siteId)||person.site||'Unassigned';};
  const counted=person=>Boolean(person.dlTill)||person.group==='Drivers'||person.group==='Operators';
  const buckets=period=>[...(period.kind==='period'?PERIOD:STANDARD),NONE];
  // A custom From after today leaves a gap between today and From: those licences are valid, not due.
  const columns=(period,today)=>{const list=buckets(period);if(period.kind==='period'&&period.from>today)list.splice(1,0,['valid','Valid until the period']);return list;};
  const label=period=>period.kind==='standard'?'':period.months?`Next ${period.months} month${period.months>1?'s':''}`:'';

  function people(ctx,period){
    const place=places(ctx);
    return ctx.active.filter(counted).map(person=>({person,site:place(person),group:person.group,category:categoryOf(person),bucket:bucketOf(person.dlTill,ctx.today,period)}));
  }

  function report(ctx,_tab,params){
    const period=periodOf(ctx.today,params),cells=new Map(),cols=columns(period,ctx.today);
    for(const one of people(ctx,period)){
      const key=one.site+'|'+one.group+'|'+one.category;
      if(!cells.has(key))cells.set(key,{site:one.site,group:one.group,category:one.category,...Object.fromEntries(cols.map(([what])=>[what,0]))});
      cells.get(key)[one.bucket]++;
    }
    return {today:ctx.today,period:{...period,label:label(period),fromLabel:period.from?showDay(period.from):'',toLabel:period.to?showDay(period.to):''},
      columns:cols.map(([key,name])=>({key,label:name})),cells:[...cells.values()]};
  }

  /** The names behind one figure: {k:'licenceCompliance',what,period,from,to,place,group,category,drivers}. */
  async function list(ctx,spec){
    if(spec.k!=='licenceCompliance')return null;
    const period=periodOf(ctx.today,spec),cols=columns(period,ctx.today),name=new Map(cols);
    if(spec.what&&!name.has(spec.what))fail('This list is not known.');
    const fits=one=>(!spec.what||one.bucket===spec.what)&&(!spec.place||one.site===spec.place)&&(!spec.group||one.group===spec.group)&&(!spec.category||one.category===spec.category)&&(!spec.drivers||(spec.drivers==='yes')===(one.group==='Drivers'));
    const span=period.kind==='period'?` (${showDay(period.from)} to ${showDay(period.to)})`:'';
    const title=(spec.what?name.get(spec.what)+span:'Driving licences')+[spec.place,spec.category||spec.group||(spec.drivers==='yes'?'Drivers':spec.drivers==='no'?'Operators and others':'')].filter(Boolean).map(part=>' · '+part).join('');
    // Data came from, as the total's list of Serial No. 1 says it; the Audit Trail not read leaves an Excel person under Excel.
    const updated=await updatedOf(ctx);
    const rows=people(ctx,period).filter(fits).sort((a,b)=>(a.person.dlTill||'9999').localeCompare(b.person.dlTill||'9999')||a.site.localeCompare(b.site)||a.person.name.localeCompare(b.person.name))
      .map(({person,site,bucket})=>{
        const gap=person.dlTill?daysBetween(ctx.today,person.dlTill):null;
        return {code:person.code,name:person.name,site,designation:person.designation,dl:person.dlNo||'',till:person.dlTill?showDay(person.dlTill):'Not entered',
          left:gap===null?'—':gap<0?`Expired ${-gap} day${gap===-1?'':'s'} ago`:gap===0?'Expires today':`${gap} day${gap===1?'':'s'} left`,state:name.get(bucket)||'',from:cameFrom(person,updated),...(person.id?{open:{k:'person',id:person.id},licence:1}:{})};
      });
    return answer(title,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['dl','DL number'],['till','DL valid upto'],['left','Days left'],['state','Bucket'],['from','Data came from']],rows,
      'From DL Valid Upto of the Employee Master. Press Update licence: a first entry (no DL date on record, the DL number not changed) is saved at once; any other change is saved after the OTP of the RHR.');
  }
  return {report,list};
}
