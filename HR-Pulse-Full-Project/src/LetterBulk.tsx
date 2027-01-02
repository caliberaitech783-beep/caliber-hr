import {useEffect,useRef,useState,type ReactNode} from 'react';
import {api,downloadBlob} from './api';
import {exportAllowed} from './accessRights';
import {letterEmployee} from './OfficialCorrespondence';
import {Paper} from './LetterPaper';
import {BACKDATE_DAYS,BULK_MAX,NEEDS_APPROVAL,addDays,awaiting,counted,inYear,replyDue,tally,type LetterType} from '../server/letter-rules.mjs';
import {COLUMNS,LANGUAGES,RULE,columnsOf,downloadLeftOut,downloadTemplate,readLetterFile,type Column} from './letterColumns';
import {TYPES,act,numberOf,pdfName,printLetters,siteShown,typeName,zipBlob,type Checked,type Copy,type GetForm,type Html,type Letter,type Made} from './letters';

/* Official Correspondence › Bulk letters (owner, 2 Jan 2027; docs/Official-Correspondence-Bulk-And-History-Preview.html): one letter type,
   many employees. Every letter is made and checked by the letter form itself (LetterForm.makeLetter), so its wording and its rules
   are the single letter's. This page only reads the file, fills the boxes and adds the checks over several letters. */
const SUB:Record<LetterType,string>={ABS:'Report back to duty',WRN:'Warning or final warning',SCN:'Ask for explanation',CHS:'Formal charges',ENQ:'Date, time and place',SSC:'Proposed punishment',SUS:'Drafts, to be approved',
 REV:'Back to duty',CLO:'Close the case',TER:'Drafts, to be approved',CNF:'Probation completed',EXT:'Probation extended'};
type Common={date:string;back:string;mode:string;lang:string;office:string;sign:string;desig:string;values:Record<string,string>};
type Row={id:string;values:Record<string,string>;bad:Record<string,string>;on:boolean;stop:string[];ask:string[];made:Made|null};
type Done={saved:Letter[];refused:{employeeId:string;message:string}[];batch:string;draft:boolean;html:Map<string,Html>};
const state=(r:Row)=>r.stop.length?'stop':r.ask.length?'ask':'ok';
const SHOW=[['all','In the file'],['ok','Ready'],['ask','Please check'],['stop','Cannot issue']] as const;
const WORD={ok:['Ready','ok'],ask:['Please check','amber'],stop:['Cannot issue','warn']} as const;

