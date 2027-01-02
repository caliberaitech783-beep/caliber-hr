import {useEffect,useRef,useState,type ReactNode} from 'react';
import {api,downloadBlob} from './api';
import {exportAllowed} from './accessRights';
import {letterEmployee} from './OfficialCorrespondence';
import {Paper} from './LetterPaper';
import {BACKDATE_DAYS,BULK_MAX,NEEDS_APPROVAL,addDays,awaiting,counted,inYear,replyDue,tally,type LetterType} from '../server/letter-rules.mjs';
import {ADD_CHARGE,CHARGES,CHARGES_MAX,LANGUAGES,RULE,SECTIONS,boxesOf,chargesIn,columnsOf,downloadTemplate,readLetterFile,shownValue,type Column} from './letterColumns';
import {readPicture,withoutPictures} from './letterPictures';
import {samePerson} from '../server/employee-number.mjs';
import {TYPES,act,numberOf,pdfName,printLetters,siteShown,typeName,zipBlob,type Checked,type Copy,type GetForm,type Html,type Letter,type Made} from './letters';

/* Official Correspondence › Bulk letters (owner, 2 Jan 2027; docs/Official-Correspondence-Bulk-And-History-Preview.html): one letter type,
   many employees. Every letter is made and checked by the letter form itself (LetterForm.makeLetter), so its wording and its rules
   are the single letter's. This page only reads the file, fills the boxes and adds the checks over several letters.
   Since 2 Jan 2027 (docs/Bulk-Letters-All-Columns-Preview.html) the Excel has a column for every box of the single form: a filled cell wins,
   then step 2 of the page, then Employee Master or the form's own start. */
const SUB:Record<LetterType,string>={ABS:'Report back to duty',WRN:'Warning or final warning',SCN:'Ask for explanation',CHS:'Formal charges',ENQ:'Date, time and place',SSC:'Proposed punishment',SUS:'Drafts, to be approved',
 REV:'Back to duty',CLO:'Close the case',TER:'Drafts, to be approved',CNF:'Probation completed',EXT:'Probation extended'};
type Common={values:Record<string,string>;signature:string;seal:string};
type Signer={name:string;designation:string};
type Row={id:string;values:Record<string,string>;bad:Record<string,string>;charges?:number;on:boolean;stop:string[];ask:string[];made:Made|null};
type Done={saved:Letter[];refused:{employeeId:string;message:string}[];batch:string;draft:boolean;html:Map<string,Html>};
const state=(r:Row)=>r.stop.length?'stop':r.ask.length?'ask':'ok';
const SHOW=[['all','In the file'],['ok','Ready'],['ask','Please check'],['stop','Cannot issue']] as const;
const WORD={ok:['Ready','ok'],ask:['Please check','amber'],stop:['Cannot issue','warn']} as const;

/** What step 2 shows by itself; the other boxes that can be the same for everyone are folded under it. */
const TOP=['letterDate','deliveryMode','letterLang','officeLang','issuerId','issuerName','issuerDesignation','backdateReason'];
/** Boxes that belong to one employee, so step 2 does not offer them. */
const ONE=(c:Column)=>c.section==='emp'||c.key==='refNo';
const dmy=(day:string)=>day.split('-').reverse().join('-');

