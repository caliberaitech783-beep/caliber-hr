// Salary Tracker (owner, 2 Dec 2026): "keep a track on the November salary site wise ... upon clicking the site, it should
// show where it is standing right now. Is the user working? Are they facing any issues?"
// One rule for the screen and the server: the saved facts of one site and month go in, the state of each payroll Sr 1 to
// 13 comes out, with where the site stands, who it waits with and what stops it. Nothing here reads or writes anything.
// Titles are the owner's (payroll note of 29 Nov 2026).
import {staleRefusal,NAMED_RHR,NAMED_DIRECTORS,FINANCE_LEVEL,TRAIL} from './salary-approval.mjs';
import {APPROVAL_LEVELS,LOCKED_LEVEL,approversFor,siteKey} from './attendance-approval.mjs';
import {ROSTER_FIRST_MONTH} from './final-roster.mjs';

export const TRACKER_STEPS=Object.freeze([
 {sr:1,title:'Trip card attendance (drivers and operators)',page:'attendance-approval'},
 {sr:2,title:'Biometric attendance (other staff)',page:'final-attendance-roster'},
 {sr:3,title:'Day-wise final roster and closing',page:'final-attendance-roster'},
 {sr:4,title:'Salary sheet passes approvals before payment',page:'salary-processing'},
 {sr:5,title:'Salary from locked attendance',page:'salary-processing'},
 {sr:6,title:'Other income and deductions (optional)',page:'salary-processing'},
 {sr:7,title:'Office HR calculates and saves',page:'salary-processing'},
 {sr:8,title:'Salary sheet, PF report and TDS report',page:'salary-processing'},
 {sr:9,title:'RHR reviews and holds only the exceptions',page:'salary-processing'},
 {sr:10,title:'Director approves and decides every hold',page:'salary-processing'},
 {sr:11,title:'Finance gets only the bank file, matched to approval',page:'salary-processing'},
 {sr:12,title:'RHR releases held salaries only with a Director\'s OTP',page:'salary-processing'},
 {sr:13,title:'Finance pays released hold salaries in a separate bank file',page:'salary-processing'},
].map(step=>Object.freeze(step)));
// The Sr Nos a site walks through one after the other. Sr 4 sums up Sr 9 and 10, Sr 6 is optional, Sr 8 follows Sr 7.
export const CHAIN=Object.freeze([1,2,3,5,7,9,10,11,12,13]);
export const STATE_LABEL=Object.freeze({done:'Done',work:'In hand',stop:'Stopped',none:'Not reached',optional:'Optional'});
export const ROLE_LABEL=Object.freeze({siteHr:'Site HR',officeHr:'Office HR',rhr:'RHR',director:'Directors',finance:'Finance'});
const ROLE_ONE=Object.freeze({siteHr:'Site HR',officeHr:'Office HR',rhr:'RHR',director:'Director'});

