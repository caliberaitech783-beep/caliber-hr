import {useEffect,useMemo,useState} from 'react';
import {FilePenLine,IdCard,RefreshCw,Save} from 'lucide-react';
import {api} from './api';
import {departmentStructureFor} from './joiningDepartments';

/* The employee's form on the person card of HR Analytics (owner, 21 Dec 2026: "the joining form should get directly
   opened here … Designation, UAN, Bank Details, VTC, PAN, Reference By … editable … directly shown into employee
   master after saving from here"). It opens with the card for a login that may edit Employee Master; Save writes where
   the Employee Master reads (server/person-form.mjs), then the card is read again. */

type Values={designation:string;uan:string;pan:string;bankName:string;ifscCode:string;branch:string;accountNo:string;vtcNo:string;vtcTill:string;refType:string;refName:string};
type View={person:{id:string;code:string;name:string;site:string;gone:boolean;source:string};values:Values;line:number|null;form:number|null;referenceTypes:string[];today:string;licence?:{dlNo:string;dlTillLabel:string;expired:boolean}|null};
export type PersonSaved={code:string;name:string;fields:string[]};
type Field=keyof Values;

const BOXES:{title:string;fields:[Field,string,{max?:number;hint?:string;upper?:boolean;digits?:boolean;date?:boolean}][]}[]=[
  {title:'Identity and statutory',fields:[['uan','UAN',{max:12,hint:'12 digits',digits:true}],['pan','PAN',{max:10,hint:'e.g. ABCPS1234K',upper:true}]]},
  {title:'Bank details',fields:[['bankName','Bank name',{max:80}],['ifscCode','IFSC code',{max:11,hint:'e.g. SBIN0001234',upper:true}],['branch','Branch',{max:80}],['accountNo','Account no.',{max:18,hint:'9 to 18 digits',digits:true}]]},
  {title:'VTC',fields:[['vtcNo','VT certificate no.',{max:80}],['vtcTill','VTC valid upto',{date:true}]]},
];
/* Every designation of both department masters, once each, for the list under the Designation box. */
const DESIGNATIONS=[...new Map((['OB / COAL','Corporate / HO'] as const).flatMap(group=>Object.values(departmentStructureFor(group)).flatMap(one=>one.designations)).map(name=>name.trim()).filter(Boolean).map(name=>[name.toLowerCase(),name] as const)).values()].sort((a,b)=>a.localeCompare(b));

