// Payroll Dashboard: what a date opens, to the end (owner, 3 Dec 2026: "give me drill down option till the end and
// give me all the details step wise"). Under the step that named the date:
//   Approvals of the date (its whole history: who, when, from where, why; its batches and cards in words),
//   People on duty (exactly the attendance register's duties, and the cards it left out with its reason),
//   Cards of the person pressed (each card as it is saved: the last step).
// Used by Sr 1 (a date of Step 2 · Days) and by Sr 3 (the date of an exception line). It reads only.
import React,{useEffect,useRef,useState} from 'react';
import {istTime} from '../shared/attendance-approval.mjs';

const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const figure=value=>value===null||value===undefined||value===''?'':Number(value).toLocaleString('en-IN');
const plural=(count,one,many=one+'s')=>`${count} ${count===1?one:many}`;
// A date with no day behind it has nobody on duty: the attendance register is not asked for it.
const NO_DAY=new Set(['outside','none','no_batch','']);

// One reader for the dashboard's reads: the answer, or the server's own words for a refusal.
export const payrollReader=(fetcher,session)=>async url=>{
 const response=await fetcher(url,{cache:'no-store',headers:{Authorization:'Bearer '+session.token}}),answer=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(answer.error||'The Payroll Dashboard is unavailable.');
 return answer;
};

// The cards of one person on one date, as they are saved: the last step. cards: the answer of /cards.
export function CardsSection({ReportSection,sectionKey,title,cards}){
 const cardColumns=[{key:'cardNo',label:'Card no.',value:r=>r.cardNo},{key:'book',label:'Book',value:r=>r.book||''},{key:'shift',label:'Shift',value:r=>r.shift||''},{key:'machine',label:'Machine',value:r=>r.machine||''},
  {key:'openingHmr',label:'Opening HMR',value:r=>figure(r.openingHmr)},{key:'closingHmr',label:'Closing HMR',value:r=>figure(r.closingHmr)},{key:'openingKmr',label:'Opening KMR',value:r=>figure(r.openingKmr)},{key:'closingKmr',label:'Closing KMR',value:r=>figure(r.closingKmr)},
  {key:'trips',label:'Trips',value:r=>figure(r.trips)},{key:'entered',label:'Entered',value:r=>r.entered||''},{key:'savedBy',label:'Saved by',value:r=>r.savedBy||''},{key:'savedAt',label:'Saved on',value:r=>r.savedAt?istTime(r.savedAt):''},
  {key:'changedAt',label:'Changed on',value:r=>r.changedAt?istTime(r.changedAt):''},{key:'revision',label:'Saved (times)',value:r=>figure(r.revision)},{key:'batch',label:'Batch',value:r=>r.batch||''},{key:'review',label:'To review',value:r=>r.review||'',wrap:true}];
 const entries=cards?.entries||[];
 const cardWords=[cards.cards.length?`${plural(cards.cards.length,'card')} behind this person's duties on the date, each as it is saved. This is the last step.`:'',
  entries.length?'Without a card: '+entries.map(entry=>[entry.what,entry.shift,entry.machine].filter(Boolean).join(', ')+(entry.note?` (${entry.note})`:'')).join('; ')+'.':''].filter(Boolean).join(' ');
 return <ReportSection key={sectionKey} reportKey="Payroll Dashboard day cards" title={title} category="payroll-dashboard-cards" dataReady recordDateFilter={false}
  description={cardWords||'No card.'} rows={cards.cards||[]} columns={cardColumns} rowKey={r=>r.cardNo} emptyMessage="This duty has no card: it is an entry made without one."/>;
}
// The cards step with its own read, for a day of a person of the roster (employee: "n:" + the employee number).
// It is the attendance register's answer, so it may wait as the register does.
export function PersonCards({session,fetcher,ReportSection,site,date,employee,who='',title,refresh=0}){
 const [cards,setCards]=useState(null),[error,setError]=useState('');
 const run=useRef(0);
 useEffect(()=>{
  const mine=++run.current;setError('');
  payrollReader(fetcher,session)(`/api/payroll-dashboard/cards?site=${encodeURIComponent(site)}&date=${date}&employee=${encodeURIComponent(employee)}`)
   .then(answer=>{if(run.current===mine)setCards(answer);}).catch(e=>{if(run.current===mine){setError(e.message);setCards(null);}});
  return()=>{run.current++;};
 },[site,date,employee,refresh]);
 if(error)return <p className="cr-error" role="alert">{error}</p>;
 if(!cards)return <p className="cr-progress" role="status">Reading the cards of {who} · {shortDate(date)}… It may wait a few seconds for the biometric punches.</p>;
 return <CardsSection ReportSection={ReportSection} sectionKey={'pd-person-cards-'+site+date+employee} title={title} cards={cards}/>;
}

