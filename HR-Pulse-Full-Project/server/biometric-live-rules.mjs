// Serial No. 3 of the Dashboard, "Biometric Live" (owner, 21 Dec 2026): the rules, with no database in them.
//
// His words: "biometric hourly site-wise update ... whenever it is red, we will come to know that it is not live
// connected, and we will debug the reason. And if for more than 2 hours any site biometric is red, then a telegram
// should go to Rohit Karade, to both the RHR, Mr. Virat and Mr. Vinod, also to Mr. Anup, Mr. Stupal, Mr. Dhruv ...
// every 2 hours, reminder 1 and reminder 2 should go till the time it is live. Once it is live, it should be informed."
// Then: a click on red, orange or green says why; the responsibility of each failure is named (site staff, internet,
// power, machine ...); the Site HR of the site is told too ("1, yes"); Virat, Vinod and Rohit, any one, confirm the
// responsibility ("all 3 are authorised"); the site has 12 hours to give its reason ("12 for the site").
//
// What "live" is: since 28 Nov 2026 the machines send no attendance to HR Pulse (it comes from each machine's .DAT
// file). Asked on 21 Dec 2026, he chose to open the door again for the machine's "I am alive" call only: a machine of
// the Machine Master that called in the last 3 minutes is live. No punch is taken from that line.

// From the eSSL server (owner, 21 Dec 2026, with eSSL's own dashboard showing 22 online and 14 offline while HR Pulse
// showed every site grey: "it should auto update in hr pulse all devices as per the essl app"; shown
// docs/Biometric-Live-eSSL-Preview.html with seven points, "Yes, build it"). The machines call eSSL, not HR Pulse, and
// stay so. A small program on the eSSL server PC sends eSSL's device list every minute; a machine eSSL heard from in
// the last 5 minutes is live. One machine down for 2 hours is told to the Site HR only.

export const LIVE_WITHIN_SECONDS=300;
/** The eSSL list not received for this long: nothing is judged, and the screen says so. */
export const FEED_STALE_MINUTES=5;
/** One machine of a site down: the Site HR is told at 2 hours, then once a day (the build's choice; the owner ruled only on the 2 hours). */
export const MACHINE_REMIND_MINUTES=1440;
export const FEED_MAX_DEVICES=500;
/** A site silent this long gets an outage line (well before the 2-hour alert). */
export const OPEN_AFTER_MINUTES=15;
/** The alert at 2 hours, then a reminder every 2 hours. */
export const ALERT_EVERY_MINUTES=120;
/** Back this long before "live again" is said, so a machine that flickers does not send a message each time. */
export const BACK_STEADY_MINUTES=10;
/** The site's time to give its reason, from the alert. */
export const ANSWER_HOURS=12;
/** After HR Pulse itself was not running, nothing is judged for this long: the machines call again within seconds. */
export const RESUME_GRACE_MINUTES=5;
export const REASON_MIN=5;

export const HEADS=[
 ['site-staff','Site staff','Machine or PC switched off, cable pulled out, machine moved or its setting changed'],
 ['internet','Internet','The site\'s connection was down while the machine was on'],
 ['power','Power','Electricity failed at the site'],
 ['machine','Machine fault','Machine hung, memory full, clock wrong or hardware dead'],
 ['hr-pulse','HR Pulse / IT','The eSSL server or its internet, HR Pulse\'s server, or a wrong setting on our side'],
 ['not-set-up','Not set up','Machine not connected to the eSSL server properly yet'],
 ['unknown','Not known','The cause could not be found'],
];
export const headLabel=key=>HEADS.find(([value])=>value===key)?.[1]||'';
const isHead=key=>HEADS.some(([value])=>value===key);

/** The people told of every site (owner, 21 Dec 2026). Virat Singh's login is written both ways in HR Pulse. Dhruv's
    login is not known yet: it is added with the server setting BIO_LIVE_EXTRA_LOGINS (logins, comma separated). */