function Box({column,value,used='',onChange}:{column:Column;value:string;used?:string;onChange:(value:string)=>void}){
 const[text,setText]=useState(value);useEffect(()=>setText(value),[value]);
 const common={'aria-label':column.label,value:text},blank=(used||column.hint||'').replace(', as in the single form','');
 let box:ReactNode;
 if(column.kind==='list')box=<select {...common} value={value} onChange={e=>onChange(e.target.value)}><option value="">{blank||'Select'}</option>{column.options!.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>;
 else if(column.kind==='long')box=<textarea {...common} placeholder={blank} onChange={e=>setText(e.target.value)} onBlur={e=>e.target.value!==value&&onChange(e.target.value.trim())}/>;
 else box=<input {...common} type={column.kind} min={column.kind==='number'?0:undefined} placeholder={blank} title={blank} onChange={e=>setText(e.target.value)} onBlur={e=>e.target.value!==value&&onChange(e.target.value.trim())}/>;
 return <label className={column.kind==='long'?'lt-wide':''}><span>{column.label}{column.must?' *':''}</span>{box}{blank&&(column.kind==='date'||column.kind==='time')&&!value&&<small className="mp-dim">{blank}</small>}</label>;
}
/** Boxes under the section names of the Excel, each folded with how many are filled. */
function Boxes({columns,values,used,open=[],onChange}:{columns:Column[];values:Record<string,string>;used?:(c:Column)=>string;open?:string[];onChange:(key:string,value:string)=>void}){
 return <>{SECTIONS.map(([section,name])=>{const list=columns.filter(c=>c.section===section),filled=list.filter(c=>values[c.key]).length;
  return list.length?<details key={section} className="lt-sec" open={open.includes(section)||undefined}><summary><b>{name}</b> <small>{filled?`${filled} of ${list.length} filled`:`${list.length} boxes`}</small></summary>
   <div className="lt-grid lt-grid2">{list.map(c=><Box key={c.key} column={c} value={values[c.key]||''} used={used?.(c)} onChange={value=>onChange(c.key,value)}/>)}</div></details>:null;})}</>;
}

export default function LetterBulk({grant,today,form,onIssued,onPerson,onDrafts}:{grant:string;today:string;form:GetForm;onIssued:()=>void;onPerson:(id:string)=>void;onDrafts:()=>void}){
 const fresh=():Common=>({values:{letterDate:today,deliveryMode:'By hand',letterLang:'en',officeLang:'en'},signature:'',seal:''});
 const[type,setType]=useState<LetterType|''>(''),[common,setCommon]=useState<Common>(fresh),[rows,setRows]=useState<Row[]>([]),[file,setFile]=useState(''),[checked,setChecked]=useState<Checked|null>(null);
 const[show,setShow]=useState<string>('all'),[open,setOpen]=useState(-1),[copy,setCopy]=useState<Copy>('employee'),[ids,setIds]=useState('');
 const[busy,setBusy]=useState(''),[error,setError]=useState(''),[done,setDone]=useState<Done|null>(null),[printing,setPrinting]=useState(''),[unread,setUnread]=useState<string[]>([]);
 const pick=useRef<HTMLInputElement>(null),run=useRef(0),latest=useRef(common),check=useRef<HTMLDivElement>(null),signers=useRef(new Map<string,Signer|null>()),opened=useRef<{at:number;of:unknown;stop:boolean}>({at:-1,of:null,stop:false}),side=useRef<HTMLDivElement>(null);
 const draft=!!type&&NEEDS_APPROVAL.includes(type);

 /* One letter: the boxes of the line, else what is the same for everyone. */
 async function make(list:Row[],at:number,t:LetterType,c:Common,seen:Checked):Promise<Row>{
  const row=list[at],number=numberOf(row.id),found=seen.people[number],stop:string[]=[],ask:string[]=[];
  if(!number)return {...row,stop:['Employee ID is blank or not a number'],ask,made:null,on:false};
  if(!found?.person)return {...row,stop:[found?.problem||'Not found in Employee Master'],ask,made:null,on:false};
  const p=found.person,letters=found.letters;
  if(p.left)stop.push('This employee has left');
  if(list.findIndex(x=>numberOf(x.id)===number)<at)stop.push('Same employee is twice in the file');
  for(const column of columnsOf(t,CHARGES_MAX))if(row.bad[column.key]&&!row.values[column.key])stop.push(`${column.label}: “${row.bad[column.key]}” could not be read`);
  const own=row.values,e=letterEmployee(p as never),typed=own.employeeName||'';
  if(typed&&!samePerson(typed,e.name)){if(/[a-z]/i.test(typed))stop.push(`The name in the file is “${typed}”, in Employee Master “${e.name}”`);else ask.push(`Employee Master has the name “${e.name}”. Check it is the same person`);}
  // Who signs or approves: the line's own person, else the one of step 2. An ID brings the name and designation of Employee Master.
  const people:Record<string,string>={},by=(who:'issuer'|'approver',label:string)=>{
   const mine=!!(own[who+'Id']||own[who+'Name']),from=mine?own:{...c.values,...(own[who+'Designation']?{[who+'Designation']:own[who+'Designation']}:{})},id=from[who+'Id']||'',master=id?signers.current.get(numberOf(id)):null;
   if(id&&!master&&!from[who+'Name'])stop.push(`${label} ${id} was not found in Employee Master. Type the name`);
   people[who+'Id']=id;people[who+'Name']=from[who+'Name']||master?.name||'';people[who+'Designation']=from[who+'Designation']||master?.designation||'';
   return people[who+'Name'];
  };
  const signedBy=by('issuer','Signed by emp. ID'),usual=c.values.issuerName||signers.current.get(numberOf(c.values.issuerId||''))?.name||'';
  if(NEEDS_APPROVAL.includes(t))by('approver','Approver emp. ID');
  const single=new Set(columnsOf(t).filter(ONE).map(x=>x.key)),value=(key:string)=>key in people?people[key]:own[key]||(single.has(key)?'':c.values[key])||(key==='addSeal:on'&&c.seal?'yes':'');
  const {fields,charges}=boxesOf(t,value),date=value('letterDate');
  if(own.refNo&&list.findIndex(x=>(x.values.refNo||'').toUpperCase()===own.refNo.toUpperCase())<at)stop.push(`Ref. no. ${own.refNo} is twice in the file`);
  if(own.refNo&&found.taken.includes(own.refNo))stop.push(`Ref. no. ${own.refNo} is already used`);
  if(fields['addSeal:on']===true&&!c.seal)ask.push('The seal picture is not uploaded in step 2, so no seal is printed');
  const made=(await form()).makeLetter({type:t,draft:NEEDS_APPROVAL.includes(t),history:letters,taken:found.taken,charges,
   fields:{employeeId:e.id,employeeName:e.name,designation:e.designation,department:e.department,location:e.location,siteName:e.siteName,dateOfJoining:e.dateOfJoining,address:e.address,mobile:e.mobile,email:/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e.email)?e.email:'',
    salutation:p.salutation||'Mr.',probationMonths:t==='CNF'||t==='EXT'?'6':'',
    // The uploaded signature is the one of step 2's signatory: another person's letter is left for a hand signature.
    signatureImg:signedBy.toLowerCase()===usual.toLowerCase()?c.signature:'',sealImg:c.seal,...fields,backdateReason:date<today?value('backdateReason'):''}});
  // A charge half filled on the line of a letter that takes its charges from the earlier one still has to be complete.
  stop.push(...made.errors.map(x=>x.replace(/\.$/,'')));
  if(['ENQ','SSC','REV','CLO'].includes(t)&&!made.earlier&&!made.unknownRef){const need={ENQ:'No charge sheet in the history',SSC:'No charge sheet in the history',REV:'No suspension order in the history',CLO:'No open notice in the history'}[t as 'ENQ'];stop.unshift(need);}
  if(made.unknownRef)ask.push(`Earlier letter ${made.unknownRef} is not in this employee’s history`);
  const year=letters.filter(l=>inYear(l,today)),same=letters.filter(l=>counted(l)&&l.type===t);
  const waiting=year.find(l=>l.type===t&&awaiting(l));
  if(waiting)ask.push(`${typeName(t)} of ${waiting.date.split('-').reverse().join('-')} still has no reply`);
  if(t==='WRN'){const n=year.filter(l=>l.type==='WRN').length;if(n>=2&&value('warningLevel')==='FIRST')ask.push(`Already ${n} warnings in 12 months. Should this be a final warning?`);}
  if(t==='CHS'&&!made.earlier&&!made.unknownRef)ask.push('No show cause notice in the history');
  if(t==='CNF'&&year.some(l=>!['CLO','REV','CNF','EXT'].includes(l.type)))ask.push('Has disciplinary letters in 12 months');
  if(t==='EXT'&&letters.some(l=>counted(l)&&l.type==='CNF'))ask.push('Already has a confirmation letter');
  if(t==='CNF'&&same.length)ask.push('Already has a confirmation letter');
  if(same.some(l=>l.date===date))ask.push('This letter was already issued with this date');
  return {...row,stop:[...new Set(stop)],ask:[...new Set(ask)],made};
 }
 /* The people who sign or approve, by the IDs typed for them: each is read once. */
 async function readSigners(list:Row[],c:Common){
  const ids=[...new Set([c.values,...list.map(r=>r.values)].flatMap(v=>[v.issuerId,v.approverId]).map(id=>numberOf(id||'')).filter(Boolean))].filter(n=>!signers.current.has(n));
  for(let i=0;i<ids.length;i+=BULK_MAX){
   const read=await api<Checked>(grant,'hr-letters/check','POST',{ids:ids.slice(i,i+BULK_MAX)},60000);
   for(const n of ids.slice(i,i+BULK_MAX)){const p=read.people[n]?.person;signers.current.set(n,p?{name:p.name,designation:p.designation}:null);}
  }
 }
 /* Every line again. A line that becomes ready is ticked by itself; one that needs a look waits for HR's tick. */
 async function makeAll(list:Row[],c:Common,seen:Checked,first=false){
  if(!type)return;
  const mine=++run.current,out:Row[]=[];setError('');
  try{
   await readSigners(list,c);if(mine!==run.current)return;
   for(let i=0;i<list.length;i++){
    if(i%10===0){setBusy(`Making the letters: ${i} of ${list.length}`);await new Promise(next=>setTimeout(next));if(mine!==run.current)return;}
    const was=state(list[i]),now=await make(list,i,type,c,seen),is=state(now);
    out.push({...now,on:is==='stop'?false:is==='ok'&&(first||was==='stop')?true:first?false:list[i].on});
   }
   if(mine!==run.current)return;
   setRows(out);setOpen(current=>first||current<0?Math.max(0,out.findIndex(r=>r.on)):current);
  }catch(e){if(mine===run.current)setError((e as Error).message);}finally{if(mine===run.current)setBusy('');}
 }
 async function take(list:{id:string;values:Record<string,string>;bad:Record<string,string>}[],name:string){
  setError('');setBusy('Reading the employees…');
  try{
   const wanted=list.map(r=>r.id).filter(id=>numberOf(id));
   const seen=wanted.length?await api<Checked>(grant,'hr-letters/check','POST',{ids:wanted},60000):{today,people:{}};
   const next=list.map(r=>({...r,on:false,stop:['Not checked yet'],ask:[],made:null}));
   setChecked(seen);setFile(name);setShow('all');setOpen(-1);setRows(next);await makeAll(next,latest.current,seen,true);
   check.current?.scrollIntoView?.({block:'start'});
  }catch(e){setError((e as Error).message);setBusy('');}
 }
 async function importFile(chosen:File|undefined){
  if(!chosen||!type)return;setError('');
  try{const {rows:read,unread:left}=await readLetterFile(chosen,type);setUnread(left);await take(read,chosen.name);}catch(e){setError((e as Error).message);}finally{if(pick.current)pick.current.value='';}
 }
 /* The Excel with these employees already in it, as Employee Master holds them: HR fills only the rest. */
 async function withEmployees(list:string[]){
  if(!type)return;setError('');setBusy('Reading the employees…');
  try{
   const seen=await api<Checked>(grant,'hr-letters/check','POST',{ids:list},60000),lost:string[]=[];
   const lines=[...new Map(list.map(id=>[numberOf(id),id])).entries()].flatMap(([n,id])=>{const p=seen.people[n]?.person;if(!p||p.left){lost.push(`${id} (${p?'has left':seen.people[n]?.problem||'not found'})`);return [];}
    const e=letterEmployee(p as never);return [{id:e.id,values:{salutation:p.salutation||'Mr.',employeeName:e.name,designation:e.designation,department:e.department,location:e.location,siteName:e.siteName,dateOfJoining:e.dateOfJoining,email:e.email,mobile:e.mobile,address:e.address}}];});
   if(!lines.length)throw new Error(`No employee to put in the Excel: ${lost.join(', ')}.`);
   await downloadTemplate(type,lines);if(lost.length)setError(`Left out of the Excel: ${lost.join(', ')}.`);
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 const change=(next:Partial<Common>)=>{const c={...latest.current,...next};latest.current=c;setCommon(c);if(rows.length&&checked)void makeAll(rows,c,checked);};
 const set=(key:string,value:string)=>change({values:{...latest.current.values,[key]:value}});
 const picture=async(key:'signature'|'seal',file:File|undefined)=>{if(!file)return;setError('');try{change({[key]:await readPicture(file)});}catch(e){setError((e as Error).message);}};
 const choose=(t:LetterType)=>{run.current++;setType(t);setRows([]);setChecked(null);setOpen(-1);setBusy('');setError('');setUnread([]);latest.current={...latest.current,values:Object.fromEntries(Object.entries(latest.current.values).filter(([k])=>TOP.includes(k)))};setCommon(latest.current);};
 const edit=(key:string,value:string)=>{const list=rows.map((r,i)=>i===open?{...r,values:{...r.values,[key]:value},bad:{...r.bad,[key]:''}}:r);setRows(list);if(checked)void makeAll(list,latest.current,checked);};
 const typedIds=()=>{const list=ids.split(/[\s,;]+/).filter(x=>/\d/.test(x));if(list.length>BULK_MAX){setError(`${list.length} Employee IDs were typed. Take up to ${BULK_MAX} at a time.`);return [];}return list;};
 const chosen=rows.filter(r=>r.on&&!r.stop.length&&r.made),left=rows.filter(r=>!chosen.includes(r));

 async function issue(){
  setBusy(draft?'Saving the drafts…':'Issuing the letters…');setError('');
  try{
   const r=await act<{saved:Letter[];refused:{employeeId:string;message:string}[];batch:string;draft?:boolean}>(grant,{action:'bulk',file,pictures:{signature:common.signature,seal:common.seal},letters:chosen.map(x=>withoutPictures(x.made!.record,common))},110000);
   if(!r.saved.length){setError(`Nothing was issued. ${r.refused.map(x=>`${x.employeeId}: ${x.message}`).join('. ')}.`);return;}
   setDone({...r,draft:!!r.draft,html:new Map(chosen.map(x=>[String(x.made!.record.ref),asked(x.made!)]))});onIssued();window.scrollTo?.(0,0);
  }catch(e){setError(`${(e as Error).message} Before pressing Issue again, look in the Letter register whether this batch was saved.`);}finally{setBusy('');}
 }
 // A copy the line says not to print is kept in HR Pulse, and left out of the printing
 const asked=(m:Made):Html=>{const d=(m.record.details||{}) as Record<string,unknown>;return {employee:d['copyEmployee:on']===false?'':m.record.html.employee,office:d['copyOffice:on']===false?'':m.record.html.office};};
 const printable=()=>done!.saved.map(l=>({...l,html:done!.html.get(l.ref)!})).filter(l=>l.html);
 async function pdfs(zip:boolean){
  const list=printable(),files:{name:string;blob:Blob}[]=[];setError('');
  try{
   setPrinting(`0 of ${list.length}`);
   await (await form()).lettersPdf(list,['employee','office'],(blob,letter,i)=>{files.push({name:pdfName(letter),blob});setPrinting(`${i+1} of ${list.length}`);});
   if(zip)downloadBlob(`${done!.batch.replace(/\//g,'-')}.zip`,await zipBlob(files));
  }catch{setError('The PDF tool could not be loaded. Use Print all and choose “Save as PDF”.');}finally{setPrinting('');}
 }

 if(done)return <section className="mp-card lt-bulk"><h2>{done.draft?`${done.saved.length} draft${done.saved.length===1?'':'s'} prepared`:`${done.saved.length} letter${done.saved.length===1?'':'s'} issued`}</h2>
  <p className="lt-ok" role="status">{typeName(type)}, batch {done.batch}. {done.draft?'Nothing is issued yet: open each draft from the Letter register, fill in the approval and press Issue letter.':'They are now in each employee’s history.'}</p>
  {error&&<p className="error" role="alert">{error}</p>}
  {!!done.refused.length&&<p className="error" role="alert">Left out while saving: {done.refused.map(r=>`${r.employeeId}: ${r.message}`).join('. ')}.</p>}
  <div className="lt-row">{done.draft?<button type="button" className="primary mp-add" onClick={onDrafts}>Open the drafts</button>:exportAllowed()&&<>
    <button type="button" className="primary mp-add" onClick={()=>void form().then(f=>printLetters(f.lettersDocument(printable(),['employee','office'],done.batch.replace(/\//g,'-'))))}>Print all (employee and office copies)</button>
    <button type="button" className="mp-ghost" disabled={!!printing} onClick={()=>void pdfs(true)}>{printing?`Preparing ${printing}`:'Download PDFs in a ZIP'}</button></>}
   <button type="button" className="mp-ghost" onClick={()=>{setDone(null);setType('');setRows([]);setChecked(null);latest.current=fresh();setCommon(latest.current);setIds('');}}>Make another batch</button></div>
  {!done.draft&&<p className="mp-note">For one PDF of all the letters, press Print all and choose “Save as PDF”.</p>}
  <div className="table-scroll" role="region" aria-label={`Letters of batch ${done.batch}`} tabIndex={0}><table className="mp-table" data-smart-print-list="letter-batch"><thead><tr><th>Ref. no.</th><th>Employee ID</th><th>Employee</th><th>Site</th><th>Reply due</th></tr></thead>
   <tbody>{done.saved.map(l=><tr key={l.id}><td>{l.ref||'Draft'}</td><td><button type="button" className="lt-link" onClick={()=>onPerson(l.employeeId)}>{l.employeeId}</button></td><td>{l.employeeName}</td><td>{siteShown(l.site)}</td><td>{replyDue(l).split('-').reverse().join('-')||'Not needed'}</td></tr>)}</tbody></table></div>
 </section>;

 const columns=type?columnsOf(type):[],lineCharges=Math.max(CHARGES,rows[open]?.charges||0,chargesIn(rows[open]?.values||{})),lineColumns=type?columnsOf(type,lineCharges):[];
 const line=rows[open],lineState=line&&state(line),person=line&&checked?.people[numberOf(line.id)]?.person,visible=rows.map((r,i)=>({r,i})).filter(({r})=>show==='all'||state(r)===show),ready=rows.filter(r=>state(r)==='ok');
 // The boxes stay open while HR completes a line that could not be issued, also once it is ready
 if(opened.current.at!==open||opened.current.of!==checked||(line&&line.stop[0]==='Not checked yet'))opened.current={at:open,of:line?.stop[0]==='Not checked yet'?null:checked,stop:lineState==='stop'};
 const unfold=opened.current.stop;
 // What a blank box of the line takes
 const used=(c:Column)=>{const v=ONE(c)?'':common.values[c.key]||'';return v?`Blank = ${c.kind==='date'?dmy(v):shownValue(c,v)}`:'';};
 return <div className="lt-bulk">
  <section className="mp-card"><h2>1. Choose the letter</h2><div className="lt-types">{TYPES.map(([t,name])=><button key={t} type="button" aria-pressed={type===t} onClick={()=>choose(t)}><b>{name}</b><small>{SUB[t]}</small></button>)}</div></section>
  {type&&<>
   <section className="mp-card"><h2>2. Details that are the same for everyone</h2>
    <div className="lt-grid">
     <label><span>Letter date</span><input type="date" aria-label="Letter date" value={common.values.letterDate} min={addDays(today,-BACKDATE_DAYS)} max={today} onChange={e=>e.target.value&&set('letterDate',e.target.value)}/></label>
     {TOP.slice(1).filter(k=>k!=='backdateReason'||common.values.letterDate<today).map(k=>{const c=columns.find(x=>x.key===k)!,always=c.kind==='list';
      return always?<label key={k}><span>{c.label}</span><select aria-label={c.label} value={common.values[k]} onChange={e=>set(k,e.target.value)}>{c.options!.map(([v,x])=><option key={v} value={v}>{x}</option>)}</select></label>
       :<Box key={k} column={{...c,must:k==='backdateReason',hint:k.startsWith('issuer')?(k==='issuerId'?'Fills the name and designation':'Optional'):''}} value={common.values[k]||''} onChange={v=>set(k,v)}/>;})}
     {(['signature','seal'] as const).map(k=><label key={k}><span>{k==='seal'?'Company seal picture':'Signature picture'}</span>{common[k]?<span className="lt-pic"><img src={common[k]} alt={k==='seal'?'Company seal':'Signature'}/><button type="button" className="mp-ghost mp-small" onClick={()=>change({[k]:''})}>Remove</button></span>
       :<input type="file" accept="image/png,image/jpeg" aria-label={k==='seal'?'Company seal picture':'Signature picture'} onChange={e=>{void picture(k,e.target.files?.[0]);e.target.value='';}}/>}</label>)}</div>
    <p className="mp-note">A filled Excel cell wins over these. The signature is printed only on letters signed by the person named here; the seal on every letter whose “Print the company seal” is not No.</p>
    {common.values.letterLang!=='en'&&<p className="mp-note">Type what happened, places and other free text in {LANGUAGES.find(([v])=>v===common.values.letterLang)![1]}: they are printed as typed.</p>}
    {common.values.deliveryMode==='Email'&&<p className="mp-note">The letters say “by email”. They are not e-mailed from here: send each one from the single form or your own email.</p>}
    <details><summary><b>Same incident or dates for everyone?</b> Fill them once here. They are used where the Excel cell is blank.</summary>
     <Boxes key={type} columns={columns.filter(c=>!ONE(c)&&!TOP.includes(c.key)).map(c=>({...c,must:false}))} values={common.values} open={['let','charge']} onChange={set}/></details></section>
   <section className="mp-card"><h2>3. Add the employees</h2><div className="lt-ways">
    <div><b>Import Excel</b><p className="mp-note">The Excel has every box of the single form, {columns.length+1} columns. Fill the dark ones ({columns.filter(c=>c.must).length+1}); leave any other blank and its own line says what is used.</p>
     {SECTIONS.map(([section,name])=>{const list=[...(section==='emp'?[{key:'id',label:'Employee ID',must:true}]:[]),...columns.filter(c=>c.section===section)];
      return list.length?<details key={section} className="lt-sec"><summary><b>{name}</b> <small>{list.length} column{list.length===1?'':'s'}{list.some(c=>c.must)?`, needed: ${list.filter(c=>c.must).map(c=>c.label).join(', ')}`:''}</small></summary><div className="lt-cols">{list.map(c=><span key={c.key} className={c.must?'must':''}>{c.label}</span>)}</div></details>:null;})}
     {RULE[type]&&<p className="lt-rule">{RULE[type]}</p>}
     <input ref={pick} type="file" hidden accept=".xlsx,.xls" aria-label="Excel of bulk letters" onChange={e=>void importFile(e.target.files?.[0])}/>
     <div className="lt-row"><button type="button" className="mp-ghost" onClick={()=>void downloadTemplate(type).catch(e=>setError((e as Error).message))}>Download blank Excel</button><button type="button" className="primary mp-add" disabled={!!busy} onClick={()=>pick.current?.click()}>Import Excel</button></div></div>
    <div><b>Or type / paste Employee IDs</b><p className="mp-note">Get the Excel with these employees’ details already in it, or make a letter that is the same for everyone. Up to {BULK_MAX} at a time.</p>
     <textarea aria-label="Employee IDs" placeholder="CMLL12345, CMLL12346" value={ids} onChange={e=>setIds(e.target.value)}/>
     <div className="lt-row"><button type="button" className="mp-ghost" disabled={!!busy||!ids.trim()} onClick={()=>{const list=typedIds();if(list.length)void withEmployees(list);}}>Download Excel with these employees</button>
      <button type="button" className="mp-ghost" disabled={!!busy||!ids.trim()} onClick={()=>{const list=typedIds();setUnread([]);if(list.length)void take(list.map(id=>({id,values:{},bad:{}})),`${list.length} typed Employee IDs`);}}>Check these IDs</button></div></div></div></section>
   {error&&<p className="error" role="alert">{error}</p>}{busy&&<p className="lt-busy" role="status">{busy}</p>}
   {!!rows.length&&<section className="mp-card" ref={check as never}><h2>4. Check, then {draft?'save the drafts':'issue'}</h2><p className="mp-note">{file}. Nothing is {draft?'saved':'issued'} until you press the button below.</p>{!!unread.length&&<p className="lt-busy" role="status">Not read, no such column in this letter: {unread.join(', ')}.</p>}
    <div className="lt-tiles">{SHOW.map(([k,label])=><button key={k} type="button" aria-pressed={show===k} onClick={()=>setShow(k)}><b>{k==='all'?rows.length:rows.filter(r=>state(r)===k).length}</b>{label}</button>)}</div>
    <div className="lt-two">{/* A box of its own: Smart Print puts its toolbar beside the table, and would take a column of the grid. */}<div className="lt-list"><div className="table-scroll" role="region" aria-label="Employees of the file" tabIndex={0}><table className="mp-table" data-smart-print="print" data-smart-print-list="letter-bulk-check"><thead><tr>
      <th><input type="checkbox" aria-label="Tick every ready line" checked={!!ready.length&&ready.every(r=>r.on)} onChange={e=>setRows(rows.map(r=>state(r)==='ok'?{...r,on:e.target.checked}:r))}/></th><th>Employee</th><th>Earlier letters, 12 months</th><th>Result</th><th>Actions</th></tr></thead>
     <tbody>{visible.map(({r,i})=>{const found=checked?.people[numberOf(r.id)],p=found?.person,year=(found?.letters||[]).filter(l=>inYear(l,today)),s=state(r);return <tr key={i} className={i===open?'lt-sel':''}>
      <td><input type="checkbox" aria-label={`Issue to ${p?.name||r.id||'this line'}`} disabled={s==='stop'} checked={r.on&&s!=='stop'} onChange={e=>setRows(rows.map((x,n)=>n===i?{...x,on:e.target.checked}:x))}/></td>
      <td className="mp-who"><strong>{p?.name||'—'}</strong><span>{p?`${p.employeeId} · ${p.designation} · ${siteShown(p.site)}`:`ID in the file: ${r.id||'blank'}`}</span></td>
      <td>{year.length?<><button type="button" className="lt-link" onClick={()=>onPerson(p!.employeeId)}><b>{year.length}</b></button><div className="mp-dim">{Object.entries(tally(year)).map(([t,n])=>`${n} × ${typeName(t)}`).join(', ')}</div></>:'None'}</td>
      <td><span className={`mp-chip ${WORD[s][1]}`}>{WORD[s][0]}</span>{[...r.stop,...r.ask].map(x=><div key={x} className="mp-dim">{x}</div>)}</td>
      <td><button type="button" className="mp-ghost mp-small" aria-label={`View / edit ${p?.name||r.id}`} onClick={()=>{setOpen(i);setTimeout(()=>side.current?.scrollIntoView?.({block:'nearest'}));}}>View / edit</button></td></tr>;})}{!visible.length&&<tr><td colSpan={5} className="mp-empty">No line here.</td></tr>}</tbody></table></div></div>
     <div className="lt-side" ref={side}>{line?<><div className="lt-row"><b>{person?.name||line.id||'This line'}</b><span className="mp-grow"/>{(['employee','office'] as Copy[]).map(c=><button key={c} type="button" className={copy===c?'primary mp-add':'mp-ghost'} aria-pressed={copy===c} onClick={()=>setCopy(c)}>{c==='employee'?'Employee copy':'Office copy'}</button>)}</div>
      {person&&<details key={open} className="lt-change" open={unfold||undefined}><summary><b>Change this employee’s details</b></summary>
       <Boxes key={open} columns={lineColumns} values={line.values} used={used} open={unfold?['let','charge']:[]} onChange={edit}/>
       {ADD_CHARGE.includes(type)&&lineCharges<CHARGES_MAX&&<button type="button" className="mp-ghost mp-small" onClick={()=>setRows(rows.map((r,i)=>i===open?{...r,charges:lineCharges+1}:r))}>Add charge {lineCharges+1}</button>}</details>}
      {line.made?.earlier&&<p className="mp-note">Based on {typeName(line.made.earlier.type)} {line.made.earlier.ref}</p>}
      {line.made?<Paper form={form} letter={line.made.record} copy={copy} title={`Letter to ${person?.name}`}/>:<p className="mp-note">No letter: {line.stop[0]||'not made yet'}.</p>}</>:<p className="mp-note">Press View / edit on a line to read its letter.</p>}</div></div>
    <div className="lt-row"><button type="button" className="primary mp-add" disabled={!!busy||!chosen.length} onClick={()=>void issue()}>{draft?'Save':'Issue'} {chosen.length} {draft?'draft':'letter'}{chosen.length===1?'':'s'}</button>
     <span className="mp-note">Lines not ticked and “Cannot issue” lines are left out.</span>
     {!!left.length&&<button type="button" className="mp-ghost" onClick={()=>void downloadTemplate(type,left.map(r=>({id:r.id,values:{...r.values,...Object.fromEntries(Object.entries(r.bad).filter(([,v])=>v))},reason:[...r.stop,...r.ask].join('. ')||'Not ticked'})),'left-out').catch(e=>setError((e as Error).message))}>Download the {left.length} left-out line{left.length===1?'':'s'}</button>}</div>
   </section>}
  </>}
 </div>;
}