// The steps as they are drawn. first: the number of the Approvals step (3 under Sr 1 · Step 2 and Sr 3 · Step 2).
// person: the line of People on duty that was pressed ({open,employeeId,employeeName}).
export function DayStepsView({ReportSection,site,date,first=3,day=null,dayError='',people=null,peopleError='',peopleReading=false,person=null,cards=null,cardsError='',onOpenPerson}){
 const on=`${site} · ${shortDate(date)}`;
 const trailColumns=[{key:'level',label:'Level',value:r=>r.level||''},{key:'what',label:'What was done',value:r=>r.what},{key:'by',label:'By',value:r=>r.by||''},
  {key:'at',label:'When',value:r=>r.at?istTime(r.at):''},{key:'from',label:'From',value:r=>r.from||''},{key:'reason',label:'Reason',value:r=>r.reason||'',wrap:true}];
 const trail=(day?.trail||[]).map((line,index)=>({...line,n:index+1}));
 const stands=day?[day.stands&&`Stands at: ${day.stands}${day.lockedAt?` (${istTime(day.lockedAt)}${day.lockedBy?', '+day.lockedBy:''})`:''}.`,day.countedLabel&&`Counted in attendance: ${day.countedLabel}.`,...(day.words||[])].filter(Boolean).join(' '):'';

 const lines=people?.lines||[],left=lines.filter(line=>!line.counted).length;
 const peopleColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId||''},{key:'employeeName',label:'Employee',value:r=>r.employeeName||''},{key:'shift',label:'Shift',value:r=>r.shift||''},
  {key:'cameFrom',label:'Came from',value:r=>r.cameFrom||''},{key:'machine',label:'Machine',value:r=>r.machine||''},{key:'trips',label:'Trips',value:r=>figure(r.trips)},{key:'hours',label:'Hours',value:r=>figure(r.hours)},
  {key:'entered',label:'Entered',value:r=>r.entered||''},{key:'batch',label:'Batch',value:r=>r.batch||''},{key:'cards',label:'Cards',value:r=>r.cards||''},
  {key:'counted',label:'Counted',value:r=>r.counted?'Yes':'No',render:r=><span className={'pd-state '+(r.counted?'pd-done':'pd-day-sent_back')}>{r.counted?'Yes':'No'}</span>},
  {key:'note',label:'Note',value:r=>r.note||'',wrap:true}];
 const peopleWords=!people?'':!people.counted?`Nobody is counted for this date. ${people.reason}`
  :`${plural(people.duties,'duty','duties')} of ${plural(people.people,'person','people')} counted in attendance, exactly as the attendance register holds them.${left?` ${plural(left,'card')} the register did not count ${left===1?'is':'are'} listed after them, with its reason.`:''} Press a line for the cards.`;

 const who=person?[person.employeeId,person.employeeName].filter(Boolean).join(' ')||person.cameFrom||'Card':'';

 return <>
  {dayError&&<p className="cr-error" role="alert">{dayError}</p>}
  {!day&&!dayError&&<p className="cr-progress" role="status">Reading the approvals of {on}…</p>}
  {day&&<ReportSection key={'pd-day-'+site+date} reportKey="Payroll Dashboard day approvals" title={`Step ${first} · ${on} · Approvals`} category="payroll-dashboard-day" dataReady recordDateFilter={false}
   description={stands||'Nothing is kept for this date.'} rows={trail} columns={trailColumns} rowKey={r=>r.n} emptyMessage="Nothing has been done to this date yet: no approval, no send-back, no reopening."/>}
  {peopleError&&<p className="cr-error" role="alert">{peopleError}</p>}
  {peopleReading&&!people&&!peopleError&&<p className="cr-progress" role="status">Reading the attendance register for {on}… It may wait a few seconds for the biometric punches.</p>}
  {people&&<ReportSection key={'pd-people-'+site+date} reportKey="Payroll Dashboard day people" title={`Step ${first+1} · ${on} · People on duty`} category="payroll-dashboard-people" dataReady={!peopleReading} recordDateFilter={false}
   description={peopleWords} rows={lines} columns={peopleColumns} rowKey={r=>r.key} rowClassName={r=>[person?.open===r.open?'report-row-picked':'',r.counted?'':'pd-left'].filter(Boolean).join(' ')}
   onRowClick={r=>onOpenPerson(r)} emptyMessage={people.counted?'The attendance register holds no duty for this date.':'Nobody is counted for this date.'}/>}
  {person&&cardsError&&<p className="cr-error" role="alert">{cardsError}</p>}
  {person&&!cards&&!cardsError&&<p className="cr-progress" role="status">Reading the cards of {who} · {shortDate(date)}…</p>}
  {person&&cards&&<CardsSection ReportSection={ReportSection} sectionKey={'pd-cards-'+site+date+person.open} title={`Step ${first+2} · ${who} · ${shortDate(date)} · Cards`} cards={cards}/>}
 </>;
}