export const SENIOR_LOGINS=['rohitkarade','viratsingh','viratsing','vinodpinjarkar','anoop','stupal'];
/** Who confirms the responsibility: any one of the three, for any site. */
export const CONFIRM_LOGINS=['viratsingh','viratsing','vinodpinjarkar','rohitkarade'];
export const lower=value=>String(value??'').trim().toLowerCase();
export const mayConfirm=actor=>CONFIRM_LOGINS.includes(lower(actor));
export const extraLogins=value=>[...new Set(String(value||'').split(',').map(lower).filter(login=>/^[a-z0-9._:-]{2,80}$/.test(login)))];

const ms=value=>value?new Date(value).getTime():NaN;
const minutesBetween=(from,to)=>Math.max(0,Math.floor((ms(to)-ms(from))/60000));

/** One machine: live, silent (it called before, not now), awaiting (never called) or no-serial (the Machine Master has
    no serial no. for it, so its call cannot be known). */
export function machineState(machine,now){
 if(!String(machine.serial||'').trim())return 'no-serial';
 if(!machine.lastContact)return 'awaiting';
 return ms(now)-ms(machine.lastContact)<=LIVE_WITHIN_SECONDS*1000?'live':'silent';
}

/** A site, from its machines. Only machines that have ever called count for live / not live: a machine still to be
    connected is listed, never alarmed.
    live: every connected machine is in touch · partly: some · down: none · awaiting: none ever called · none: no machine. */
export function siteStatus(machines,now){
 const states=machines.map(machine=>({...machine,state:machineState(machine,now)}));
 const connected=states.filter(machine=>machine.state==='live'||machine.state==='silent'),live=connected.filter(machine=>machine.state==='live');
 const last=connected.reduce((latest,machine)=>!latest||ms(machine.lastContact)>ms(latest)?machine.lastContact:latest,null);
 const status=!states.length?'none':!connected.length?'awaiting':live.length===connected.length?'live':live.length?'partly':'down';
 return {status,total:states.length,connected:connected.length,live:live.length,awaiting:states.filter(machine=>machine.state==='awaiting').length,
  noSerial:states.filter(machine=>machine.state==='no-serial').length,lastContact:last?new Date(last).toISOString():null,
  silentMinutes:status==='down'?minutesBetween(last,now):0,machines:states};
}
export const STATUS_LABEL={live:'Live',partly:'Partly live',down:'Not live',awaiting:'Awaiting contact',none:'No machine'};

/** One box of the hour grid, from the minutes counted (ticks) and the minutes in touch (live) of the machines.
    green: in touch every counted minute · amber: part · red: not at all · grey: nothing was counted. */
export function hourCell(rows){
 const ticks=rows.reduce((sum,row)=>sum+(Number(row.ticks)||0),0),live=rows.reduce((sum,row)=>sum+(Number(row.live)||0),0);
 const counted=rows.reduce((most,row)=>Math.max(most,Number(row.ticks)||0),0);
 const state=!ticks?'grey':live===ticks?'green':live?'amber':'red';
 // Minutes of the hour in which at least the share of machines was in touch: shown as one figure a box.
 const minutes=ticks?Math.round(live/ticks*counted):0;
 return {state,minutes,counted,silent:rows.filter(row=>Number(row.ticks)>0&&Number(row.live)<Number(row.ticks)).map(row=>row.key)};
}

/** What the system can say by itself about a site that went silent. others: the other connected sites
    [{status,lastContact}]. With only the "I am alive" call there is no proof from inside the site, so every finding
    but "every site together" is marked likely, never proven. */