function Box({column,value,onChange}:{column:Column;value:string;onChange:(value:string)=>void}){
 const[text,setText]=useState(value);useEffect(()=>setText(value),[value]);
 const common={'aria-label':column.label,value:text};
 let box:ReactNode;
 if(column.kind==='list')box=<select {...common} value={value} onChange={e=>onChange(e.target.value)}><option value="">Select</option>{column.options!.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>;
 else if(column.kind==='long')box=<textarea {...common} placeholder="Start with “you…”" onChange={e=>setText(e.target.value)} onBlur={e=>e.target.value!==value&&onChange(e.target.value.trim())}/>;
 else box=<input {...common} type={column.kind} onChange={e=>setText(e.target.value)} onBlur={e=>e.target.value!==value&&onChange(e.target.value.trim())}/>;
 return <label className={column.kind==='long'?'lt-wide':''}><span>{column.label}{column.must?' *':''}</span>{box}</label>;
}

export default function LetterBulk({grant,today,form,onIssued,onPerson,onDrafts}:{grant:string;today:string;form:GetForm;onIssued:()=>void;onPerson:(id:string)=>void;onDrafts:()=>void}){
 const fresh=():Common=>({date:today,back:'',mode:'By hand',lang:'en',office:'en',sign:'',desig:'',values:{}});
 const[type,setType]=useState<LetterType|''>(''),[common,setCommon]=useState<Common>(fresh),[rows,setRows]=useState<Row[]>([]),[file,setFile]=useState(''),[checked,setChecked]=useState<Checked|null>(null);
 const[show,setShow]=useState<string>('all'),[open,setOpen]=useState(-1),[copy,setCopy]=useState<Copy>('employee'),[ids,setIds]=useState('');
 const[busy,setBusy]=useState(''),[error,setError]=useState(''),[done,setDone]=useState<Done|null>(null),[printing,setPrinting]=useState('');
 const pick=useRef<HTMLInputElement>(null),run=useRef(0),latest=useRef(common),check=useRef<HTMLDivElement>(null),side=useRef<HTMLDivElement>(null);
 const draft=!!type&&NEEDS_APPROVAL.includes(type);

 /* One letter: the boxes of the line, else what is the same for everyone. */
 async function make(list:Row[],at:number,t:LetterType,c:Common,seen:Checked):Promise<Row>{
  const row=list[at],number=numberOf(row.id),found=seen.people[number],stop:string[]=[],ask:string[]=[];
  if(!number)return {...row,stop:['Employee ID is blank or not a number'],ask,made:null,on:false};
  if(!found?.person)return {...row,stop:[found?.problem||'Not found in Employee Master'],ask,made:null,on:false};
  const p=found.person,letters=found.letters;
  if(p.left)stop.push('This employee has left');
  if(list.findIndex(x=>numberOf(x.id)===number)<at)stop.push('Same employee is twice in the file');
  const columns=columnsOf(t);
  for(const column of columns)if(row.bad[column.key]&&!row.values[column.key])stop.push(`${column.label}: “${row.bad[column.key]}” could not be read`);
  const value=(key:string)=>row.values[key]||c.values[key]||'',fields:Record<string,string|boolean>={},charge:Record<string,string>={};
  for(const {key} of columns)if(key.startsWith('charge.'))charge[key.slice(7)]=value(key);else if(value(key))fields[key]=value(key);
  const e=letterEmployee(p as never);
  const made=(await form()).makeLetter({type:t,draft:NEEDS_APPROVAL.includes(t),history:letters,taken:found.taken,charges:Object.values(charge).some(Boolean)?[charge]:[],
   fields:{employeeId:e.id,employeeName:e.name,designation:e.designation,department:e.department,location:e.location,siteName:e.siteName,dateOfJoining:e.dateOfJoining,address:e.address,mobile:e.mobile,
    salutation:p.salutation||'Mr.',letterDate:c.date,backdateReason:c.date<today?c.back:'',deliveryMode:c.mode,letterLang:c.lang,officeLang:c.office,issuerName:c.sign,issuerDesignation:c.desig,
    probationMonths:t==='CNF'||t==='EXT'?'6':'',...fields}});
  // A charge half filled on the line of a letter that takes its charges from the earlier one still has to be complete.
  stop.push(...made.errors.map(x=>x.replace(/\.$/,'')));
  if(['ENQ','SSC','REV','CLO'].includes(t)&&!made.earlier){const need={ENQ:'No charge sheet in the history',SSC:'No charge sheet in the history',REV:'No suspension order in the history',CLO:'No open notice in the history'}[t as 'ENQ'];stop.unshift(need);}
  const year=letters.filter(l=>inYear(l,today)),same=letters.filter(l=>counted(l)&&l.type===t);
  const waiting=year.find(l=>l.type===t&&awaiting(l));
  if(waiting)ask.push(`${typeName(t)} of ${waiting.date.split('-').reverse().join('-')} still has no reply`);
  if(t==='WRN'){const n=year.filter(l=>l.type==='WRN').length;if(n>=2&&value('warningLevel')==='FIRST')ask.push(`Already ${n} warnings in 12 months. Should this be a final warning?`);}
  if(t==='CHS'&&!made.earlier)ask.push('No show cause notice in the history');
  if(t==='CNF'&&year.some(l=>!['CLO','REV','CNF','EXT'].includes(l.type)))ask.push('Has disciplinary letters in 12 months');
  if(t==='EXT'&&letters.some(l=>counted(l)&&l.type==='CNF'))ask.push('Already has a confirmation letter');
  if(t==='CNF'&&same.length)ask.push('Already has a confirmation letter');
  if(same.some(l=>l.date===c.date))ask.push('This letter was already issued with this date');
  return {...row,stop:[...new Set(stop)],ask:[...new Set(ask)],made};
 }
 /* Every line again. A line that becomes ready is ticked by itself; one that needs a look waits for HR's tick. */
 async function makeAll(list:Row[],c:Common,seen:Checked,first=false){
  if(!type)return;
  const mine=++run.current,out:Row[]=[];setError('');
  try{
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
  try{const {rows:read}=await readLetterFile(chosen,type);await take(read,chosen.name);}catch(e){setError((e as Error).message);}finally{if(pick.current)pick.current.value='';}
 }
 const change=(next:Partial<Common>)=>{const c={...latest.current,...next};latest.current=c;setCommon(c);if(rows.length&&checked)void makeAll(rows,c,checked);};
 const choose=(t:LetterType)=>{run.current++;setType(t);setRows([]);setChecked(null);setOpen(-1);setBusy('');setError('');latest.current={...latest.current,values:{}};setCommon(latest.current);};
 const edit=(key:string,value:string)=>{const list=rows.map((r,i)=>i===open?{...r,values:{...r.values,[key]:value},bad:{...r.bad,[key]:''}}:r);setRows(list);if(checked)void makeAll(list,common,checked);};
 const chosen=rows.filter(r=>r.on&&!r.stop.length&&r.made),left=rows.filter(r=>!chosen.includes(r));

 async function issue(){
  setBusy(draft?'Saving the drafts…':'Issuing the letters…');setError('');
  try{
   const r=await act<{saved:Letter[];refused:{employeeId:string;message:string}[];batch:string;draft?:boolean}>(grant,{action:'bulk',file,letters:chosen.map(x=>({...x.made!.record,letterHtml:undefined}))},110000);
   if(!r.saved.length){setError(`Nothing was issued. ${r.refused.map(x=>`${x.employeeId}: ${x.message}`).join('. ')}.`);return;}
   setDone({...r,draft:!!r.draft,html:new Map(chosen.map(x=>[String(x.made!.record.ref),x.made!.record.html]))});onIssued();window.scrollTo?.(0,0);
  }catch(e){setError(`${(e as Error).message} Before pressing Issue again, look in the Letter register whether this batch was saved.`);}finally{setBusy('');}
 }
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

 const line=rows[open],lineState=line&&state(line),person=line&&checked?.people[numberOf(line.id)]?.person,visible=rows.map((r,i)=>({r,i})).filter(({r})=>show==='all'||state(r)===show),ready=rows.filter(r=>state(r)==='ok');
 return <div className="lt-bulk">
  <section className="mp-card"><h2>1. Choose the letter</h2><div className="lt-types">{TYPES.map(([t,name])=><button key={t} type="button" aria-pressed={type===t} onClick={()=>choose(t)}><b>{name}</b><small>{SUB[t]}</small></button>)}</div></section>
  {type&&<>
   <section className="mp-card"><h2>2. Details that are the same for everyone</h2>
    <div className="lt-grid">
     <label><span>Letter date</span><input type="date" aria-label="Letter date" value={common.date} min={addDays(today,-BACKDATE_DAYS)} max={today} onChange={e=>e.target.value&&change({date:e.target.value})}/></label>
     <label><span>Mode of delivery</span><select aria-label="Mode of delivery" value={common.mode} onChange={e=>change({mode:e.target.value})}>{['By hand','Registered post','Speed post'].map(x=><option key={x}>{x}</option>)}</select></label>
     <label><span>Employee copy language</span><select aria-label="Employee copy language" value={common.lang} onChange={e=>change({lang:e.target.value})}>{LANGUAGES.map(([v,x])=><option key={v} value={v}>{x}</option>)}</select></label>
     <label><span>Office copy language</span><select aria-label="Office copy language" value={common.office} onChange={e=>change({office:e.target.value})}>{LANGUAGES.slice(0,2).map(([v,x])=><option key={v} value={v}>{x}</option>)}</select></label>
     <Box column={{key:'sign',label:'Signed by (optional)',kind:'text'}} value={common.sign} onChange={sign=>change({sign})}/>
     <Box column={{key:'desig',label:'Designation of signatory',kind:'text'}} value={common.desig} onChange={desig=>change({desig})}/>
     {common.date<today&&<Box column={{key:'back',label:'Reason for backdating',kind:'text',must:true}} value={common.back} onChange={back=>change({back})}/>}</div>
    {common.lang!=='en'&&<p className="mp-note">Type what happened, places and other free text in {LANGUAGES.find(([v])=>v===common.lang)![1]}: they are printed as typed.</p>}
    <details><summary><b>Same incident or dates for everyone?</b> Fill them once here. They are used where the Excel cell is blank.</summary>
     <div className="lt-grid">{COLUMNS[type].map(c=><Box key={type+c.key} column={{...c,must:false}} value={common.values[c.key]||''} onChange={value=>change({values:{...latest.current.values,[c.key]:value}})}/>)}</div></details></section>
   <section className="mp-card"><h2>3. Add the employees</h2><div className="lt-ways">
    <div><b>Import Excel</b><p className="mp-note">The dark columns are needed. Name, designation, department, site and joining date come from Employee Master.</p>
     <div className="lt-cols"><span className="must">Employee ID</span>{columnsOf(type).map(c=><span key={c.key} className={c.must?'must':''}>{c.label}</span>)}</div>
     {RULE[type]&&<p className="lt-rule">{RULE[type]}</p>}
     <input ref={pick} type="file" hidden accept=".xlsx,.xls" aria-label="Excel of bulk letters" onChange={e=>void importFile(e.target.files?.[0])}/>
     <div className="lt-row"><button type="button" className="mp-ghost" onClick={()=>void downloadTemplate(type).catch(e=>setError((e as Error).message))}>Download blank Excel</button><button type="button" className="primary mp-add" disabled={!!busy} onClick={()=>pick.current?.click()}>Import Excel</button></div></div>
    <div><b>Or type / paste Employee IDs</b><p className="mp-note">For a letter that is the same for everyone. Up to {BULK_MAX} at a time.</p>
     <textarea aria-label="Employee IDs" placeholder="CMLL12345, CMLL12346" value={ids} onChange={e=>setIds(e.target.value)}/>
     <div className="lt-row"><button type="button" className="mp-ghost" disabled={!!busy||!ids.trim()} onClick={()=>{const list=ids.split(/[\s,;]+/).filter(x=>/\d/.test(x));
      if(list.length>BULK_MAX){setError(`${list.length} Employee IDs were typed. Check up to ${BULK_MAX} at a time.`);return;}
      if(list.length)void take(list.map(id=>({id,values:{},bad:{}})),`${list.length} typed Employee IDs`);}}>Check these IDs</button></div></div></div></section>
   {error&&<p className="error" role="alert">{error}</p>}{busy&&<p className="lt-busy" role="status">{busy}</p>}
   {!!rows.length&&<section className="mp-card" ref={check as never}><h2>4. Check, then {draft?'save the drafts':'issue'}</h2><p className="mp-note">{file}. Nothing is {draft?'saved':'issued'} until you press the button below.</p>
    <div className="lt-tiles">{SHOW.map(([k,label])=><button key={k} type="button" aria-pressed={show===k} onClick={()=>setShow(k)}><b>{k==='all'?rows.length:rows.filter(r=>state(r)===k).length}</b>{label}</button>)}</div>
    <div className="lt-two"><div className="table-scroll" role="region" aria-label="Employees of the file" tabIndex={0}><table className="mp-table" data-smart-print="print" data-smart-print-list="letter-bulk-check"><thead><tr>
      <th><input type="checkbox" aria-label="Tick every ready line" checked={!!ready.length&&ready.every(r=>r.on)} onChange={e=>setRows(rows.map(r=>state(r)==='ok'?{...r,on:e.target.checked}:r))}/></th><th>Employee</th><th>Earlier letters, 12 months</th><th>Result</th><th>Actions</th></tr></thead>
     <tbody>{visible.map(({r,i})=>{const found=checked?.people[numberOf(r.id)],p=found?.person,year=(found?.letters||[]).filter(l=>inYear(l,today)),s=state(r);return <tr key={i} className={i===open?'lt-sel':''}>
      <td><input type="checkbox" aria-label={`Issue to ${p?.name||r.id||'this line'}`} disabled={s==='stop'} checked={r.on&&s!=='stop'} onChange={e=>setRows(rows.map((x,n)=>n===i?{...x,on:e.target.checked}:x))}/></td>
      <td className="mp-who"><strong>{p?.name||'—'}</strong><span>{p?`${p.employeeId} · ${p.designation} · ${siteShown(p.site)}`:`ID in the file: ${r.id||'blank'}`}</span></td>
      <td>{year.length?<><button type="button" className="lt-link" onClick={()=>onPerson(p!.employeeId)}><b>{year.length}</b></button><div className="mp-dim">{Object.entries(tally(year)).map(([t,n])=>`${n} × ${typeName(t)}`).join(', ')}</div></>:'None'}</td>
      <td><span className={`mp-chip ${WORD[s][1]}`}>{WORD[s][0]}</span>{[...r.stop,...r.ask].map(x=><div key={x} className="mp-dim">{x}</div>)}</td>
      <td><button type="button" className="mp-ghost mp-small" aria-label={`View / edit ${p?.name||r.id}`} onClick={()=>{setOpen(i);setTimeout(()=>side.current?.scrollIntoView?.({block:'nearest'}));}}>View / edit</button></td></tr>;})}{!visible.length&&<tr><td colSpan={5} className="mp-empty">No line here.</td></tr>}</tbody></table></div>
     <div className="lt-side" ref={side}>{line?<><div className="lt-row"><b>{person?.name||line.id||'This line'}</b><span className="mp-grow"/>{(['employee','office'] as Copy[]).map(c=><button key={c} type="button" className={copy===c?'primary mp-add':'mp-ghost'} aria-pressed={copy===c} onClick={()=>setCopy(c)}>{c==='employee'?'Employee copy':'Office copy'}</button>)}</div>
      {person&&<details key={open} open={lineState==='stop'||undefined}><summary><b>Change this employee’s details</b></summary><div className="lt-grid lt-grid2">{columnsOf(type).map(c=><Box key={open+c.key} column={c} value={line.values[c.key]||''} onChange={value=>edit(c.key,value)}/>)}</div></details>}
      {line.made?.earlier&&<p className="mp-note">Based on {typeName(line.made.earlier.type)} {line.made.earlier.ref}</p>}
      {line.made?<Paper form={form} letter={line.made.record} copy={copy} title={`Letter to ${person?.name}`}/>:<p className="mp-note">No letter: {line.stop[0]||'not made yet'}.</p>}</>:<p className="mp-note">Press View / edit on a line to read its letter.</p>}</div></div>
    <div className="lt-row"><button type="button" className="primary mp-add" disabled={!!busy||!chosen.length} onClick={()=>void issue()}>{draft?'Save':'Issue'} {chosen.length} {draft?'draft':'letter'}{chosen.length===1?'':'s'}</button>
     <span className="mp-note">Lines not ticked and “Cannot issue” lines are left out.</span>
     {!!left.length&&<button type="button" className="mp-ghost" onClick={()=>void downloadLeftOut(type,left.map(r=>({id:r.id,values:r.values,reason:[...r.stop,...r.ask].join('. ')||'Not ticked'}))).catch(e=>setError((e as Error).message))}>Download the {left.length} left-out line{left.length===1?'':'s'}</button>}</div>
   </section>}
  </>}
 </div>;
}