// The steps with their reads. The approvals are read first; the attendance register (the one read here that may wait
// for HR Pulse) is asked only when the date has a day behind it. refresh: a number the owner's Refresh button raises.
export default function DaySteps({session,fetcher,ReportSection,site,date,first=3,refresh=0}){
 const [day,setDay]=useState(null),[dayError,setDayError]=useState('');
 const [people,setPeople]=useState(null),[peopleError,setPeopleError]=useState(''),[peopleReading,setPeopleReading]=useState(false);
 const [person,setPerson]=useState(null),[cards,setCards]=useState(null),[cardsError,setCardsError]=useState('');
 const run=useRef(0),cardRun=useRef(0),shown=useRef('');
 const ask=payrollReader(fetcher,session),where=`site=${encodeURIComponent(site)}&date=${date}`;
 const loadCards=async chosen=>{
  const mine=++cardRun.current;setCardsError('');
  try{const answer=await ask(`/api/payroll-dashboard/cards?${where}&employee=${encodeURIComponent(chosen.open)}`);if(cardRun.current===mine)setCards(answer);}
  catch(e){if(cardRun.current===mine){setCardsError(e.message);setCards(null);}}
 };
 // again: the same date read once more (Refresh); what is on screen stays until the new answer is here.
 const load=async again=>{
  const mine=++run.current;
  if(!again){cardRun.current++;setDay(null);setPeople(null);setPerson(null);setCards(null);setCardsError('');}
  setDayError('');setPeopleError('');
  let answer=null;
  try{answer=await ask('/api/payroll-dashboard/day?'+where);if(run.current!==mine)return;setDay(answer);}
  catch(e){if(run.current===mine){cardRun.current++;setDayError(e.message);setDay(null);setPeople(null);setPerson(null);setCards(null);setCardsError('');}return;}
  if(NO_DAY.has(answer.state||'')){setPeople(null);return;}
  setPeopleReading(true);
  try{const found=await ask('/api/payroll-dashboard/day-people?'+where);if(run.current===mine)setPeople(found);}
  catch(e){if(run.current===mine){setPeopleError(e.message);setPeople(null);}}
  finally{if(run.current===mine)setPeopleReading(false);}
 };
 useEffect(()=>{
  const key=site+'|'+date,again=shown.current===key;
  shown.current=key;void load(again);
  if(again&&person)void loadCards(person);
  return()=>{run.current++;cardRun.current++;};
 },[site,date,refresh]);
 const openPerson=line=>{setPerson(line);setCards(null);void loadCards(line);};
 return <DayStepsView ReportSection={ReportSection} site={site} date={date} first={first} day={day} dayError={dayError} people={people} peopleError={peopleError} peopleReading={peopleReading}
  person={person} cards={cards} cardsError={cardsError} onOpenPerson={openPerson}/>;
}