const count=n=>Number(n||0).toLocaleString('en-IN');
const rupees=n=>'₹'+Math.round(Number(n||0)).toLocaleString('en-IN');
const many=(n,one,more=one+'s')=>`${count(n)} ${Number(n)===1?one:more}`;
const days=n=>many(n,'day');
const persons=n=>many(n,'person','people');
const ms=value=>{const time=value?new Date(value).getTime():NaN;return Number.isFinite(time)?time:0;};
const newest=values=>{const top=Math.max(0,...values.map(ms));return top?new Date(top).toISOString():null;};
// India date and time of a saved moment, as the payroll screens write it: 02-12-2026 13:14.
export function trackerStamp(value){
 if(!ms(value))return '';
 const date=new Date(ms(value)+330*60000),two=n=>String(n).padStart(2,'0');
 return `${two(date.getUTCDate())}-${two(date.getUTCMonth()+1)}-${date.getUTCFullYear()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
}

// The days of one site: rows are {date,level,status,updatedAt} of the attendance approval, dates are the days the month's
// roster holds. A date kept under two spellings of the site counts once, at the higher level.
export function daysFacts(rows=[],dates=[]){
 const wanted=new Set(dates),best=new Map();
 for(const row of rows||[]){
  const date=String(row?.date||'').slice(0,10);if(!wanted.has(date))continue;
  const level=Number(row.level)||0,held=best.get(date);
  if(!held||level>held.level||(level===held.level&&ms(row.updatedAt)>ms(held.updatedAt)))best.set(date,{date,level,status:String(row.status||''),updatedAt:row.updatedAt||null});
 }
 const facts={total:dates.length,locked:0,waiting:{1:0,2:0,3:0,4:0},notReady:0,sentBack:0,unlocked:0,notStarted:0,lastAt:null,byDate:[]};
 for(const date of dates){
  const row=best.get(date);
  if(!row){facts.notStarted+=1;facts.byDate.push({date,level:0,status:'none'});continue;}
  facts.byDate.push({date,level:row.level,status:row.status});
  if(row.level>=LOCKED_LEVEL)facts.locked+=1;
  else if(row.status==='sent_back')facts.sentBack+=1;
  else if(row.status==='unlocked')facts.unlocked+=1;
  else if(row.status==='not_ready'||row.level<1)facts.notReady+=1;
  else facts.waiting[Math.min(4,row.level)]+=1;
 }
 facts.lastAt=newest([...best.values()].map(row=>row.updatedAt));
 return facts;
}

// Who holds the days that are not locked: the site itself (no batch, a batch still open, a day sent back or opened again:
// all of them are Site HR's to move) and then each approval level.
function dayHolders(day){
 const site=(day?.notStarted||0)+(day?.notReady||0)+(day?.sentBack||0)+(day?.unlocked||0),holders=[];
 if(site)holders.push({key:'siteHr',label:'Site (cards and batches)',days:site});
 for(const level of APPROVAL_LEVELS){const held=day?.waiting?.[level.level]||0;if(held)holders.push({key:level.key,label:level.label,days:held});}
 return holders;
}
const siteParts=day=>[[day.sentBack,'sent back to the site'],[day.unlocked,'opened again by a Director'],[day.notReady,'with a batch still open'],[day.notStarted,'with no batch yet']]
 .filter(([n])=>n).map(([n,words])=>`${count(n)} ${words}`);

// A rupee figure is told only where it adds up the pay of more than one person: one person's pay is not the tracker's to show.
const amount=(n,value)=>Number(n)>1?` · ${rupees(value)}`:'';
const sheetWords=sheet=>`${sheet.calcNo} ${sheet.schemeLabel||sheet.scheme||''}`.trim()+` · ${many(sheet.employees,'employee')}`+amount(sheet.employees,sheet.toPay);
const names=sheets=>sheets.map(sheet=>sheet.calcNo).join(', ');
const who=entry=>String(entry?.name||entry?.by||'').trim();
// The two schemes a salary is saved for, each with its own sheet, review, approval and bank file (owner, 1 Dec 2026).
// Site Staff (SITE, owner 4 Dec 2026) is a third sheet; it is named only where it has people.
const SCHEME_KEYS=Object.freeze(['HPC','FIX','SITE']);
const SCHEME_NAME=Object.freeze({HPC:'HPC',FIX:'Non-HPC',SITE:'Site Staff'});

// Where each saved sheet is. A sheet saved before the roster was unlocked has to be saved again (an approved one is opened
// again by a Director instead, so it is not judged), and so has one sent back; the others move on their own.
function sheetStages(facts){
 const sheets=facts.sheets||[],roster=facts.roster||{},open=sheets.filter(sheet=>sheet.status!=='approved');
 const stale=open.filter(sheet=>staleRefusal({calcNo:sheet.calcNo,site:facts.site,month:facts.month,savedLock:sheet.rosterLockedAt,liveLock:roster.lockedAt}));
 const returned=open.filter(sheet=>sheet.status==='returned'&&!stale.includes(sheet));
 const moving=sheets.filter(sheet=>!stale.includes(sheet)&&!returned.includes(sheet));
 return {stale,returned,moving,withRhr:moving.filter(sheet=>sheet.status==='saved'),withDirector:moving.filter(sheet=>sheet.status==='rhr_passed'),approved:sheets.filter(sheet=>sheet.status==='approved')};
}

// The state of each Sr No for one site and month. facts: see test/salary-tracker.test.mjs for the shape.
export function siteSteps(facts){
 const day=facts.days||daysFacts([],[]),roster=facts.roster||{},roles=facts.roles||{},sheets=facts.sheets||[],holds=facts.holds||{},bank=facts.bank||{};
 const locked=Boolean(roster.lockedAt),out=new Map();
 const put=(sr,state,text,extra={})=>out.set(sr,{...TRACKER_STEPS[sr-1],state,text,stops:extra.stops||[],by:extra.by||'',at:extra.at||null});

 // Sr 1: every day locked by the Directors, then Roster 1 marked final by HR.
 if(roster.roster1||locked)put(1,'done',roster.roster1?'Roster 1 is marked final.':'Locked for salary.',{by:who(roster.roster1)||roster.lockedBy||'',at:roster.roster1?.at||roster.lockedAt});
 else if(!day.total)put(1,'none','No day of this month is in the roster yet.');
 else if(day.locked>=day.total)put(1,'work',`All ${days(day.total)} are locked. `+(facts.monthEnded?'Roster 1 is to be marked final by HR.':'Roster 1 is marked final once the month has ended; the month has not ended yet.'),{at:day.lastAt});
 else{
  // The days are approved by the levels of Masters › Attendance Approval (Trip Cards); the named salary Directors and RHR
  // are not approvers of a day, so a level with nobody named there stops the days whoever is named for the salary.
  const approval=roles.approval||roles,empty=new Map();
  for(const holder of dayHolders(day))if(!(approval[holder.key]||[]).length)empty.set(holder.key,(empty.get(holder.key)||0)+holder.days);
  const stops=[...empty].map(([key,held])=>`No ${ROLE_ONE[key]} is named for this site on Masters › Attendance Approval (Trip Cards); ${days(held)} wait${held===1?'s':''} there.`);
  const waits=APPROVAL_LEVELS.filter(level=>day.waiting[level.level]).map(level=>`${count(day.waiting[level.level])} with ${level.label}`);
  put(1,stops.length?'stop':'work',[`${count(day.locked)} of ${days(day.total)} locked by the Directors.`,[...siteParts(day),...waits].join(', ')].filter(Boolean).join(' ')+(waits.length||siteParts(day).length?'.':''),{stops,at:day.lastAt});
 }

 // Sr 2: Roster 2 (other staff, machine punches) marked final by HR. It runs beside Sr 1.
 if(roster.roster2||locked)put(2,'done',roster.roster2?'Roster 2 is marked final.':'Locked for salary.',{by:who(roster.roster2)||roster.lockedBy||'',at:roster.roster2?.at||roster.lockedAt});
 else put(2,'work',facts.monthEnded?'Roster 2 (other staff) is to be marked final by HR, once no miss punch is left.':'Roster 2 (other staff) is marked final once the month has ended.');

 // Sr 3: Lock for salary. A Director's OTP unlocks it; every unlock is told. A day opened again after the rosters were
 // marked final is an open issue of Roster 1: the lock is refused until every day is locked again (lockRefusal).
 const unlocks=(roster.trail||[]).filter(entry=>entry?.action==='unlocked'),lastUnlock=unlocks[unlocks.length-1];
 const unlockWords=unlocks.length?`Unlocked ${many(unlocks.length,'time')}, last on ${trackerStamp(lastUnlock.at)}${who(lastUnlock)?' by '+who(lastUnlock):''}${lastUnlock.reason?`: “${lastUnlock.reason}”`:''}.`:'';
 const reopened=Math.max(0,(Number(day.total)||0)-(Number(day.locked)||0));
 if(locked)put(3,'done',['Locked for salary.',unlockWords].filter(Boolean).join(' '),{by:roster.lockedBy||'',at:roster.lockedAt});
 else if(roster.roster1&&roster.roster2&&reopened)put(3,'stop',['Both rosters are final.',unlockWords].filter(Boolean).join(' '),
  {stops:[`${days(reopened)} ${reopened===1?'is':'are'} not locked by the Directors (opened again after the rosters were marked final). Lock for salary is refused until every day is locked again.`]});
 else if(roster.roster1&&roster.roster2)put(3,'work',['Both rosters are final. HR presses Lock for salary.',unlockWords].filter(Boolean).join(' '));
 else put(3,'none',[unlockWords,'Locked once Roster 1 and Roster 2 are both final.'].filter(Boolean).join(' '));

 // facts.master: the people with payable days in the locked roster against the salary master, as Salary Processing judges
 // them: {schemes:{HPC,FIX:{working,incomplete,noBank}},noScheme,hrWarning}. Given for every locked site, on Step 1 and
 // for the pressed site alike. A scheme with people to pay and no sheet is still to be saved, whatever the other scheme
 // has reached; a calculation saved before the split (ALL) holds both.
 const master=facts.master||null,part=key=>master?.schemes?.[key]||{working:0,incomplete:0,noBank:0};
 const has=key=>sheets.some(sheet=>sheet.scheme===key||sheet.scheme==='ALL');
 const unsaved=master?SCHEME_KEYS.filter(key=>part(key).working>0&&!has(key)):[];

 // Sr 7: the saved sheets.
 const {stale,returned,moving,withRhr,withDirector,approved}=sheetStages(facts);
 const lastSave=[...sheets].sort((a,b)=>ms(b.savedAt)-ms(a.savedAt))[0];
 if(!sheets.length)put(7,locked?'work':'none',locked?'Office HR calculates the salary and saves it.':'Saved once the roster is locked for salary.');
 else if(stale.length)put(7,'stop',sheets.map(sheetWords).join('; '),{by:lastSave?.savedBy||'',at:lastSave?.savedAt,
  stops:stale.map(sheet=>locked?`${sheet.calcNo} is out of date, to be saved again by Office HR: it was saved before the roster was unlocked and locked again.`
   :`${sheet.calcNo} is out of date, to be saved again by Office HR after the lock: it was saved before the roster was unlocked.`)});
 else if(returned.length)put(7,'work',returned.map(sheet=>`${sheet.calcNo} sent back to Office HR${sheet.sentBack?.by?' by '+sheet.sentBack.by:''}${sheet.sentBack?.remark?`: “${sheet.sentBack.remark}”`:''}`).join('; ')+'. Office HR corrects it and saves again.',{by:returned[0].sentBack?.by||'',at:returned[0].sentBack?.at||null});
 else if(unsaved.length)put(7,'work',`${sheets.map(sheetWords).join('; ')}. Not saved yet: ${unsaved.map(key=>`${SCHEME_NAME[key]} (${persons(part(key).working)} with payable days)`).join(', ')}.`,{by:lastSave?.savedBy||'',at:lastSave?.savedAt});
 else put(7,'done',sheets.map(sheetWords).join('; '),{by:lastSave?.savedBy||'',at:lastSave?.savedAt});
 // Every scheme with people to pay has its sheet, and none is to be saved again.
 const complete=out.get(7).state==='done';

 // Sr 5: Salary Processing saves a scheme only when every person of that scheme with payable days has a usable salary
 // master line; the other scheme's people never hold it up, and the people with no scheme are never calculated. So a
 // scheme with such people and no sheet is a stop; the people with no scheme are told at every stage and stop nothing
 // but their own salary. Without facts.master (a caller that did not read the master) Sr 5 is not judged.
 if(!locked)put(5,'none','Read once the roster is locked for salary.');
 else if(master){
  const noScheme=Number(master.noScheme)||0,total=SCHEME_KEYS.reduce((sum,key)=>sum+part(key).working,0)+noScheme,noBank=SCHEME_KEYS.reduce((sum,key)=>sum+part(key).noBank,0);
  const blocked=SCHEME_KEYS.filter(key=>part(key).incomplete>0&&!has(key));
  const summary=(total?`${persons(total)} ${total===1?'has':'have'} payable days in the locked roster: ${SCHEME_KEYS.filter(key=>key!=='SITE'||part(key).working).map(key=>`${SCHEME_NAME[key]} ${count(part(key).working)}`).join(', ')}${noScheme?`, no scheme ${count(noScheme)}`:''}.`
   :'Nobody has payable days in the locked roster.')+(noBank?` ${count(noBank)} without bank details (their salary goes on hold at approval).`:'');
  // Until this server has HR Pulse's details, a line they would complete is counted as missing: nothing is called
  // stopped, or complete, on such a count.
  if(master.hrWarning&&(blocked.length||noScheme))put(5,'work',`${summary} ${master.hrWarning}`);
  else{
   const stops=blocked.map(key=>`${SCHEME_NAME[key]}: ${persons(part(key).incomplete)} with payable days ${part(key).incomplete===1?'has':'have'} no usable salary master line. Office HR completes the salary master before ${SCHEME_NAME[key]} can be saved.`);
   if(noScheme)stops.push(`${persons(noScheme)} with payable days ${noScheme===1?'has':'have'} no scheme (HPC or Non-HPC) in the salary master. No salary is calculated for them until Office HR chooses one.`);
   put(5,blocked.length||(noScheme>0&&total===noScheme&&!sheets.length)?'stop':'done',summary,{stops});
  }
 }
 else if(sheets.length)put(5,'done','A salary sheet was saved from the locked roster.');
 else put(5,'work','The roster is locked. Office HR checks the salary master and calculates.');

 put(6,'optional',facts.adjustments?`${many(facts.adjustments,'entry','entries')} for the month`:'None entered (optional)');
 put(8,complete?'done':'none',complete?'The salary sheet, PF report and TDS report can be taken from Salary Processing.':'Ready once the salary is saved.');

 // Sr 9, 10 and 4: each scheme's sheet moves on its own, so one can be with the Director while another is with RHR or
 // not saved yet. The approvals are complete only when every scheme with people to pay has its sheet through them.
 const allApproved=complete&&approved.length===sheets.length,passed=moving.filter(sheet=>sheet.status!=='saved'),again=[...stale,...returned];
 const rest=[again.length&&`To be saved again: ${names(again)}.`,unsaved.length&&`Not saved yet: ${unsaved.map(key=>SCHEME_NAME[key]).join(', ')}.`].filter(Boolean).join(' ');
 const lastOf=key=>[...sheets].filter(sheet=>sheet[key]?.at).sort((a,b)=>ms(b[key].at)-ms(a[key].at))[0]?.[key]||null;
 if(!moving.length)put(9,'none','RHR reviews once the salary is saved.');
 else if(withRhr.length)put(9,'work',`With RHR: ${names(withRhr)}.`);
 else if(complete)put(9,'done','RHR has passed '+(sheets.length===1?'the sheet.':'every sheet.'),{by:lastOf('rhr')?.by||'',at:lastOf('rhr')?.at||null});
 else put(9,'work',`RHR has passed ${names(passed)}. ${rest}`,{by:lastOf('rhr')?.by||'',at:lastOf('rhr')?.at||null});
 if(!moving.length)put(10,'none','The Director approves once RHR has passed the sheet.');
 else if(withDirector.length)put(10,'work',`With the Director: ${names(withDirector)}.`);
 else if(allApproved)put(10,'done','Approved for payment: '+names(approved)+'.',{by:lastOf('director')?.by||'',at:lastOf('director')?.at||null});
 else if(approved.length&&approved.length===moving.length)put(10,'work',`Approved for payment: ${names(approved)}. ${rest}`,{by:lastOf('director')?.by||'',at:lastOf('director')?.at||null});
 else put(10,'none','The Director approves once RHR has passed the sheet.');
 if(!moving.length)put(4,'none','Approvals start once the salary is saved.');
 else if(allApproved)put(4,'done','Every sheet is approved for payment.',{by:out.get(10).by,at:out.get(10).at});
 else put(4,'work',[[withRhr.length&&`${names(withRhr)} with RHR`,withDirector.length&&`${names(withDirector)} with the Director`,approved.length&&`${names(approved)} approved`].filter(Boolean).join(', ')+'.',rest].filter(Boolean).join(' '));

 // Sr 11 to 13: the bank file of what is approved, the holds, and the separate file of what was released.
 const files=kind=>(bank.files||[]).filter(file=>file.kind===kind),fileWords=list=>list.map(file=>`${file.fileNo} · ${many(file.employees,'salary','salaries')}${amount(file.employees,file.total)}`).join('; ');
 const lastFile=list=>[...list].sort((a,b)=>ms(b.exportedAt)-ms(a.exportedAt))[0];
 const noFinance=!(roles.finance||[]).length,financeStop='No Finance login is named for this site. An MIS administrator names one on Salary Processing.';
 const bankStep=(sr,kind,waiting,doneWords)=>{
  const list=files(kind),last=lastFile(list);
  if(waiting?.count>0)return put(sr,noFinance?'stop':'work',[`${many(waiting.count,'salary waits','salaries wait')} for the bank file${amount(waiting.count,waiting.amount)}.`,list.length&&`Exported: ${fileWords(list)}.`].filter(Boolean).join(' '),{stops:noFinance?[financeStop]:[],by:last?.exportedBy||'',at:last?.exportedAt||null});
  return put(sr,'done',list.length?`Exported: ${fileWords(list)}.`:doneWords,{by:last?.exportedBy||'',at:last?.exportedAt||null});
 };
 if(!approved.length){
  put(11,'none','The bank file opens once a Director approves the sheet.');
  put(12,'none','Holds are released after the approval.');
  put(13,'none','Opens once a held salary is released.');
 }else{
  bankStep(11,'main',bank.waitingMain,'No salary waits for the bank file.');
  const holdParts=[[holds.byRhr,'by RHR'],[holds.byDirector,'by a Director'],[holds.bySystem,'with no bank details']].filter(([n])=>n).map(([n,words])=>`${count(n)} ${words}`).join(', ');
  if(holds.onHold>0)put(12,'work',`${many(holds.onHold,'salary','salaries')} on hold${amount(holds.onHold,holds.amount)}${holdParts?` (${holdParts})`:''}. RHR releases each with a Director's OTP.`);
  else put(12,'done',holds.released?`${many(holds.released,'held salary','held salaries')} released; none is on hold.`:'No salary is on hold.');
  if(holds.onHold>0&&!(bank.waitingRelease?.count>0))put(13,'none',files('release').length?`Exported: ${fileWords(files('release'))}. The rest follow once released.`:'Opens once a held salary is released.');
  else bankStep(13,'release',bank.waitingRelease,'No released salary waits for a bank file.');
 }
 return TRACKER_STEPS.map(step=>out.get(step.sr));
}

