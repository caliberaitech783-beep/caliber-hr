/* Driving licence expiry alerts on Telegram (owner, 30 Dec 2026, offered "the Telegram expiry alerts" after Serial No. 4,
   License Compliance – Category Wise: "YES PLZ"; the first design of Serial No. 4 said "alerts to the site in-charge at
   30 days, 15 days and on the expiry date").
   Who is read: the people Serial No. 4 counts (active drivers and operators, and anybody else with a DL date), from the
   Employee Master as loadPeople reads it. Each person's licence gives three alerts, each once: 30 days before, 15 days
   before and on the day it expires. A missed run catches up for 2 days (the server down a day); older ones are never sent,
   so the first run does not flood with every licence already past those days.
   To whom: one message a site a day, from 9:00 India time, to the site's HR Manager in Approval Master › Hierarchy and the
   Regional HR of its region (licenceRhr: a site of no region goes to both). On the CALIBER HR bot (mt).
   Nothing is changed: a renewed licence is saved with Update licence and the RHR's OTP (licence-update.mjs). */
import {queueTelegram,splitTelegram} from './telegram.mjs';
import {loadPeople} from './dashboard-data.mjs';
import {SITE_HR_LABEL} from './site-staff-routing.mjs';
import {siteDisplayName} from './site-names.mjs';
import {licenceRhr} from './licence-update.mjs';

export const ALERT_DAYS=[0,15,30];
export const ALERT_CATCH_UP=2;
export const ALERT_HOUR=9;
export const HR_ANALYTICS_URL='https://hrpulse.cmll.in/#Dashboard';
const openButton={inline_keyboard:[[{text:'Open HR Analytics',url:HR_ANALYTICS_URL}]]};
const text=value=>value===null||value===undefined?'':String(value).trim();
const indiaNow=()=>{const at=new Date(Date.now()+5.5*3600_000);return {day:at.toISOString().slice(0,10),hour:at.getUTCHours()};};
const daysBetween=(from,to)=>Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86_400_000);
const dmy=day=>day?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'';
const counted=person=>!person.gone&&(Boolean(person.dlTill)||person.group==='Drivers'||person.group==='Operators');

/** The alert a licence is due today, or null: 30, 15 or 0 (the day it expires), up to ALERT_CATCH_UP days late. */
export function alertOf(dlTill,today){
  if(!dlTill)return null;
  const left=daysBetween(today,dlTill);
  return ALERT_DAYS.find(mark=>left<=mark&&left>=mark-ALERT_CATCH_UP)??null;
}

/** One site's message: who expires today, in 15 days and in 30 days. */
export function alertMessage(site,lines){
  const head={0:'❌ EXPIRES TODAY / EXPIRED',15:'⚠️ EXPIRING IN 15 DAYS',30:'🗓️ EXPIRING IN 30 DAYS'};
  const out=[`🚗 DRIVING LICENCE ALERT · ${site}`];
  for(const mark of ALERT_DAYS){
    const some=lines.filter(line=>line.mark===mark);if(!some.length)continue;
    out.push('',`${head[mark]} (${some.length})`);
    some.forEach((line,i)=>out.push(`${i+1}. ${line.name} (${line.code||'no code'}) · ${line.designation||'—'} · DL ${line.dlNo||'not entered'} · valid upto ${dmy(line.dlTill)}`));
  }
  out.push('','Renew with Update licence in HR Analytics › Serial No. 4 (the RHR\'s OTP saves it).');
  return out.join('\n');
}

export function createLicenceAlerts(pool,{now=indiaNow,readPeople=()=>loadPeople(pool),queue=queueTelegram,log=console.error}={}){
  const one=async fn=>{const db=await pool.connect();try{return await fn(db);}finally{db.release();}};
  const siteHr=async(db,code)=>{
    const row=(await db.query("SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1 AND status='ACTIVE'",[code])).rows[0];
    return [...new Set((row?.data?.steps||[]).filter(step=>step.label===SITE_HR_LABEL).flatMap(step=>step.approvers||[]).map(a=>text(a).toLowerCase()).filter(Boolean))];
  };
  /** Run every hour; does its work once a day, from ALERT_HOUR India time. Returns what it sent (for the tests). */
  async function licenceAlerts(){
    const {day,hour}=now();
    if(hour<ALERT_HOUR)return {skipped:'before 9:00'};
    const done=await one(db=>db.query('SELECT 1 FROM hr_licence_alerts WHERE key=$1',['run:'+day]));
    if(done.rows.length)return {skipped:'done today'};
    const {people,sites}=await readPeople();
    const siteOf=new Map((sites||[]).map(site=>[site.id,site]));
    const due=new Map();
    for(const person of people.filter(counted)){
      const mark=alertOf(person.dlTill,day);if(mark===null)continue;
      const site=siteOf.get(person.siteId);if(!site)continue;
      if(!due.has(site.id))due.set(site.id,{site,lines:[]});
      due.get(site.id).lines.push({key:`dl:${person.joinedId||person.id}:${person.dlTill}:${mark}`,mark,name:person.name,code:person.code,designation:person.designation,dlNo:person.dlNo,dlTill:person.dlTill});
    }
    const sent=[];
    await one(async db=>{
      for(const {site,lines} of due.values()){
        await db.query('BEGIN');
        try{
          const fresh=[];
          for(const line of lines)if((await db.query('INSERT INTO hr_licence_alerts(key) VALUES($1) ON CONFLICT DO NOTHING RETURNING key',[line.key])).rows.length)fresh.push(line);
          const to=[...await siteHr(db,site.code),...licenceRhr(site.code).map(r=>r.username)];
          if(fresh.length&&to.length){
            const name=siteDisplayName(site.name,site.code);
            fresh.sort((a,b)=>a.dlTill.localeCompare(b.dlTill)||a.name.localeCompare(b.name));
            const parts=splitTelegram(alertMessage(name,fresh));
            for(const [i,part] of parts.entries())await queue(db,`licence-alert:${site.code||site.id}:${day}:${i}`,[...new Set(to)],part,'mt',i===parts.length-1?openButton:null);
            sent.push({site:name,to:[...new Set(to)],count:fresh.length});
          }
          await db.query('COMMIT');
        }catch(error){await db.query('ROLLBACK').catch(()=>{});log('Licence alert not sent for '+site.name+': '+(error?.message||error));}
      }
      await db.query('INSERT INTO hr_licence_alerts(key) VALUES($1) ON CONFLICT DO NOTHING',['run:'+day]);
    });
    return {sent};
  }
  return {licenceAlerts};
}
