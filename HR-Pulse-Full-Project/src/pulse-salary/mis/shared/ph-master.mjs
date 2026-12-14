// PH Master (owner, 4 Dec 2026, point 1 of "PH MASTER MODULE"): a holiday name, the sites ticked, a date for each ticked
// site; "OTP ONLY TO MOHIT CHADDA AND NOT TO ANYBODY", valid 60 minutes ("MOHIT CHADDA OTP SHOULD BE VALID FOR 60 MIN").
// Since 5 Dec 2026 the same OTP goes to Manish Chadda too, either may give it ("OTP to Mohit and Manish only"); once it is
// entered the result goes out as a PDF (shared/sanction-results.mjs).
// Nothing enters the Public Holiday calendar (mis_public_holidays), and nothing leaves it, without that OTP. One OTP
// sanctions every site of the request. The calendar itself and how a holiday is paid: shared/final-roster.mjs.
import {checkHoliday} from './final-roster.mjs';
import {ALL_SITES,scopeCovers} from './attendance-approval.mjs';
import {REGION_DATA} from './region-scope.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,CORRECTION_OTP_MINUTES} from './roster-correction.mjs';

export const PH_OTP_LOGINS=CORRECTION_OTP_LOGINS;
export const PH_OTP_NAME=CORRECTION_OTP_NAME;
export const PH_OTP_MINUTES=CORRECTION_OTP_MINUTES;
export const PH_REQUEST_MAX=60;
export const phExpiresAt=(now=Date.now())=>new Date(now+PH_OTP_MINUTES*60000).toISOString();

const text=value=>String(value??'').trim();
const dmy=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
export const holidayScopeLabel=scope=>scope===ALL_SITES?'All sites':REGION_DATA.some(r=>r.code===scope)?'Region '+scope:scope;

// body: {name,items:[{scope,date}]} → {name,items:[{date,name,scope,wide}]} or {error}. Every line is one site (or, for
// an MIS administrator, a region or all sites) with its own date; a site is taken once.
export function checkHolidayRequest(body={}){
 const name=text(body.name).replace(/\s+/g,' ').slice(0,120),lines=Array.isArray(body.items)?body.items:[];
 if(name.length<3)return {error:'Write the name of the holiday.'};
 if(!lines.length)return {error:'Tick at least one site and give its date.'};
 if(lines.length>PH_REQUEST_MAX)return {error:`A request holds at most ${PH_REQUEST_MAX} sites.`};
 const items=[],seen=new Set();
 for(const line of lines){
  const entry=checkHoliday({date:line?.date,name,scope:line?.scope??line?.site});
  if(entry.error)return {error:`${text(line?.scope??line?.site)||'A site'}: ${entry.error}`};
  if(seen.has(entry.scope))return {error:`${holidayScopeLabel(entry.scope)} is in the request twice.`};
  seen.add(entry.scope);items.push(line?.second===true?{...entry,second:true}:entry);
 }
 return {name,items};
}

// ---- No double (owner, 5 Dec 2026) ----
// "You have prefixed that all the sites will have the same date … every site will have a different or same date that
// they will take manually … show me how many holidays we have already marked. Otherwise, it should not become double."
// marked: every holiday the roster pays today, [{date,name,scope,hr?}]: the PH Master's own lines and the older list HR
// Pulse still sends (hr:true). For one line of a request (a site, its date, the name of the holiday):
//   same-date  the site already has a holiday on that date                          → never entered twice
//   same-name  the site already has a holiday of that name in the same year         → remove it first to change its date
//   near       the site has another holiday in the same month or within 7 days      → only with "Second holiday" ticked
// A region or All sites line (an MIS administrator, never the screen) is checked as before: same scope, same date.
export const PH_NEAR_DAYS=7;
const DAY_MS=86400000;
const nameKey=name=>text(name).toLowerCase().replace(/[^a-z0-9]+/g,'');
const wideScope=scope=>scope===ALL_SITES||REGION_DATA.some(r=>r.code===scope);
const daysApart=(a,b)=>Math.abs(Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/DAY_MS;
export const holidaySource=holiday=>holiday?.hr?'HR Pulse':'PH Master';
export const holidayTold=holiday=>`${holiday.name} on ${dmy(holiday.date)} (${holidaySource(holiday)})`;
// The holidays already marked that this site gets (its own, its region's, All sites), by date.
export const holidaysAt=(marked,site)=>(marked||[]).filter(h=>scopeCovers(h.scope,site)).sort((a,b)=>a.date.localeCompare(b.date)||holidaySource(b).localeCompare(holidaySource(a)));
// {kind:'same-date'|'same-name'|'near',message,with:[holidays]} or null when the line doubles nothing.
export function holidayClash({scope,date,name},marked=[]){
 const label=holidayScopeLabel(scope);
 if(wideScope(scope)){
  const same=(marked||[]).find(h=>h.scope===scope&&h.date===date);
  return same?{kind:'same-date',with:[same],message:`${label} already has a holiday on ${dmy(date)}: ${same.name}. It is not entered twice.`}:null;
 }
 const here=holidaysAt(marked,scope);
 const sameDate=here.find(h=>h.date===date);
 if(sameDate)return {kind:'same-date',with:[sameDate],message:`${label} already has a holiday on ${dmy(date)}: ${sameDate.name} (${holidaySource(sameDate)}). It is not entered twice.`};
 const key=nameKey(name),sameName=key&&here.find(h=>nameKey(h.name)===key&&h.date.slice(0,4)===date.slice(0,4));
 if(sameName)return {kind:'same-name',with:[sameName],message:`${label} already has ${holidayTold(sameName)}. ${sameName.hr?'It is not entered a second time.':'To change its date, remove it first, then add it again.'}`};
 const near=here.filter(h=>h.date.slice(0,7)===date.slice(0,7)||daysApart(h.date,date)<=PH_NEAR_DAYS);
 return near.length?{kind:'near',with:near,message:`${label} already has ${near.map(holidayTold).join(' and ')}. If ${dmy(date)} is one more holiday at ${label}, tick "Second holiday" for it.`}:null;
}
// The months (YYYY-MM) whose holidays decide a line: its own month and the months 7 days either side reach into.
export function holidayMonthsNear(date){
 const at=Date.parse(date+'T00:00:00Z');
 return [...new Set([-PH_NEAR_DAYS,0,PH_NEAR_DAYS].map(days=>new Date(at+days*DAY_MS).toISOString().slice(0,7)))];
}

// The OTP message: it names the holiday, every site and its date, so the OTP is given knowing what it sanctions.
export function holidayOtpText({action,name,items=[],requestedBy,reason='',otp,money='',again=false}){
 const remove=action==='remove',count=items.length;
 return ['Pulse-II PH Master',remove?'Remove a public holiday':`New public holiday · ${count} site${count===1?'':'s'}`,`Holiday: ${name}`,`Asked by: ${requestedBy}`,'',
  ...items.map((item,index)=>`${index+1}. ${holidayScopeLabel(item.scope)} · ${dmy(item.date)}${item.second?` · SECOND holiday there${item.also?', besides '+item.also:''}`:''}`),...(reason?['',`Reason: ${reason}`]:[]),...(money?['',money]:[]),'',
  ...(again?['OTP SENT AGAIN: the earlier OTP of this request no longer works.']:[]),`OTP: ${otp}`,`Valid ${PH_OTP_MINUTES} minutes, single use. ${remove?'This OTP removes the holiday above from the calendar.':`This ONE OTP sanctions the holiday for ${count===1?'the site':`all ${count} sites`} above. Give it only if every site and date is right.`}`].join('\n');
}