// The line of one site on Step 1: the thirteen boxes, where it stands, who it waits with and what is to be fixed.
export function siteLine(facts){
 const steps=siteSteps(facts),step=sr=>steps[sr-1],day=facts.days||daysFacts([],[]),sheets=facts.sheets||[];
 const at=steps.find(one=>CHAIN.includes(one.sr)&&one.state!=='done')||null;
 // A sheet that moves on its own is with RHR or the Directors whatever holds the rest of the site.
 const stages=sheetStages(facts),also=[stages.withRhr.length&&['rhr','RHR'],stages.withDirector.length&&['director','Directors']].filter(Boolean);
 const held=holders=>{waitingWith=holders.map(holder=>`${holder.label} ${days(holder.days)}`).join(' · ');turn=[...new Set(holders.map(holder=>holder.key))];};
 let waitingWith='Nothing waits',turn=[];
 if(at?.sr===1){
  const holders=day.total&&day.locked<day.total?dayHolders(day):[];
  if(!day.total)waitingWith='Nothing yet';
  else if(!holders.length){waitingWith='HR (mark Roster 1 final)';turn=['officeHr'];}
  else held(holders);
 }else if(at?.sr===2){waitingWith='HR (mark Roster 2 final)';turn=['officeHr'];}
 else if(at?.sr===3){
  // Stopped by a day opened again: it waits with whoever holds that day, not with HR's Lock button.
  if(at.state==='stop'&&dayHolders(day).length)held(dayHolders(day));
  else{waitingWith='HR (Lock for salary)';turn=['officeHr'];}
 }
 else if(at?.sr===5||at?.sr===7){waitingWith=[at.sr===5?'Office HR (salary master)':'Office HR',...also.map(([,label])=>label)].join(' · ');turn=['officeHr',...also.map(([key])=>key)];}
 else if(at?.sr===9){const director=stages.withDirector.length>0;waitingWith=director?'RHR · Directors':'RHR';turn=director?['rhr','director']:['rhr'];}
 else if(at?.sr===10){waitingWith='Directors';turn=['director'];}
 else if(at?.sr===11||at?.sr===13){waitingWith='Finance';turn=['finance'];}
 else if(at?.sr===12){waitingWith='RHR and Directors (release with OTP)';turn=['rhr','director'];}
 const roster=facts.roster||{};
 const lastMovementAt=newest([day.lastAt,roster.roster1?.at,roster.roster2?.at,roster.lockedAt,...(roster.trail||[]).map(entry=>entry?.at),
  ...sheets.flatMap(sheet=>[sheet.savedAt,sheet.sentBack?.at,sheet.rhr?.at,sheet.director?.at]),...(facts.bank?.files||[]).map(file=>file.exportedAt),facts.lastTrailAt]);
 return {site:facts.site,steps:steps.map(one=>({sr:one.sr,state:one.state})),standsAt:at?{sr:at.sr,title:at.title,state:at.state}:null,waitingWith,turn,
  stops:[...new Set(steps.flatMap(one=>one.stops))],lastMovementAt};
}