export default function PersonForm({grant,person,onSaved,onLicence}:{grant:string;person:string;onSaved:(saved:PersonSaved)=>void;onLicence?:()=>void}){
  const [view,setView]=useState<View|null>(null),[typed,setTyped]=useState<Values|null>(null),[busy,setBusy]=useState('load'),[problem,setProblem]=useState('');
  useEffect(()=>{
    let live=true;setBusy('load');setProblem('');setView(null);setTyped(null);
    api<View>(grant,'person-form?person='+encodeURIComponent(person)).then(out=>{if(!live)return;setView(out);setTyped({...out.values});})
      .catch(error=>{if(live)setProblem((error as Error).message);}).finally(()=>{if(live)setBusy('');});
    return()=>{live=false;};
  },[grant,person]);
  const changed=useMemo(()=>view&&typed?(Object.keys(typed) as Field[]).filter(field=>typed[field].trim()!==view.values[field]):[],[view,typed]);
  const set=(field:Field,value:string)=>setTyped(current=>current?{...current,[field]:value}:current);
  async function save(){
    if(!view||!typed)return;
    setProblem('');
    if(!changed.length)return setProblem('Make a change before saving.');
    setBusy('save');
    try{onSaved(await api<PersonSaved>(grant,'person-form','POST',{person,line:view.line,form:view.form,fields:Object.fromEntries(changed.map(field=>[field,typed[field].trim()]))},60_000));}
    catch(error){setProblem((error as Error).message);setBusy('');}
  }
  const off=Boolean(busy)||Boolean(view?.person.gone);
  const noBank=view&&!(view.values.accountNo&&view.values.ifscCode);
  const miss=(field:Field)=>view&&!view.values[field]?' miss':'';
  return <section className="dash-pform" aria-label="Employee form">
    <h4><FilePenLine aria-hidden="true"/>Employee form{view?` · ${view.person.source}`:''}</h4>
    {busy==='load'&&<p role="status">Reading the form…</p>}
    {view&&typed&&<>
      {noBank&&<p className="dash-pform-alert" role="alert"><b>No bank details.</b> This person's salary cannot go in the bank file, and no payslip is generated, until the bank name, IFSC code and account no. are entered below.</p>}
      {view.person.gone&&<p className="dash-note">This employee has left. Their details are changed in Employee Master › Edit.</p>}
      <h5>Job</h5>
      <div className="dash-pform-grid">
        <label>Designation<input list="dash-pform-designations" value={typed.designation} maxLength={80} disabled={off} onChange={event=>set('designation',event.target.value)}/>
          <datalist id="dash-pform-designations">{DESIGNATIONS.map(name=><option key={name} value={name}/>)}</datalist><em>Type to search the department master</em></label>
      </div>
      {BOXES.map(group=><div key={group.title}><h5>{group.title}</h5><div className="dash-pform-grid">
        {group.fields.map(([field,label,o])=><label key={field}>{label}
          <input className={miss(field).trim()} type={o.date?'date':'text'} inputMode={o.digits?'numeric':undefined} value={typed[field]} maxLength={o.max} placeholder={o.hint} disabled={off}
            onChange={event=>set(field,o.digits?event.target.value.replace(/\D/g,''):o.upper?event.target.value.toUpperCase():event.target.value)}/>
          {!view.values[field]&&<em className="warn">Missing: enter it here</em>}</label>)}
      </div></div>)}
      <h5>Reference by</h5>
      <div className="dash-pform-grid">
        <label>Reference type<select className={miss('refType').trim()} value={typed.refType} disabled={off} onChange={event=>set('refType',event.target.value)}>
          <option value="">Not set</option>{[...new Set([...view.referenceTypes,typed.refType].filter(Boolean))].map(one=><option key={one}>{one}</option>)}</select></label>
        <label>Reference name<input className={miss('refName').trim()} value={typed.refName} maxLength={80} placeholder="Name, and Employee ID if an employee" disabled={off} onChange={event=>set('refName',event.target.value)}/></label>
      </div>
      {/* The driving licence of a driver or operator: shown here, changed only in the Update licence box (one place, its own rules). */}
      {view.licence&&<><h5>Driving licence</h5>
        <div className="dash-pform-lic">
          <span>DL number <b>{view.licence.dlNo||'not entered'}</b> · valid upto <b>{view.licence.dlTillLabel||'not entered'}</b>{view.licence.expired&&<em className="warn"> Expired</em>}
            {!(view.licence.dlNo&&view.licence.dlTillLabel)&&<em className="warn"> Missing: enter it with the button</em>}</span>
          {onLicence&&!view.person.gone&&<button type="button" disabled={Boolean(busy)} onClick={onLicence}><IdCard aria-hidden="true"/>{view.licence.dlTillLabel?'Update licence':'Enter licence'}</button>}
        </div></>}
      <div className="dash-pform-foot">
        <button type="button" className="dash-lic-go" disabled={off||!changed.length} onClick={()=>void save()}>{busy==='save'?<RefreshCw className="spin" aria-hidden="true"/>:<Save aria-hidden="true"/>}{busy==='save'?'Saving…':'Save to Employee Master'}</button>
        <button type="button" onClick={()=>{window.location.hash='#Employee Master';}}>Open Employee Master</button>
        <span>{changed.length?`${changed.length} box${changed.length===1?'':'es'} changed`:'Saved at once, with your name in the Audit Trail.'}</span>
      </div>
    </>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </section>;
}