export function systemFinding(site,others=[]){
 const connected=others.filter(other=>other.connected>0);
 const together=connected.length>=1&&connected.every(other=>other.status==='down'&&Math.abs(ms(other.lastContact)-ms(site.lastContact))<=5*60000);
 if(together)return {head:'hr-pulse',proof:'likely',reason:'Every connected site went silent in the same 5 minutes: the eSSL server or its internet, not this site.'};
 if(site.connected>1)return {head:'unknown',proof:'likely',reason:`All ${site.connected} machines of the site stopped together: the site's power or internet, or the machines were switched off.`};
 return {head:'unknown',proof:'likely',reason:'The machine stopped calling: its power, its cable, the site\'s internet, or its cloud server setting.'};
}
/** Why a box is amber: the machines that were silent while others of the site were in touch. */
export const partlyReason=names=>`${names.length===1?'Machine':'Machines'} ${names.join(', ')} silent while the site's other machines were in touch: that machine's power, cable or cloud server setting. The site's internet was working.`;

/** How many alerts should have gone by now: 1 at 2 hours, 2 at 4 hours ... */
export const alertsDue=(startedAt,now)=>Math.floor(minutesBetween(startedAt,now)/ALERT_EVERY_MINUTES);

export function duration(minutes){
 const value=Math.max(0,Math.round(minutes)),days=Math.floor(value/1440),hours=Math.floor(value%1440/60),rest=value%60;
 return [days?`${days} d`:'',hours?`${hours} h`:'',(!days&&rest)||(!days&&!hours)?`${rest} m`:''].filter(Boolean).join(' ');
}
const two=value=>String(value).padStart(2,'0');
/** India time, 21-12-2026 09:55 AM. */
export function indiaTime(value){
 if(!value)return '';
 const d=new Date(ms(value)+5.5*3600000);if(Number.isNaN(d.getTime()))return '';
 const hour=d.getUTCHours();
 return `${two(d.getUTCDate())}-${two(d.getUTCMonth()+1)}-${d.getUTCFullYear()} ${two(hour%12||12)}:${two(d.getUTCMinutes())} ${hour<12?'AM':'PM'}`;
}
export const indiaDay=value=>new Date(ms(value)+5.5*3600000).toISOString().slice(0,10);

/** The Telegram text. number: 1 is the alert, 2 is reminder 1, 3 reminder 2 ... */
export function alertText({site,startedAt,now,machines=[],reason='',number=1,ackBy=''}){
 const title=number<=1?'🔴 BIOMETRIC NOT LIVE':`🔴 BIOMETRIC NOT LIVE · Reminder ${number-1}`;
 return [title,`📍 ${String(site).toUpperCase()}`,`Not live since ${indiaTime(startedAt)} (${duration(minutesBetween(startedAt,now))})`,
  machines.length?`Machines: ${machines.join(', ')}`:'',reason?`Likely cause: ${reason}`:'',
  ackBy?`On it: ${ackBy}`:'',
  number<=1?'A reminder goes every 2 hours until it is live. The site writes the reason in HR Pulse › Dashboard › Serial No. 3 within 12 hours.':''].filter(Boolean).join('\n');
}
export function liveText({site,startedAt,endedAt,alerts=0}){
 return ['🟢 BIOMETRIC LIVE AGAIN',`📍 ${String(site).toUpperCase()}`,`Back at ${indiaTime(endedAt)}`,`Was not live for ${duration(minutesBetween(startedAt,endedAt))} (from ${indiaTime(startedAt)})`,
  alerts>1?`Reminders sent: ${alerts-1}`:'','The site writes the reason in HR Pulse › Dashboard › Serial No. 3.'].filter(Boolean).join('\n');
}

/** Where the responsibility of an outage stands.
    open: still not live · waiting: the site has not answered, inside its 12 hours · not-answered: the 12 hours are over
    · answered: the site answered, to be confirmed · confirmed: one of the three passed or set it · short: under 2 hours,
    no answer is asked. */