// ---- People, problems and who may see the tracker ----
// "Is the user working?" is answered with what is kept, and no more: signed in now (seen in the last 15 minutes, the
// User Sessions rule), last seen, and the last payroll action. A signed-in browser is not called "working".
export const SIGNED_IN_MINUTES=15;
export const PROBLEM_DAYS=7;
// The requests that are payroll work. A refused or failed one is a problem the person saw on the screen.
export const PAYROLL_PATHS=Object.freeze(['/api/attendance-approval','/api/final-roster','/api/salary']);
const lower=value=>String(value||'').trim().toLowerCase();
const ROLE_ORDER=Object.freeze(['siteHr','officeHr','rhr','director','finance']);
const PERSON_ROLE=Object.freeze({...ROLE_ONE,finance:'Finance'});
export const OTHER_ROLE='Other login';

// The people of one site. approvers: [{level,scope,login}] of Attendance Approval, finance: the same shape at FINANCE_LEVEL.
// rhr and director carry the named RHR and Directors of the salary sheet; approval holds the attendance levels alone.
export function siteRoles({approvers=[],finance=[],site}){
 const at=level=>approversFor(approvers,site,level);
 const approval={siteHr:at(1),officeHr:at(2),rhr:at(3),director:at(4)};
 return {siteHr:approval.siteHr,officeHr:approval.officeHr,rhr:[...new Set([...approval.rhr,...NAMED_RHR])],director:[...new Set([...approval.director,...NAMED_DIRECTORS])],
  finance:approversFor(finance,site,FINANCE_LEVEL),approval};
}

