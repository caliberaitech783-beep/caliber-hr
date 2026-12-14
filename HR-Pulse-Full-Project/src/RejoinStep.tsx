import {useEffect,useRef,useState,type RefObject} from 'react';
import {api,type RecordRow} from './api';

/* Owner, 12 Dec 2026: rejoining is filled step by step like a new joining. This is its one extra step: the previous
   service. Values are read from the form's inputs, as the joining form keeps drafts that way. */
const digits=(input:string)=>input.replace(/\D/g,'');
const officeOf=(row:RecordRow)=>(row.data.officeData&&typeof row.data.officeData==='object'?row.data.officeData:{}) as Record<string,unknown>;
const value=(data:Record<string,unknown>,...keys:string[])=>{for(const key of keys){const found=data[key];if(found!==undefined&&found!==null&&String(found).trim())return String(found).trim()}return ''};
const duration=(from?:string,to?:string)=>{if(!from||!to)return '–';const a=new Date(`${from}T00:00:00`),b=new Date(`${to}T00:00:00`);if(Number.isNaN(+a)||Number.isNaN(+b)||b<a)return '–';let months=(b.getFullYear()-a.getFullYear())*12+b.getMonth()-a.getMonth();if(b.getDate()<a.getDate())months--;const years=Math.floor(months/12),rest=months%12;return [years&&`${years} year${years===1?'':'s'}`,rest&&`${rest} month${rest===1?'':'s'}`].filter(Boolean).join(' ')||'Less than 1 month'};
/* A person can rejoin only 3 months after the exit date (31 Jan → 30 Apr). */
export const eligibleFrom=(exit?:string)=>{const match=(exit||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!match)return '';const[,y,m,d]=match.map(Number),last=new Date(Date.UTC(y,m+3,0)).getUTCDate();return new Date(Date.UTC(y,m+2,Math.min(d,last))).toISOString().slice(0,10)};
const shownDate=(iso:string)=>iso.split('-').reverse().join('-');
export const tooEarlyMessage=(exit:string,joining:string)=>{const from=eligibleFrom(exit);return from&&joining&&joining<from?`This employee can rejoin only from ${shownDate(from)}, 3 months after the exit date.`:''};

/* What is copied from the previous joining record: [form field, the names it is stored under]. The new posting, the new
   Employee ID, salary and documents are entered again. */
const COPIED:[string,...string[]][]=[['Full Name','Full Name *'],['Full Name as per Aadhaar','Full Name as per Aadhar'],['Father / Spouse Name','Father / Spouse Name *'],['Date of Birth'],['Gender'],['Caste / Category','Caste/category'],['Identification Mark','Identification mark'],['Blood Group','BLOOD GROUP'],['Mobile','Mobile *'],['Alternate Mobile'],['Candidate E-mail','Candidate E-mail *'],['Aadhaar No.','Aadhaar No. *'],['PAN No.'],['Present Address'],['Permanent Address'],['Emergency Contact Name'],['Emergency Contact Number'],['Marital Status'],['UAN No.','UAN'],['ESIC','ESIC Applicable'],['Resident'],['Bank Name'],['Account No','Bank Account No'],['IFSC Code'],['Branch Name'],['Payment Mode'],['Driving Licence No.'],['DL Class'],['DL Issue Date'],['DL Valid Upto'],['VT Certificate No.'],['VTC Centre Name'],['VTC Valid Upto'],['WUIN No.']];
/* Table columns stored as one "a | b" text: [row field, stored name]. */
const ROWS:[string,string][]=[['Family Member Name','Family Member Name'],['Relationship','Relationship'],['Aadhaar Number','Aadhaar Number'],['Date of Birth','Family Date of Birth'],['Contact No.','Contact No.'],['Occupation','Occupation'],['Employer Name','Employer Name'],['Designation','Previous Designation'],['From Date','From Date'],['To Date','To Date'],['Last Drawn Salary','Last Drawn Salary'],['Reason for Leaving','Reason for Leaving']];
export function rejoinFormFields(office:Record<string,unknown>){
 const fields:Record<string,string>={};
 for(const [name,...stored] of COPIED){const found=value(office,...stored,name);if(found)fields[name]=found;}
 for(const [name,stored] of ROWS)value(office,stored).split('|').forEach((item,index)=>{if(item.trim())fields[`${name} ${index+1}`]=item.trim();});
 return fields;
}