export function answerState(outage,now){
 if(outage.decidedAt)return 'confirmed';
 if(outage.siteAt)return 'answered';
 if(!outage.alerts)return outage.endedAt?'short':'open';
 const from=ms(outage.startedAt)+ALERT_EVERY_MINUTES*60000;
 return ms(now)-from>ANSWER_HOURS*3600000?'not-answered':'waiting';
}
export const ANSWER_LABEL={open:'Not live now',waiting:'Waiting for the site\'s reason',['not-answered']:'Not answered by site','answered':'Answered, to be confirmed',confirmed:'Confirmed',short:'Under 2 hours'};
/** The head an outage counts under: the confirmed one, else "Not answered by site", else what is proposed so far. */
export function countedHead(outage,now){
 const state=answerState(outage,now);
 if(state==='confirmed')return {key:outage.finalHead,label:headLabel(outage.finalHead),firm:true};
 if(state==='not-answered')return {key:'not-answered',label:'Not answered by site',firm:true};
 const key=outage.siteHead||outage.systemHead||'unknown';
 return {key,label:headLabel(key)+(state==='answered'?' (site says)':' (likely)'),firm:false};
}

export function checkReason(input){
 const head=lower(input?.head),reason=String(input?.reason??'').replace(/\s+/g,' ').trim().slice(0,500);
 if(!isHead(head)||head==='unknown')return {error:'Choose what caused it.'};
 if(reason.replace(/[^\p{L}]/gu,'').length<REASON_MIN)return {error:`Write what happened (at least ${REASON_MIN} letters).`};
 return {head,reason};
}
export function checkDecision(input,outage){
 const decision=lower(input?.decision),remark=String(input?.remark??'').replace(/\s+/g,' ').trim().slice(0,500);
 if(!['pass','reject'].includes(decision))return {error:'Choose Pass or Reject.'};
 if(decision==='pass'){
  if(!outage.siteHead)return {error:'The site has not answered yet: there is nothing to pass. Reject sets the responsibility yourself.'};
  return {decision,head:outage.siteHead,delayHead:isHead(lower(input?.delayHead))?lower(input.delayHead):'',remark};
 }
 const head=lower(input?.head);
 if(!isHead(head))return {error:'Choose the responsibility.'};
 if(remark.replace(/[^\p{L}]/gu,'').length<REASON_MIN)return {error:`Write why (at least ${REASON_MIN} letters).`};
 return {decision,head,delayHead:isHead(lower(input?.delayHead))?lower(input.delayHead):'',remark};
}

/** The India hour of a moment, as the hours are kept: 2026-12-21T17. */
export const indiaHour=value=>new Date(ms(value)+5.5*3600000).toISOString().slice(0,13);
/** The minutes of an outage without the hours HR Pulse counted nothing in (the striped boxes of the grid, known only from
    eSSL's last ping): the owner's rule of 21 Dec 2026. counted: the hours anything was counted in, as indiaHour. */
export function countedMinutes(startedAt,endedAt,counted){
 const from=ms(startedAt),to=ms(endedAt);let total=0;
 for(let at=from;at<to;){
  const next=Math.min(to,(Math.floor((at+5.5*3600000)/3600000)+1)*3600000-5.5*3600000); // India is half an hour off the clock hour
  if(counted.has(indiaHour(at)))total+=next-at;
  at=next;
 }
 return Math.floor(total/60000);
}

/** The month's scorecard: one line a site. outages: [{site,startedAt,endedAt,alerts,ackAt,...}]. counted: the hours
    that were counted; left out, every minute of an outage is taken. */
export function scorecard(outages,now,counted=null){
 const sites=new Map();
 for(const outage of outages){
  if(!sites.has(outage.site))sites.set(outage.site,{site:outage.site,outages:0,minutes:0,heads:{},ack:[],notAnswered:0,open:0});
  const line=sites.get(outage.site),minutes=counted?countedMinutes(outage.startedAt,outage.endedAt||now,counted):minutesBetween(outage.startedAt,outage.endedAt||now),head=countedHead(outage,now);
  line.outages++;line.minutes+=minutes;line.heads[head.key]=(line.heads[head.key]||0)+minutes;
  if(outage.ackAt)line.ack.push(minutesBetween(ms(outage.startedAt)+ALERT_EVERY_MINUTES*60000,outage.ackAt));
  if(head.key==='not-answered')line.notAnswered++;
  if(!outage.endedAt)line.open++;
 }
 return [...sites.values()].map(line=>({site:line.site,outages:line.outages,minutes:line.minutes,heads:line.heads,notAnswered:line.notAnswered,open:line.open,
  averageMinutes:line.outages?Math.round(line.minutes/line.outages):0,ackMinutes:line.ack.length?Math.round(line.ack.reduce((a,b)=>a+b,0)/line.ack.length):null}))
  .sort((a,b)=>b.minutes-a.minutes||a.site.localeCompare(b.site));
}