// The sites a login sees on the tracker: every site for an MIS administrator, a named RHR and a named Director; else the
// sites where it is RHR (Level 3) or Director (Level 4). Site HR, Office HR and Finance do not see it.
export function trackerSites({sites=[],approvers=[],login,administrator=false}){
 const person=lower(login);
 if(administrator)return [...sites];
 if(!person)return [];
 if(NAMED_RHR.includes(person)||NAMED_DIRECTORS.includes(person))return [...sites];
 return sites.filter(site=>approversFor(approvers,site,3).includes(person)||approversFor(approvers,site,4).includes(person));
}

// One line per login of the site. turn: the role keys whose turn it is (siteLine). names: Map(login → name).
// sessions: Map(login → {lastSeenAt,signedIn}). actions: [{login,what,at}] of the site's payroll. problems: siteProblems.
// A login that acted or was refused here without being named for the site (an MIS administrator, say) is told last.
export function peopleRows({roles={},turn=[],names=new Map(),sessions=new Map(),actions=[],problems=[]}={}){
 const people=new Map(),person=login=>people.get(login)||people.set(login,{login,keys:[],last:null,problems:0}).get(login);
 for(const key of ROLE_ORDER)for(const login of roles[key]||[]){const one=lower(login);if(one&&!person(one).keys.includes(key))person(one).keys.push(key);}
 for(const action of actions||[]){
  const one=lower(action?.login);if(!one||!ms(action.at))continue;
  const row=person(one);if(!row.last||ms(action.at)>ms(row.last.at))row.last={what:String(action.what||''),at:new Date(ms(action.at)).toISOString()};
 }
 for(const problem of problems||[]){const one=lower(problem?.login);if(one)person(one).problems+=1;}
 const rank=row=>row.keys.length?ROLE_ORDER.indexOf(row.keys[0]):ROLE_ORDER.length;
 return [...people.values()].map(row=>{
  const session=sessions.get(row.login)||{};
  return {login:row.login,name:names.get(row.login)||row.login,roles:row.keys.length?row.keys.map(key=>PERSON_ROLE[key]):[OTHER_ROLE],rank:rank(row),signedIn:Boolean(session.signedIn),
   lastSeenAt:session.lastSeenAt||null,lastAction:row.last,problems:row.problems,turn:row.keys.some(key=>turn.includes(key))};
 }).sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name)||a.login.localeCompare(b.login)).map(({rank:_rank,...row})=>row);
}