type Control=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
const control=(form:HTMLFormElement|null,name:string)=>form?.elements.namedItem(name) as Control|null;
function put(form:HTMLFormElement|null,name:string,next:string){const target=control(form,name);if(!target)return;target.value=next;target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));}

const equipment=['Dumper / Tipper','Excavator','Loader','Dozer','Grader','Water Tanker','Other'];
const exitReasons=['Resigned','Contract / project ended','Absconded','Terminated','Medical / personal reason','Other'];
const NAMES=['oldEmployeeCode','previousPost','previousSite','exitReason','previousJoiningDate','previousExitDate','newJoiningDate','previousSalary','equipment'];

export default function RejoinStep({grant,form,active}:{grant:string;form:RefObject<HTMLFormElement|null>;active:boolean}){
 const[values,setValues]=useState<Record<string,string>>({}),[search,setSearch]=useState(''),[status,setStatus]=useState('');
 const asked=useRef('');
 useEffect(()=>{
  const owner=form.current;if(!owner)return;
  const sync=(event?:Event)=>{
   const name=(event?.target as Control|null)?.name;
   /* The new joining date is one date: this step's box and the Joining Date of the next step. */
   if(name==='Rejoin - newJoiningDate'){const next=control(owner,name)?.value||'',joining=control(owner,'Joining Date');if(joining&&joining.value!==next)put(owner,'Joining Date',next);}
   if(name==='Joining Date'){const next=control(owner,name)?.value||'',mine=control(owner,'Rejoin - newJoiningDate');if(mine)mine.value=next;}
   setValues(Object.fromEntries(NAMES.map(key=>[key,control(owner,'Rejoin - '+key)?.value||''])));
  };
  owner.addEventListener('input',sync);owner.addEventListener('change',sync);sync();
  return()=>{owner.removeEventListener('input',sync);owner.removeEventListener('change',sync);};
 },[form,active]);

 function fill(row:RecordRow){
  const owner=form.current,office=officeOf(row),site=value(office,'Site *','Site')||String(row.data.site||'');
  const service:Record<string,string>={oldEmployeeCode:row.code,previousPost:value(office,'Employee Category','Designation *','Designation'),previousSite:site,exitReason:value(office,'Reason for Exit','Exit Reason','Reason of Leaving'),previousJoiningDate:value(office,'Joining Date *','Joining Date'),previousExitDate:value(office,'Exit Date','Relieving Date','Last Working Date'),previousSalary:value(office,'Monthly Gross Salary')};
  for(const [key,next] of Object.entries(service))if(next)put(owner,'Rejoin - '+key,next);
  /* Only empty boxes are filled: what HR has typed or the Aadhaar card gave stays. */
  for(const [name,next] of Object.entries(rejoinFormFields(office))){const target=control(owner,name);if(target&&!target.value)put(owner,name,next);}
  setStatus(`Previous record ${row.code}${site?` at ${site}`:''} found. Its details are filled in the next steps; check them.`);
 }
 async function find(text:string){
  const wanted=text.trim();if(!wanted)return;
  setStatus('Finding the previous employee record…');
  try{
   const result=await api<{rows:RecordRow[]}>(grant,`records/employees?page=1&search=${encodeURIComponent(wanted)}`);
   const aadhaar=/^\d{12}$/.test(digits(wanted))?digits(wanted):'';
   const match=result.rows.find(row=>!['DRAFT','PENDING','REJECTED','CANCELLED'].includes(row.status)&&(aadhaar?digits(value(officeOf(row),'Aadhaar No. *','Aadhaar No.','Aadhaar Number'))===aadhaar:row.code.toLowerCase()===wanted.toLowerCase()));
   if(match)fill(match);else setStatus('No previous joining record was found. Enter the previous service below.');
  }catch(error){setStatus((error as Error).message);}
 }
 /* Opens with the Aadhaar number of the uploaded card. */
 useEffect(()=>{if(!active)return;const aadhaar=digits(control(form.current,'Aadhaar No.')?.value||'');if(aadhaar.length!==12||asked.current===aadhaar||control(form.current,'Rejoin - oldEmployeeCode')?.value)return;asked.current=aadhaar;void find(aadhaar);},[active]);

 const from=eligibleFrom(values.previousExitDate),early=tooEarlyMessage(values.previousExitDate||'',values.newJoiningDate||'');
 const chosen=(values.equipment||'').split('|').filter(Boolean);
 const text=(key:string,label:string,type='text',required=false)=><label className="joining-field"><span>{label}{required&&<b> *</b>}</span><input name={'Rejoin - '+key} aria-label={label} type={type} required={required} defaultValue="" data-restore-change/></label>;
 const select=(key:string,label:string,items:string[],required=false)=><label className="joining-field"><span>{label}{required&&<b> *</b>}</span><select name={'Rejoin - '+key} aria-label={label} required={required} defaultValue="" data-restore-change><option value="">Select</option>{items.map(item=><option key={item}>{item}</option>)}</select></label>;
 return <>
  <section className="joining-section"><h3>Find previous record</h3><div className="rejoin-find"><input aria-label="Old Employee ID or Aadhaar" placeholder="Old Employee ID or Aadhaar number" value={search} onChange={event=>setSearch(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();void find(search);}}}/><button type="button" className="employee-import" onClick={()=>void find(search)}>Find</button></div>{status&&<p className="employee-import-status" role="status">{status}</p>}</section>
  <section className="joining-section"><h3>Previous service</h3><div className="joining-grid">
   {text('oldEmployeeCode','Old Employee ID','text',true)}{select('previousPost','Previous post',['Driver','Operator','Staff'].concat(values.previousPost&&!['Driver','Operator','Staff'].includes(values.previousPost)?[values.previousPost]:[]))}{text('previousSite','Previous site')}{select('exitReason','Reason for exit',exitReasons.concat(values.exitReason&&!exitReasons.includes(values.exitReason)?[values.exitReason]:[]),true)}{select('F&F settled','F&F settled',['Yes','No'])}{select('Eligible for rehire','Eligible for rehire',['Yes','No'])}{text('duesRemarks','Dues / remarks')}{text('previousSalary','Previous monthly gross')}
  </div></section>
  <section className="joining-section"><h3>Service dates</h3><div className="joining-grid">
   {text('previousJoiningDate','Previous joining date','date')}{text('previousExitDate','Previous exit date','date',true)}{text('newJoiningDate','New joining date','date',true)}
   <div className="joining-field"><span>Total service</span><b>{duration(values.previousJoiningDate,values.previousExitDate)}</b></div><div className="joining-field"><span>Gap</span><b>{duration(values.previousExitDate,values.newJoiningDate)}</b></div>
  </div>
  <div className={`rejoin-verdict ${early||['Absconded','Terminated'].includes(values.exitReason)?'warn':'ok'}`}><b>{early?'Not eligible yet – 3 months not completed':!from?'Enter the previous exit date':'3 months completed – eligible to re-join'}</b><small>{early?`Can rejoin from ${shownDate(from)}.`:['Absconded','Terminated'].includes(values.exitReason)?`Left as ${values.exitReason}: the Directors decide in the approval.`:'Goes for approval like a new joining, with a new Employee ID.'}</small></div></section>
  <section className="joining-section"><h3>Vehicle / equipment</h3><div className="rejoin-checks">{equipment.map(item=><label key={item}><input type="checkbox" checked={chosen.includes(item)} onChange={event=>put(form.current,'Rejoin - equipment',(event.target.checked?[...chosen,item]:chosen.filter(other=>other!==item)).join('|'))}/>{item}</label>)}</div><input type="hidden" name="Rejoin - equipment" defaultValue="" data-restore-change/></section>
 </>;
}