// ---- One machine of a site down while its other machines are in touch ----
export const machineFinding=()=>({head:'machine',proof:'likely',reason:'This machine or its cable: the other machines of the site are online, so the site\'s internet is working.'});
/** 1 at 2 hours, then one more each day. */
export function machineAlertsDue(startedAt,now){
 const minutes=minutesBetween(startedAt,now);
 return minutes<ALERT_EVERY_MINUTES?0:1+Math.floor((minutes-ALERT_EVERY_MINUTES)/MACHINE_REMIND_MINUTES);
}
export function machineAlertText({site,machine,serial='',startedAt,now,reason='',number=1,ackBy=''}){
 return [number<=1?'🔴 BIOMETRIC MACHINE NOT LIVE':`🔴 BIOMETRIC MACHINE NOT LIVE · Reminder ${number-1}`,`📍 ${String(site).toUpperCase()} · ${machine}${serial?` (${serial})`:''}`,
  `Not live since ${indiaTime(startedAt)} (${duration(minutesBetween(startedAt,now))})`,reason?`Likely cause: ${reason}`:'',ackBy?`On it: ${ackBy}`:'',
  number<=1?'The other machines of the site are online. Please write the reason in HR Pulse › Dashboard › Serial No. 3 within 12 hours. A reminder goes once a day until it is live.':''].filter(Boolean).join('\n');
}
export function machineLiveText({site,machine,startedAt,endedAt}){
 return ['🟢 BIOMETRIC MACHINE LIVE AGAIN',`📍 ${String(site).toUpperCase()} · ${machine}`,`Back at ${indiaTime(endedAt)}`,`Was not live for ${duration(minutesBetween(startedAt,endedAt))} (from ${indiaTime(startedAt)})`].join('\n');
}

// ---- The device list the program on the eSSL server PC sends ----
const SERIAL=/^[A-Za-z0-9_.-]{1,40}$/;
const words=value=>String(value??'').replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80);
/** input: {devices:[{serial,name,shortName,secondsAgo}]}. secondsAgo is how long ago eSSL heard from the machine, worked
    out on the eSSL PC itself, so a wrong clock or time zone there cannot move the time: last contact = when the list
    arrived − secondsAgo. A machine eSSL never heard from has secondsAgo null. Returns {devices} or {error}. */
export function esslDevices(input,receivedAt){
 const list=input?.devices;
 if(!Array.isArray(list))return {error:'Send {devices:[{serial,name,shortName,secondsAgo}]}.'};
 if(list.length>FEED_MAX_DEVICES)return {error:`At most ${FEED_MAX_DEVICES} devices.`};
 const seen=new Map();
 for(const item of list){
  const serial=String(item?.serial??'').trim();
  if(!SERIAL.test(serial))continue;
  const ago=item?.secondsAgo===null||item?.secondsAgo===undefined||item?.secondsAgo===''?NaN:Number(item.secondsAgo);
  const lastContact=Number.isFinite(ago)?new Date(ms(receivedAt)-Math.min(Math.max(0,ago),3650*86400)*1000).toISOString():null;
  const name=[words(item?.shortName),words(item?.name)].filter(Boolean).join(' · ');
  const key=serial.toLowerCase(),before=seen.get(key);
  if(!before||(lastContact&&(!before.lastContact||lastContact>before.lastContact)))seen.set(key,{serial,key,name,lastContact});
 }
 return {devices:[...seen.values()]};
}