// The site a recorded request named: the audit trail keeps the fields a request sent ({field,before,after}).
export function problemSite(event){
 const fields=Array.isArray(event?.changedFields)?event.changedFields:[];
 const entry=fields.find(one=>lower(one?.field)==='site');
 return String(entry?.after||entry?.before||'').trim();
}

const REQUEST_WORDS=Object.freeze({
 'GET /api/payroll-dashboard/status':'Open the Payroll Dashboard','GET /api/payroll-dashboard/site':'Open a site on the Payroll Dashboard',
 'GET /api/attendance-approval':'Open Attendance Approval','GET /api/attendance-approval/day':'Open a day on Attendance Approval','POST /api/attendance-approval/act':'Approve or send back a day',
 'POST /api/attendance-approval/no-work':'Mark a day “No work at site”','POST /api/attendance-approval/sample':'Send a sample approval message','GET /api/attendance-approval/lock':'Check whether a day is locked',
 'POST /api/attendance-approval/unlock':'Ask a Director\'s OTP to open a locked day','POST /api/attendance-approval/unlock/verify':'Enter the OTP to open a locked day',
 'GET /api/attendance-approval/approvers':'Open the approvers','PUT /api/attendance-approval/approvers':'Save the approvers',
 'GET /api/final-roster':'Open the Final Attendance Roster','GET /api/final-roster/site':'Open the roster of a site','POST /api/final-roster/sanction':'Decide a miss punch','GET /api/final-roster/sanctions':'Open the miss punch decisions',
 'PUT /api/final-roster/staff-ot':'Save the OT of other staff','GET /api/final-roster/holidays':'Open the public holidays','GET /api/final-roster/pay-lists':'Open the No-PH and Mess exemption lists','POST /api/final-roster/pay-lists':'Ask for the OTP to change a No-PH or Mess exemption list','POST /api/final-roster/pay-lists/verify':'Enter the OTP of a No-PH or Mess exemption list','POST /api/final-roster/holidays':'Ask for the OTP to add a public holiday','POST /api/final-roster/holidays/verify':'Enter the OTP of a public holiday','DELETE /api/final-roster/holidays/:id':'Ask for the OTP to remove a public holiday',
 'POST /api/final-roster/final':'Mark a roster final or take it back','POST /api/final-roster/lock':'Lock the roster for salary','POST /api/final-roster/unlock':'Ask a Director\'s OTP to unlock the roster',
 'POST /api/final-roster/unlock/verify':'Enter the OTP to unlock the roster','GET /api/final-roster/salary':'Open the salary lines of the roster',
 'GET /api/salary':'Open Salary Processing','GET /api/salary/master':'Open the salary master','POST /api/salary/master':'Save a salary master line','GET /api/salary/rules':'Open the designation rules','POST /api/salary/rules':'Save a designation rule',
 'GET /api/salary/adjustments':'Open other income and deductions','POST /api/salary/adjustments':'Save other income and deductions','POST /api/salary/other-adjustments':'Save other income and deductions',
 'POST /api/salary/other-adjustments/delete':'Delete an other income or deduction entry','GET /api/salary/readiness':'Check what stops the salary','GET /api/salary/calculate':'Calculate the salary',
 'GET /api/salary/arrears':'Open the arrears','POST /api/salary/arrears':'Save arrears','POST /api/salary/delete':'Delete a saved salary calculation','POST /api/salary/save':'Save the salary calculation',
 'GET /api/salary/run':'Open a saved salary sheet','GET /api/salary/statutory':'Open the PF and TDS reports','GET /api/salary/review':'Open the salary sheet for review','GET /api/salary/ledger':'Open the hold salary ledger',
 'POST /api/salary/review/hold':'Put a salary on hold','POST /api/salary/review/unhold':'Take a hold off','POST /api/salary/review/pass':'Pass the sheet to the Director','POST /api/salary/review/approve':'Approve the salary sheet',
 'POST /api/salary/review/return':'Send the salary sheet back','POST /api/salary/review/otp':'Ask a Director\'s OTP','POST /api/salary/review/otp/verify':'Enter the Director\'s OTP',
 'GET /api/salary/bank':'Open the bank file','POST /api/salary/bank/export':'Export the bank file','POST /api/salary/bank/download':'Download a bank file again','GET /api/salary/finance':'Open the Finance logins','PUT /api/salary/finance':'Save the Finance logins',
});
// Plain words for a payroll request; a request this list does not know reads as its method and path.
export function requestWords(method,path){
 const verb=String(method||'').trim().toUpperCase(),route=(String(path||'').trim().replace(/\/+$/,'')||'/').replace(/^(\/api\/final-roster\/holidays)\/[^/]+$/,'$1/:id');
 return REQUEST_WORDS[`${verb} ${route}`]||`${verb} ${String(path||'').trim()}`.trim();
}

// The problems of one site, newest first. events: failed payroll requests {id,at,login,name,method,path,reason,status,
// changedFields}. A request that named this site is told whoever made it; one that named no site (a read, mostly) is told
// only for the people of the site, marked siteNamed false. Another site's, and one with nobody signed in, are left out.
export function siteProblems(events,{site,logins=[],names=new Map()}={}){
 const key=siteKey(site),people=new Set((logins||[]).map(lower));
 return (events||[]).map(event=>{
  const login=lower(event?.login);if(!login||String(event.path||'').startsWith('/api/salary/tracker'))return null;
  const named=problemSite(event);
  if(named?siteKey(named)!==key:!people.has(login))return null;
  return {id:event.id,at:event.at,login,name:String(event.name||'').trim()||names.get(login)||login,what:requestWords(event.method,event.path),status:Number(event.status)||null,
   message:String(event.reason||'').trim()||(event.status?`HTTP ${event.status}`:''),siteNamed:Boolean(named)};
 }).filter(Boolean).sort((a,b)=>ms(b.at)-ms(a.at));
}

const DAY_WORDS=Object.freeze({approved:'Approved a day',sent_back:'Sent a day back',taken_back:'Took a day back',unlocked:'Opened a locked day with a Director\'s OTP',no_work_marked:'Marked a day “No work at site”',
 batch_reopened:'A batch of the day was opened again',batches_changed:'The batches of the day changed'});
const ROSTER_WORDS=Object.freeze({'roster1-final':'Marked Roster 1 final','roster1-taken-back':'Took Roster 1 back','roster2-final':'Marked Roster 2 final','roster2-taken-back':'Took Roster 2 back',
 locked:'Locked the roster for salary',unlocked:'Unlocked the roster with a Director\'s OTP'});
// Plain words for a trail entry. kind: 'day' (attendance approval), 'roster' (final roster) or 'salary' (salary trail).
export const trailWords=(action,kind='salary')=>(kind==='day'?DAY_WORDS:kind==='roster'?ROSTER_WORDS:TRAIL)[action]||String(action||'');

// How long nothing has moved, counted up to the moment the tracker was read: "idle 2 d 5 h".
export function idleWords(from,to){
 const start=ms(from),end=ms(to);
 if(!start||!end||end<=start)return '';
 const minutes=Math.floor((end-start)/60000),whole=Math.floor(minutes/1440),hours=Math.floor((minutes%1440)/60);
 return 'idle '+(whole?`${whole} d ${hours} h`:hours?`${hours} h`:`${minutes} min`);
}

// One day of the month in Sr 1, as the screen draws it: the colour of its box and who holds the day.
export function dayBox(day){
 const level=Number(day?.level)||0,status=String(day?.status||'');
 if(level>=LOCKED_LEVEL)return {state:'done',words:'Locked by the Directors'};
 if(status==='sent_back')return {state:'stop',words:'Sent back to the site'};
 if(status==='unlocked')return {state:'work',words:'Opened again with a Director\'s OTP, for a correction at the site'};
 if(status==='not_ready')return {state:'none',words:'A batch of the day is still open at the site'};
 if(level<1)return {state:'none',words:'No batch of trip cards yet'};
 return {state:'work',words:'Waits with '+APPROVAL_LEVELS[Math.min(4,level)-1].label};
}

// The month the tracker opens on: the month before today's (India date YYYY-MM-DD), never before the first roster month.
export function defaultTrackerMonth(today){
 const [year,month]=String(today||'').slice(0,7).split('-').map(Number);
 if(!year||!month)return ROSTER_FIRST_MONTH;
 const before=month===1?`${year-1}-12`:`${year}-${String(month-1).padStart(2,'0')}`;
 return before<ROSTER_FIRST_MONTH?ROSTER_FIRST_MONTH:before;
}
