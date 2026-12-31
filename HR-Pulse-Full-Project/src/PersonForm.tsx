import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronsRight,FilePenLine,IdCard,ListPlus,Lock,Pencil,RefreshCw,Send,ShieldCheck} from 'lucide-react';
import {api} from './api';
import {departmentStructureFor} from './joiningDepartments';
import {hasReferenceType,placeholder,fieldProblem,pairProblems,PAIRED_FIELDS,joiningProblem} from '../server/person-form-fields.mjs';
import PersonScans,{type ScanCount} from './PersonScans';
import BankAccounts from './BankAccounts';

/* The employee's form on the person card of HR Analytics (owner, 21 Dec 2026: "the joining form should get directly
   opened here … Designation, UAN, Bank Details, VTC, PAN, Reference By … editable … directly shown into employee
   master after saving from here"). It opens with the card for a login that may edit Employee Master.
   Saved only after the RHR's OTP (owner, 21 Dec 2026: "while updating the employee data here also i need otp to rhr"):
   the form keeps the change in the waiting list, or asks the OTP for it at once; the right OTP writes where the
   Employee Master reads (server/person-form.mjs), then the card is read again. */

type Values=Record<string,string>;
type Status={status:string;absent:number;lastPresent:string;note:string};
export type OtpBatch={id:string;step?:'SITE'|'RHR';sentTo:string[];count:number;requestedBy:string;expires:string;triesLeft:number;mine:boolean};
type LockedChange={field:string;label:string;from:string;to:string;reason:string};
type Conflict={what:string;by:string;at:string;message:string};
type Waiting={locked?:LockedChange[];final?:boolean;designation?:{from:string;to:string;reason:string}|null;correction?:string;id:string;stage?:'SITE'|'RHR'|'BACK';mayReject?:boolean;mayEdit?:boolean;fields:string[];values:Values;requestedBy:string;at:string;note:string;batch:OtpBatch|null};
type View={lockedFields?:string[];draftVersion?:number|null;draftBy?:string;draftAt?:string;draftReasons?:Values;draftLeft?:string[];bankLocked?:string[];designationLocked?:boolean;approved?:boolean;draft?:Values|null;staleDraft?:boolean;person:{id:string;code:string;name:string;site:string;gone:boolean;source:string};values:Values;line:number|null;form:number|null;referenceTypes:string[];residentTypes?:string[];workingHours?:string[];mandatory?:string[];lists?:Record<string,string[]>;today:string;rhr?:string[];siteHr?:string|null;waiting?:Waiting|null;licence?:{dlNo:string;dlTillLabel:string;expired:boolean}|null};
type Kept={waiting:true;id:string;stage?:'SITE'|'RHR';siteHr?:string|null;code:string;name:string;fields:string[];rhr:string[];batch?:OtpBatch;notSent?:string;conflict?:Conflict};
export type OtpResult={saved:{code:string;name:string}[];refused:{code:string;name:string;reason:string}[]};
/** The clock time an OTP is valid till, in India. */
export const validTill=(iso:string)=>new Date(iso).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
/** What the right OTP did, in words. */
export const otpWords=(out:OtpResult&{forwarded?:{code:string;name:string;rhr:string[]}[]})=>out.forwarded?.length
  ?`Site HR's OTP accepted: ${out.forwarded.map(one=>`${one.code} ${one.name}`).join(', ')} now waits for the RHR's OTP (${[...new Set(out.forwarded.flatMap(one=>one.rhr))].join(' / ')}). Nothing is in the Employee Master yet.`
  :[out.saved.length?`RHR's OTP accepted: saved ${out.saved.map(one=>`${one.code} ${one.name}`).join(', ')}. Employee Master now shows it.`:'RHR\'s OTP accepted, but nothing was saved.',
  ...out.refused.map(one=>`Not saved: ${one.code} ${one.name}: ${one.reason}`)].join(' ');
type Field=string;
/* The waiting list's Edit button of a person: the form of that person opens with its boxes open for editing. */
export const editNext={person:''};

/* The boxes, block by block, as "Employee Master Data: Column Status" (26 Dec 2026) lists them: 51 columns, of which Employee
   ID, Name, Age and Employee Status are shown and not typed, and the driving licence is entered in its own box below.
   list: the box is a list (the server's lists, by this name); hints: words offered under a typed box; lock: a value on
   record is not changed here. Which boxes are mandatory comes from the server (view.mandatory): they carry a star. */
type Opt={max?:number;hint?:string;upper?:boolean;digits?:boolean;date?:boolean;list?:string;hints?:string;lock?:string};
type Box=[Field,string,Opt]|['@age'|'@status'|'@id'|'@name',string];
const BLOCKS:{title:string;fields:Box[]}[]=[
  {title:'Personal',fields:[['@id','Employee ID'],['@name','Employee name'],['fatherName','Father\'s name',{max:80}],['dob','Date of birth',{date:true}],['@age','Age'],
    ['marital','Married / Unmarried',{list:'marital'}],['identMark','Identification mark',{max:80}],['caste','Caste category',{max:80,hints:'caste'}],['blood','Blood group',{list:'blood'}],['qualification','Qualification',{max:80}]]},
  {title:'Contact and address',fields:[['mobile','Mobile number',{max:10,hint:'10 digits',digits:true}],['emergency','Emergency contact number',{max:10,hint:'10 digits',digits:true}],['address','Village / Address',{max:200}],
    ['policeStation','Police station',{max:80}],['district','District',{max:80}],['state','State',{max:80}],['pin','PIN code',{max:6,hint:'6 digits',digits:true}],['policeVerification','Police verification',{list:'policeVerification'}]]},
  {title:'Identity and statutory',fields:[['aadhaar','Aadhaar number',{max:12,hint:'12 digits',digits:true}],['uan','UAN',{max:12,hint:'12 digits',digits:true}],['pan','PAN',{max:10,hint:'e.g. ABCPS1234K',upper:true}],
    ['aForm','"A" Form No.',{max:80}],['wuin','WUIN',{max:80}]]},
  {title:'Bank details',fields:[['bankName','Bank name',{max:80}],['accountNo','Account no.',{max:18,hint:'9 to 18 digits',digits:true}],['ifscCode','IFSC code',{max:11,hint:'e.g. SBIN0001234',upper:true}],['branch','Branch',{max:80}],
    ['cspRun','CSP run done',{list:'cspRun'}],['cspEligible','CSP account eligible',{list:'cspEligible'}]]},
  {title:'Job',fields:[['designation','Designation',{max:80,hints:'designations',hint:'Type to search the department master'}],['department','Department',{max:80,hints:'departments'}],['category','Category',{list:'category'}],
    ['joiningDate','Date of joining',{date:true,lock:'On record: changed in Employee Master › Edit'}],['workingHours','Duty hours',{list:'workingHours'}],['accommodation','Accommodation type',{list:'accommodation'}],['local','Local / Non-local',{list:'local'}],['@status','Employee status']]},
  {title:'VTC and IME',fields:[['vtcNo','VT certificate no.',{max:80}],['vtcFrom','VTC date from',{date:true}],['vtcTill','VTC valid upto',{date:true,hint:'VTC date to / expired date'}],['imeNo','IME number',{max:80}],['imeDate','IME date',{date:true}],['imeTill','IME expired date',{date:true}]]},
  {title:'Nominee and reference',fields:[['nomineeName','Nominee name',{max:80}],['nomineeRelation','Nominee relation',{max:80,hints:'relations'}],['nomineeAadhaar','Nominee Aadhaar number',{max:12,hint:'12 digits',digits:true}],['nomineeDob','Nominee DOB',{date:true}],
    ['refType','Reference type',{list:'refType'}],['refName','Reference name',{max:80,hint:'Name, and Employee ID if an employee'}]]},
];
const DUP=['aadhaar','uan','accountNo','mobile'];
/* Owner, 29 Dec 2026 (docs/Designation-Change-RHR-OTP-Preview.html, "Build all ten"): the Designation of an employee who has a
   joining form is locked. It is changed only through Change designation: a designation of the department master and a reason;
   alone, it goes straight to the RHR for his OTP. Since 30 Dec 2026 ("Lock for everyone") the lock is for every employee,
   joined or from Excel: the server sends designationLocked. The server asks for the reason too (person-form.mjs). */
export const DESIGNATION_REASONS=['Promotion','Wrong designation on the joining form','Change of work'],OTHER_REASON='Other (type it)';
/* 31 Dec 2026, point 1: the name and the date of joining on record are changed in the same way, each with its own reasons. */
export const LOCK_REASONS:Record<string,string[]>={name:['Spelling as per Aadhaar card','Name changed (marriage or gazette)','Wrong name on the joining form or Excel'],joiningDate:['Wrong date on the joining form or Excel','As per the appointment letter']};
const LOCK_NAMES:Record<string,string>={name:'name',joiningDate:'joining date'};
const BOXES=BLOCKS.flatMap(block=>block.fields.filter((box):box is [Field,string,Opt]=>box.length===3));
const DATED=new Set(BOXES.filter(box=>box[2].date).map(box=>box[0]));
const said=(field:Field,value:string)=>DATED.has(field)&&/^\d{4}-\d{2}-\d{2}$/.test(value)?`${value.slice(8)}-${value.slice(5,7)}-${value.slice(0,4)}`:value;
type Dup={value:string;stop:boolean;message:string};
const TYPED=[...BLOCKS.flatMap(block=>block.fields.filter(box=>box.length===3).map(box=>box[0])),'resident'];
const SKILLS=['Highly Skilled','Skilled','Semi-skilled','Unskilled'],RELATIONS=['Wife','Husband','Father','Mother','Son','Daughter','Brother','Sister'];
/* Is the box filled? Category only as one of the four skills (a workbook's "Contract" or "Driver" is asked again). */
const filled=(field:Field,value:string)=>field==='refType'?hasReferenceType(value):field==='category'?SKILLS.includes(value.trim()):!placeholder(value);
const ageOf=(dob:string,today:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(dob)||!today)return '';const years=Number(today.slice(0,4))-Number(dob.slice(0,4))-(today.slice(5)<dob.slice(5)?1:0);return years>=0&&years<120?years+' years':'';};
/* Every designation of both department masters, once each, for the list under the Designation box. */
const once=(names:string[])=>[...new Map(names.map(name=>name.trim()).filter(Boolean).map(name=>[name.toLowerCase(),name] as const)).values()].sort((a,b)=>a.localeCompare(b));
const DEPARTMENTS=once((['OB / COAL','Corporate / HO'] as const).flatMap(group=>Object.keys(departmentStructureFor(group))));
const EMPTY:Values=Object.fromEntries(TYPED.map(field=>[field,'']));
const DESIGNATIONS=[...new Map((['OB / COAL','Corporate / HO'] as const).flatMap(group=>Object.values(departmentStructureFor(group)).flatMap(one=>one.designations)).map(name=>name.trim()).filter(Boolean).map(name=>[name.toLowerCase(),name] as const)).values()].sort((a,b)=>a.localeCompare(b));

/* draft / onDraft: the boxes typed and not sent yet. The card is read again when a licence is saved from it, which
   draws this form anew; the panel keeps the typed boxes and hands them back, so they are not lost (25 Dec 2026). */
/* The tab's short name on the one-line strip; the full name is its label and tooltip. */
const SHORT:Record<string,string>={'Contact and address':'Contact','Identity and statutory':'Identity','Bank details':'Bank','VTC and IME':'VTC / IME','Nominee and reference':'Nominee'};
/* page (29 Dec 2026, "make this in a full page … employee wise"; docs/Employee-Form-Full-Page-Preview.html, nine points, "Yes,
   build it"): the same form drawn for the full page of Dashboard.tsx: the boxes in the middle; the count, the Still missing
   list (a press goes to the box), the state of the change and the buttons on the right. Nothing else differs: the same
   boxes, checks and server calls. onKeptNext: "Keep and open next employee". keeper: the page keeps the typed boxes
   through it when the user leaves ("Keep in waiting list" of its question); it answers what was kept, or '' when not. */
export default function PersonForm({grant,person,onSaved,onLicence,draft,onDraft,page,onKeptNext,keeper,drafter,onCount}:{grant:string;person:string;onSaved:(message:string)=>void;onLicence?:()=>void;draft?:Record<string,string>;onDraft?:(values:Record<string,string>)=>void;
  page?:boolean;onKeptNext?:(message:string)=>void;keeper?:{current:null|(()=>Promise<string>)};drafter?:{current:null|(()=>Promise<string>)};onCount?:(filled:number,total:number,approved:boolean)=>void}){
  const root=useRef<HTMLElement|null>(null),count=useRef(onCount);count.current=onCount;
  const kept=useRef(draft),tell=useRef(onDraft);kept.current=draft;tell.current=onDraft;
  const [dups,setDups]=useState<Record<string,Dup>>({}),[onlyMissing,setOnlyMissing]=useState(false),blockAt=useRef<Record<string,HTMLElement|null>>({});
  const [reason,setReason]=useState(''),[backing,setBacking]=useState(false),[editing,setEditing]=useState(false);
  /* The reasons of the locked name and date of joining: the one picked, and the words typed under Other. */
  const [lockOpen,setLockOpen]=useState<Record<string,boolean>>({}),[lockWhy,setLockWhy]=useState<Record<string,{pick:string;text:string}>>({});
  /* Point 4: somebody else saved or kept meanwhile. mine: the boxes typed here, put back after the form is read again. */
  const [conflict,setConflict]=useState<Conflict|null>(null),[clash,setClash]=useState(''),mine=useRef<null|{keep:boolean;boxes:Values;base:Values;reasons:Values}>(null);
  const [desOpen,setDesOpen]=useState(false),[desWhy,setDesWhy]=useState(''),[desText,setDesText]=useState('');
  /* 29 Dec 2026: the Aadhaar card scan and, for a driver or operator, the driving licence scan (PersonScans.tsx). Mandatory: counted
     and listed with the boxes, and Send OTP is off until they are on record (the server refuses it too). null: not read yet. */
  const [scans,setScans]=useState<ScanCount|null>(null);
  const [view,setView]=useState<View|null>(null),[typed,setTyped]=useState<Values|null>(null),[busy,setBusy]=useState('load'),[problem,setProblem]=useState(''),[again,setAgain]=useState(0),[otp,setOtp]=useState(''),[status,setStatus]=useState<Status|null>(null);
  /* The automatic Employee Status is read apart, after the form: the form never waits for the attendance. */
  useEffect(()=>{let live=true;setStatus(null);
    api<Status>(grant,'person-form?status=1&person='+encodeURIComponent(person)).then(out=>{if(live&&out&&typeof out.status==='string')setStatus(out);}).catch(()=>{if(live)setStatus({status:'Not known',absent:0,lastPresent:'',note:'The attendance could not be read just now.'});});
    return()=>{live=false;};},[grant,person,again]);
  useEffect(()=>{
    let live=true;setBusy('load');setScans(null);setProblem('');setView(null);setTyped(null);setEditing(false);setDesOpen(false);setDesWhy('');setDesText('');setLockOpen({});setLockWhy({});setConflict(null);setClash('');
    api<View>(grant,'person-form?person='+encodeURIComponent(person)).then(out=>{if(!live)return;const values={...EMPTY,...out.values};
      const back=mine.current;mine.current=null;
      const free=!out.waiting||out.waiting.stage==='BACK'||Boolean(out.waiting.mayEdit);
      const reasons:Values={...(out.waiting?.designation?{designation:out.waiting.designation.reason}:{}),...Object.fromEntries((out.waiting?.locked||[]).map(one=>[one.field,one.reason])),...(out.draftReasons||{}),...(back?.keep&&free?back.reasons:{})};
      const split=(list:string[],why:string)=>({pick:list.includes(why)?why:OTHER_REASON,text:list.includes(why)?'':why});
      if(reasons.designation){const one=split(DESIGNATION_REASONS,reasons.designation);setDesWhy(one.pick);setDesText(one.text);}
      setLockWhy(Object.fromEntries(Object.keys(LOCK_REASONS).filter(field=>reasons[field]).map(field=>[field,split(LOCK_REASONS[field],reasons[field])])));
      const start:Values={...values,...(out.waiting?.values||{}),...(out.draft||{})};
      setView({...out,values});setOtp('');
      if(back){
        setTyped(back.keep&&free?{...start,...back.boxes}:start);
        const name=(field:string)=>BOXES.find(box=>box[0]===field)?.[1]||LOCK_NAMES[field]||field,list=Object.keys(back.boxes);
        const both=list.filter(field=>(start[field]||'')!==(back.base[field]||'')&&(start[field]||'')!==back.boxes[field]);
        if(back.keep&&list.length)setClash(!free?`This change is already with the approver and cannot be edited now. Your boxes were not added: ${list.map(field=>`${name(field)}: ${said(field,back.boxes[field])}`).join('; ')}.`
          :`Your ${list.length} box${list.length===1?' is':'es are'} back in the form and not saved yet.${both.length?` Changed by the other person too: ${both.map(field=>`${name(field)} (theirs: ${said(field,start[field]||'')||'blank'}; yours is in the box)`).join('; ')}. Check ${both.length===1?'it':'them'}.`:''}`);
        if(back.keep&&free&&out.waiting?.mayEdit)setEditing(true);
      }else setTyped({...start,...(!out.waiting||out.waiting.stage==='BACK'?kept.current||{}:{})});
      if(out.draft&&Object.keys(out.draft).length&&out.waiting?.mayEdit)setEditing(true);
      if(editNext.person===person){editNext.person='';setEditing(Boolean(out.waiting?.mayEdit));}})
      .catch(error=>{if(live)setProblem((error as Error).message);}).finally(()=>{if(live)setBusy('');});
    return()=>{live=false;};
  },[grant,person,again]);
  const changed=useMemo(()=>view&&typed?Object.keys(typed).filter(field=>(typed[field]||'').trim()!==(view.values[field]||'')):[],[view,typed]);
  useEffect(()=>{if(view&&typed){
    const original={...view.values,...view.waiting?.values,...view.draft};
    tell.current?.(Object.fromEntries(Object.keys(typed).filter(field=>typed[field]!==original[field]).map(field=>[field,typed[field]])));
  };},[view,typed,changed]);
  const set=(field:Field,value:string)=>setTyped(current=>current?{...current,[field]:value}:current);
  const rhr=view?.rhr?.join(' / ')||'the RHR',wait=view?.waiting||null,sentBack=wait?.stage==='BACK';
  /* The locked designation of a joined employee: its change, the master's spelling of it, the reason, and what still stops it. */
  const lockedDes=Boolean(view?.designationLocked),desChanged=lockedDes&&changed.includes('designation');
  const desMaster=DESIGNATIONS.find(one=>one.toLowerCase()===(typed?.designation||'').trim().toLowerCase())||'';
  const desReason=(desWhy===OTHER_REASON?desText:desWhy).trim().replace(/\s+/g,' ');
  const locks=(view?.lockedFields||[]).filter(field=>field in LOCK_REASONS),lockMoved=locks.filter(field=>changed.includes(field));
  const lockReason=(field:string)=>{const one=lockWhy[field];return ((one?.pick===OTHER_REASON?one.text:one?.pick)||'').trim().replace(/\s+/g,' ');};
  const reasons:Values={...(desChanged?{designation:desReason}:{}),...Object.fromEntries(lockMoved.map(field=>[field,lockReason(field)]))};
  /* A change of locked details alone (designation, name, date of joining) needs only the RHR's OTP. */
  const direct=changed.length>0&&changed.every(field=>field==='designation'?desChanged:lockMoved.includes(field));
  /* Who gives the OTPs of this login's change: the Site HR first for the site's HR team, then the RHR. */
  const chain=view?.siteHr&&!direct?`the Site HR's OTP (${view.siteHr}), then the RHR's (${rhr})`:`the OTP of ${rhr}`;
  /* The form's two buttons: keep the change in the waiting list, or keep it and ask its OTP at once. Nothing is saved yet. */
  async function keep(send:boolean):Promise<string>{
    if(!view||!typed||off||blocked)return '';
    setProblem('');
    if(!changed.length){setProblem('Make a change before saving.');return '';}
    setBusy(send?'send':'keep');
    try{
      const out=await api<Kept>(grant,'person-form','POST',{person,line:view.line,form:view.form,fields:Object.fromEntries(changed.map(field=>[field,field==='designation'&&desChanged?desMaster:typed[field].trim()])),...(desChanged?{designationReason:desReason}:{}),...(lockMoved.length?{reasons}:{}),...opened(),...(send?{send:true}:{})},60_000);
      if(out.conflict){setConflict(out.conflict);setBusy('');return '';}
      const what=`${out.fields.join(', ')} of ${out.code} ${out.name}`;
      return (out.batch?`${out.batch.step==='SITE'?'1st OTP (Site HR) sent to':'OTP sent to'} ${out.batch.sentTo.join(' / ')} on Telegram for ${what}. Enter it below; nothing is saved until ${out.batch.step==='SITE'?'the RHR\'s OTP after it':'then'}.`
        :`Kept in the waiting list: ${what}. Nothing is saved until ${out.siteHr?`the Site HR's OTP (${out.siteHr}) and then the RHR's (${out.rhr.join(' / ')})`:`the OTP of ${out.rhr.join(' / ')}`}.${out.notSent?' '+out.notSent:''}`);
    }catch(error){setProblem((error as Error).message);setBusy('');return '';}
  }
  /* What this form was opened with, so that the server can tell when somebody else saved or kept meanwhile. */
  const opened=()=>view&&view.draftVersion!==undefined?{request:wait?.id||null,draftVersion:view.draftVersion}:{};
  /* Point 3 and 4: the draft is saved complete or not, and every login that may edit this employee sees it. */
  async function saveDraft():Promise<string>{
    if(!view||!typed||off||!changed.length)return '';
    setProblem('');setConflict(null);setBusy('draft');
    try{
      const out=await api<{conflict?:Conflict}>(grant,'person-form','POST',{action:'draft',person,line:view.line,form:view.form,request:wait?.id||null,...opened(),fields:Object.fromEntries(changed.map(field=>[field,typed[field]])),reasons},60_000);
      if(out.conflict){setConflict(out.conflict);setBusy('');return '';}
      return `Draft of ${view.person.code} ${view.person.name} saved for your site: filled ${total-short} of ${total}${short?`, still missing ${[...missing,...expiredWords].slice(0,4).join(', ')}${short>4?` and ${short-4} more`:''}`:''}. A colleague can open it and go on. Employee Master and approvals are unchanged.`;
    }catch(error){setProblem((error as Error).message);setBusy('');return '';}
  }
  /* Point 2: nothing was changed, everything is on record: the RHR's OTP approves the employee as the record stands. */
  async function finalApproval(send:boolean){
    if(!view)return;
    setProblem('');setConflict(null);setBusy(send?'send':'keep');
    try{
      const out=await api<Kept>(grant,'person-form','POST',{action:'final',person,line:view.line,form:view.form,...opened(),...(send?{send:true}:{})},60_000);
      if(out.conflict){setConflict(out.conflict);setBusy('');return;}
      onSaved(out.batch?`Final approval of ${out.code} ${out.name}: ${out.batch.step==='SITE'?'1st OTP (Site HR)':'OTP'} sent to ${out.batch.sentTo.join(' / ')} on Telegram. Enter it on this form. No detail is changed by it.`
        :`Final approval of ${out.code} ${out.name} is in the waiting list${out.notSent?'. '+out.notSent:': send its OTP there, alone or with others.'}`);
    }catch(error){setProblem((error as Error).message);setBusy('');}
  }
  function readAgain(keepMine:boolean){
    const base:Values={...view?.values,...wait?.values,...(view?.draft||{})};
    mine.current={keep:keepMine,base,reasons:Object.fromEntries(Object.entries(reasons).filter(([,why])=>why)),boxes:Object.fromEntries(Object.keys(typed||{}).filter(field=>(typed![field]||'')!==(base[field]||'')).map(field=>[field,typed![field]]))};
    reload();
  }
  /* A change that waits: ask its OTP, enter it, cancel the OTP, or take the change out of the list. */
  async function act(name:string,body:Record<string,unknown>,done:(out:unknown)=>void){
    setProblem('');setBusy(name);
    try{done(await api<unknown>(grant,'person-form','POST',body,60_000));}
    catch(error){setProblem((error as Error).message);setBusy('');}
  }
  const reload=()=>setAgain(count=>count+1);
  /* Bank accounts (30 Dec 2026): the accounts of the employee and which is Active; the form is read again after a change. */
  const [bankOpen,setBankOpen]=useState<false|'list'|'add'>(false);
  const bankBox=bankOpen&&<BankAccounts key={bankOpen} grant={grant} person={person} start={bankOpen==='add'?'add':undefined} onClose={changed=>{setBankOpen(false);if(changed)reload();}}/>;
  /* Owner, 25 Dec 2026: a kept change is edited before its OTP is asked (Edit details); never once an OTP was given. */
  const edit=editing&&Boolean(wait?.mayEdit),open=!wait||sentBack||edit;
  /* Asked only while the boxes are open: a change kept before this rule still gets its OTP. */
  const desStop=desChanged&&open?(!desMaster?'Choose the new designation from the department master.':desReason.length<5?'Give the reason for the designation change (5 letters at least).':''):'';
  const lockStop=open?lockMoved.map(field=>!(typed?.[field]||'').trim()?`Enter the new ${LOCK_NAMES[field]}.`:field==='joiningDate'&&joiningProblem(typed!.joiningDate,typed!.dob)?joiningProblem(typed!.joiningDate,typed!.dob):lockReason(field).length<5?`Give the reason for the ${LOCK_NAMES[field]} change (5 letters at least).`:'').find(Boolean)||'':'';
  const stopEdit=()=>{setEditing(false);setProblem('');if(view)setTyped({...view.values,...(wait?.values||{})});};
  const off=Boolean(busy)||Boolean(view?.person.gone)||!open;
  const noBank=view&&!(view.values.accountNo&&view.values.ifscCode);
  /* What is wrong with each typed box, in words. */
  const wrong=useMemo(()=>{
    const out:Record<string,string>={};if(!view||!typed)return out;
    for(const [field] of BOXES){const value=(typed[field]||'').trim();if(field==='refType'&&value===view.values.refType&&hasReferenceType(value))continue;if(value){const why=field==='workingHours'&&view.workingHours?.length&&!view.workingHours.includes(value)?'Choose duty hours from the list.':fieldProblem(field,value,view.today);if(why)out[field]=why;}}
    if((view.lockedFields||[]).includes('name')&&typed.name!==view.values.name){const why=fieldProblem('name',typed.name||'',view.today);if(why)out.name=why;}
    for(const [field,why] of Object.entries(pairProblems(typed)))if(!out[field])out[field]=why;
    return out;
  },[view,typed]);
  /* The numbers being changed that are worth asking the server about: who already holds them. */
  const [checked,setChecked]=useState('');
  const askKey=useMemo(()=>typed?JSON.stringify(Object.fromEntries(DUP.filter(field=>(changed.includes(field)||view?.mandatory?.includes(field))&&!wrong[field]&&(typed[field]||'').trim()).map(field=>[field,typed[field].trim()]))):'{}',[view,typed,changed,wrong]);
  useEffect(()=>{
    setChecked('');if(askKey==='{}'){setDups({});return;}
    let live=true;const fields=JSON.parse(askKey) as Values;
    const timer=setTimeout(()=>{api<{duplicates?:Record<string,{stop:boolean;message:string}>}>(grant,'person-form','POST',{action:'check',person,fields},30_000)
      .then(out=>{if(live&&out.duplicates){setChecked(askKey);setDups(Object.fromEntries(Object.entries(out?.duplicates||{}).filter(([field,hit])=>field in fields&&hit&&typeof hit.message==='string').map(([field,hit])=>[field,{value:fields[field],stop:Boolean(hit.stop),message:hit.message}])));}})
      .catch(()=>{if(live)setProblem('Duplicate check failed. Reopen the form to retry.');});},500);
    return()=>{live=false;clearTimeout(timer);};
  },[grant,person,askKey]);
  const dupOf=(field:Field)=>{const hit=dups[field];return hit&&typed&&hit.value===(typed[field]||'').trim()?hit:null;};
  /* Does the wrong box stop the change? Only when it, or the box it is judged against, is being changed. */
  const stopping=(field:Field)=>Boolean(wrong[field])&&(view?.mandatory?.includes(field)||changed.includes(field)||changed.includes(PAIRED_FIELDS[field]||''))||Boolean(dupOf(field)?.stop);
  const stops=['name',...BOXES.map(box=>box[0])].filter(stopping);
  /* Mandatory (26 Dec 2026): a star on the box; blank, it is orange and listed. Required for both waiting and approval. */
  const must=new Set(view?.mandatory||[]),need=(field:Field)=>must.has(field);
  const lists:Record<string,string[]>={...(view?.lists||{}),workingHours:view?.workingHours||[],refType:view?.referenceTypes||[]};
  const hints:Record<string,string[]>={designations:DESIGNATIONS,departments:DEPARTMENTS,relations:RELATIONS,caste:view?.lists?.caste||[]};
  const labels=new Map(BLOCKS.flatMap(block=>block.fields.filter(box=>box.length===3).map(box=>[box[0],box[1]] as const)));labels.set('name','Employee name');
  const lic=view?.licence||null,licMissing=lic?[...(!placeholder(lic.dlNo)?[]:['Licence number']),...(!placeholder(lic.dlTillLabel)?[]:['Licence validity'])]:[];
  const scanStop=Boolean(scans?.missing.length),scanWords=(scans?.missing||[]).join(', ').replace(/, ([^,]*)$/,' and $1');
  const identity=[...(placeholder(view?.person.code)?['Employee ID']:[]),...(placeholder(typed?.name||view?.person.name)?['Employee name']:[])];
  const lacks=(field:string)=>!filled(field,typed?.[field]||'')||stopping(field);
  const missing=view&&typed?[...identity,...(scans?.missing||[]),...[...must].filter(field=>labels.has(field)&&lacks(field)).map(field=>labels.get(field)!),...licMissing]:[];
  /* Point 6: an expired licence stops no OTP of other details, but the form is not complete until it is renewed. */
  const expired=Boolean(lic?.expired),expiredWords=expired?['Driving licence expired: renew it']:[],short=missing.length+expiredWords.length;
  const total=[...must].filter(field=>labels.has(field)).length+2+(lic?2:0)+(scans?.total||0);
  const star=<b className="req" title="Mandatory" aria-hidden="true"> *</b>;
  /* The full page: what is still missing, block by block, each with where its box is. */
  const lacking=view&&typed?[...identity.map(label=>({label,group:'Employee Master',at:'.dash-pform-grid'})),...(scans?.missing||[]).map(label=>({label,group:'Scan documents',at:'.dash-pform-scans'})),
    ...BLOCKS.flatMap(block=>block.fields.filter((one):one is [Field,string,Opt]=>one.length===3&&must.has(one[0])&&lacks(one[0])).map(one=>({label:one[1],group:block.title,at:`[data-field="${one[0]}"]`}))),
    ...[...licMissing,...expiredWords].map(label=>({label,group:'Licence',at:'.dash-pform-lic'}))]:[];
  const goTo=(at:string)=>{const node=root.current?.querySelector<HTMLElement>(at);if(!node)return;node.scrollIntoView?.({behavior:'smooth',block:'center'});
    node.classList.add('pf-flash');setTimeout(()=>node.classList.remove('pf-flash'),1500);node.querySelector<HTMLElement>('input:not(:disabled),select:not(:disabled)')?.focus({preventScroll:true});};
  const ready=Boolean(view&&typed&&scans),doneCount=total-short;

  const checking=askKey!=='{}'&&checked!==askKey;
  const blocked=!ready||!must.size||missing.length>0||stops.length>0||checking||Boolean(view?.person.gone)||Boolean(desStop)||Boolean(lockStop);
  const approved=Boolean(view?.approved&&!changed.length&&!wait&&!blocked&&!expired);
  const finalNow=Boolean(view&&view.draftVersion!==undefined&&!view.approved&&!changed.length&&(!wait||sentBack)&&!blocked&&!view.staleDraft);
  useEffect(()=>{if(ready)count.current?.(doneCount,total,approved);},[ready,doneCount,total,approved]);
  if(keeper)keeper.current=!off&&changed.length&&!blocked?()=>keep(false):null;
  if(drafter)drafter.current=!off&&changed.length?saveDraft:null;
  /* Point 1: the name or the date of joining on record. Never typed in: changed with a new value and a reason, after the RHR's OTP. */
  function lockedBox(field:string,label:string,date=false){
    if(!view||!typed)return null;
    const was=view.values[field]||'',value=typed[field]||'',moved=changed.includes(field),panel=lockOpen[field]||moved,what=LOCK_NAMES[field],why=lockWhy[field]||{pick:'',text:''};
    const put=(next:Partial<{pick:string;text:string}>)=>setLockWhy(current=>({...current,[field]:{...why,...next}}));
    const stop=moved&&open?wrong[field]||(!value.trim()?`Enter the new ${what}.`:field==='joiningDate'?joiningProblem(value,typed.dob||''):'')||(lockReason(field).length<5?`Give the reason for the ${what} change (5 letters at least).`:''):'';
    if(onlyMissing&&!moved)return null;
    return <div key={field} data-field={field} className="dash-pform-des" role="group" aria-label={label}><span>{label}{star}</span>
      <input value={said(field,was)} readOnly disabled aria-label={label+' on record'}/>
      {!panel&&<button type="button" disabled={off} onClick={()=>setLockOpen(current=>({...current,[field]:true}))}><Lock aria-hidden="true"/>Change {what} (RHR's OTP)</button>}
      {panel&&<>
        <input type={date?'date':'text'} aria-label={'New '+what} className={moved&&(wrong[field]||!value.trim())?'bad':undefined} maxLength={date?undefined:80} placeholder={date?undefined:'New name, as on the Aadhaar card'} value={moved?value:''} disabled={off} onChange={event=>set(field,event.target.value||was)}/>
        <select aria-label={`Reason for the ${what} change`} className={moved&&!why.pick?'miss':undefined} value={why.pick} disabled={off} onChange={event=>put({pick:event.target.value})}>
          <option value="">Reason for the change</option>{[...LOCK_REASONS[field],OTHER_REASON].map(one=><option key={one}>{one}</option>)}</select>
        {why.pick===OTHER_REASON&&<input aria-label={`Reason for the ${what} change, typed`} maxLength={200} placeholder="Type the reason" value={why.text} disabled={off} onChange={event=>put({text:event.target.value})}/>}
        {!off&&<button type="button" onClick={()=>{set(field,was);setLockOpen(current=>({...current,[field]:false}));setLockWhy(current=>({...current,[field]:{pick:'',text:''}}));}}>Cancel {what} change</button>}</>}
      {stop?<em className="bad">{stop}</em>:moved?<em className="chg">Changed · was {said(field,was)} · reason: {lockReason(field)}. {direct?'Needs only the RHR\'s OTP.':'Waits with the other boxes of this change.'}</em>
        :<em>Locked. Changed only here, with a reason, and saved only after the RHR's OTP.{field==='joiningDate'?' Attendance and gratuity count from it.':' Payslips show it.'}</em>}
    </div>;
  }
  function box([field,label,o]:[Field,string,Opt]){
    if(!view||!typed)return null;
    if(locks.includes(field))return lockedBox(field,label,true);
    // Bank accounts (30 Dec 2026): a bank box that holds a value is read only once an account no. is on record.
    const lockWords=o.lock||(view.bankLocked?.includes(field)?'On record: changed under Bank accounts (OTP)':'');
    const value=typed[field]||'',req=need(field),blank=req&&!filled(field,value),locked=off||Boolean(lockWords&&view.values[field]);
    const why=wrong[field]||'',dup=why?null:dupOf(field),moved=changed.includes(field);
    if(onlyMissing&&!(blank||why||dup||moved))return null;
    const name=<span>{label}{req&&star}</span>,cls=why||dup?.stop?'bad':blank||dup?'miss':undefined;
    const note=lockWords&&view.values[field]?<em>{lockWords}</em>:why?<em className="bad">{stopping(field)?why:'On record: '+why}</em>:dup?<em className={dup.stop?'bad':'warn'}>{dup.message}</em>:blank?<em className="warn">{field==='category'&&value?'Not one of the four: choose it here':o.list?'Missing: choose it here':'Missing: enter it here'}</em>:moved?<em className="chg">Changed · was {said(field,view.values[field]||'')||'blank'}</em>:o.hint&&!o.digits&&!o.upper?<em>{o.hint}</em>:null;
    if(field==='designation'&&lockedDes){
      /* A <div>, not a <label>: it holds several controls. The box on record is never typed in. */
      const was=view.values.designation||'',panel=!off&&(desOpen||moved)||off&&moved;
      return <div key={field} data-field={field} className="dash-pform-des" role="group" aria-label="Designation">{name}
        <input className={blank&&!moved?'miss':undefined} value={was||'Not entered'} readOnly disabled aria-label="Designation on record"/>
        {!panel&&<button type="button" disabled={off} onClick={()=>setDesOpen(true)}><Lock aria-hidden="true"/>{was?'Change designation (RHR\'s OTP)':'Enter designation (RHR\'s OTP)'}</button>}
        {panel&&<>
          <input aria-label="New designation" className={moved&&!desMaster?'bad':undefined} list="dash-pform-designations" maxLength={80} placeholder="New designation: type to search" value={moved?value:''} disabled={off} onChange={event=>set(field,event.target.value||was)}/>
          <select aria-label="Reason for the designation change" className={moved&&!desWhy?'miss':undefined} value={desWhy} disabled={off} onChange={event=>setDesWhy(event.target.value)}>
            <option value="">Reason for the change</option>{[...DESIGNATION_REASONS,OTHER_REASON].map(one=><option key={one}>{one}</option>)}</select>
          {desWhy===OTHER_REASON&&<input aria-label="Reason, typed" maxLength={200} placeholder="Type the reason" value={desText} disabled={off} onChange={event=>setDesText(event.target.value)}/>}
          {!off&&<button type="button" onClick={()=>{set(field,was);setDesOpen(false);setDesWhy('');setDesText('');}}>Cancel designation change</button>}</>}
        {moved&&desStop?<em className="bad">{desStop}</em>:moved?<em className="chg">Changed · was {was||'blank'} · reason: {desReason}. {direct?'Needs only the RHR\'s OTP.':'Waits with the other boxes of this change.'}</em>
          :<em>Locked. Changed only here, with a reason, and saved only after the RHR's OTP.</em>}
        {/* Owner, 30 Dec 2026: "allow the driver or operator designation change with RHR OTP". The licence is asked after the OTP. */}
        {moved&&!view.licence&&/driver|operator/i.test(value)&&<em className="warn">A driver's or operator's designation. Once the RHR's OTP saves it, attendance comes from the trip card and the driving licence and its scan become mandatory: enter them on this form right after the OTP.</em>}
      </div>;
    }
    if(o.list)return <label key={field} data-field={field}>{name}<select className={cls} value={value} disabled={locked} onChange={event=>set(field,event.target.value)}>
      <option value="">Not set</option>{[...new Set([...(lists[o.list]||[]),value].filter(Boolean))].map(one=><option key={one}>{one}</option>)}</select>{note}</label>;
    return <label key={field} data-field={field}>{name}<input className={cls} type={o.date?'date':'text'} inputMode={o.digits?'numeric':undefined} list={o.hints?'dash-pform-'+o.hints:undefined} value={value} maxLength={o.max} placeholder={o.digits||o.upper?o.hint:undefined} disabled={locked}
      onChange={event=>set(field,o.digits?event.target.value.replace(/\D/g,''):o.upper?event.target.value.toUpperCase():event.target.value)}/>{note}</label>;
  }
  const shown=(key:string,label:string)=>{
    if(key==='@name'&&locks.includes('name'))return lockedBox('name',label);
    if(!view||!typed||onlyMissing)return null;
    if(key==='@id'||key==='@name')return <label key={key}><span>{label}{star}</span><input value={key==='@id'?view.person.code:view.person.name} readOnly disabled/><em>{key==='@id'?'Never changed':'Changed in Employee Master › Edit'}</em></label>;
    if(key==='@age')return <label key={key}><span>{label} <i className="auto">Automatic</i></span><input className="auto" value={ageOf(typed.dob||'',view.today)} readOnly disabled/><em>From the date of birth</em></label>;
    return <label key={key}><span>{label} <i className="auto">Automatic</i></span><input className={'auto'+(status?.status==='Leave'?' leave':status?.status==='Inactive'?' inactive':'')} value={status?status.status:'Reading…'} readOnly disabled/>
      <em>{status?.note||'Absent more than 30 days in a row: Leave. 90 days: Inactive.'} Shown only; the Status of the Employee Master is not changed.</em></label>;
  };
  const alerts=view&&typed?<>
      {noBank&&<p className="dash-pform-alert" role="alert"><b>No bank details.</b> This person's salary cannot go in the bank file, and no payslip is generated, until the bank name, IFSC code and account no. are entered below.</p>}
      {view.person.gone&&<p className="dash-note">This employee has left. Their details are changed in Employee Master › Edit.</p>}
  </>:null;
  const waits=view&&typed?<>
      {wait&&sentBack&&<div className="dash-pform-wait" role="group" aria-label="Sent back">
        <p><b>Sent back.</b> {wait.note} {wait.final?'It was the final approval: no box was changed. Correct what the reason says, or send it again.':<>The boxes below hold the change that was sent back ({wait.fields.join(', ')}): correct them and send again.</>} Nothing was saved.</p>
      </div>}
      {wait&&!sentBack&&<div className="dash-pform-wait" role="group" aria-label={wait.stage==='SITE'?'Waiting for Site HR\'s OTP':'Waiting for RHR\'s OTP'}>
        <p><b>{wait.stage==='SITE'?'Waiting for the Site HR\'s OTP (1st OTP), then the RHR\'s.':`Waiting for RHR's OTP (${rhr}).`}</b> {wait.fields.join(', ')} · asked by {wait.requestedBy} on {wait.at}. {wait.final?'The OTP approves this employee as 100% complete; no detail is changed.':'The boxes below show the change; it is not in the Employee Master yet.'}</p>
        {wait.designation&&<p><b>Designation change:</b> {wait.designation.from||'blank'} → {wait.designation.to} · reason: {wait.designation.reason}</p>}
        {(wait.locked||[]).filter(one=>one.field!=='designation').map(one=><p key={one.field}><b>{one.label} change:</b> {one.from||'blank'} → {one.to} · reason: {one.reason}</p>)}
        {wait.correction&&<p className="warn">Correction required. {wait.correction}</p>}
        {wait.note&&<p className="warn">Not saved at the last OTP: {wait.note}</p>}
        {edit?<p><b>Editing this change.</b> Correct the boxes below, then press Save changes or send the OTP. The corrected change takes the place of this one; nothing is in the Employee Master until the OTP.</p>
        :wait.batch?<div className="dash-lic-otp">
          <p><ShieldCheck aria-hidden="true"/><span>{wait.batch.step==='SITE'?'1st OTP (Site HR) sent to':'OTP sent to'} <b>{wait.batch.sentTo.join(' / ')}</b> on Telegram, valid till {validTill(wait.batch.expires)}.{wait.batch.count>1?` It is one list of ${wait.batch.count} employees: the OTP saves all of them.`:''}{!wait.batch.mine?` Only ${wait.batch.requestedBy}, who asked, or ${wait.batch.step==='SITE'?'the Site HR':'the RHR'} can enter it.`:''}</span></p>
          {wait.batch.mine&&<><input aria-label="OTP from the RHR" inputMode="numeric" autoComplete="off" name={'pform-otp-'+wait.batch.id} maxLength={6} placeholder="6 digits" value={otp} disabled={Boolean(busy)} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
            <button type="button" className="dash-lic-go" disabled={Boolean(busy)||blocked||!!wait.correction||otp.length!==6} onClick={()=>void act('verify',{action:'verify',batch:wait.batch!.id,otp},out=>onSaved(otpWords(out as OtpResult)))}>{busy==='verify'?'Saving…':wait.batch.step==='SITE'?'Verify and send to RHR':'Verify and save'}</button>
            <button type="button" disabled={Boolean(busy)} onClick={()=>void act('cancel',{action:'cancel',batch:wait.batch!.id},reload)}>Cancel this request</button></>}
        </div>:<div className="dash-pform-foot">
          {wait.mayEdit&&<button type="button" disabled={Boolean(busy)} onClick={()=>setEditing(true)}><Pencil aria-hidden="true"/>Edit details</button>}
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)||blocked||!!wait.correction} onClick={()=>void act('send',{action:'send',ids:[wait.id]},reload)}><Send aria-hidden="true"/>{busy==='send'?'Sending…':wait.stage==='SITE'?'Send OTP to Site HR':'Send OTP to RHR'}</button>
          <span>{wait.stage==='SITE'?'Or send it with others of this site from "Waiting for OTP" under Serial No. 1: one OTP of the Site HR for all ticked.':'Or send it with others from "Waiting for OTP" under Serial No. 1.'}</span></div>}
        {!edit&&wait.mayReject&&(backing?<div className="dash-lic-otp" role="group" aria-label="Send back with a reason">
          <input aria-label="Reason for sending back" maxLength={300} placeholder="Reason (needed)" value={reason} disabled={Boolean(busy)} onChange={event=>setReason(event.target.value)}/>
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)||reason.trim().length<5} onClick={()=>void act('reject',{action:'reject',ids:[wait.id],reason},()=>onSaved(`Sent back with the reason: ${wait.fields.join(', ')} of ${view.person.code} ${view.person.name}. Nothing was saved.`))}>{busy==='reject'?'Sending back…':'Send back'}</button>
          <button type="button" disabled={Boolean(busy)} onClick={()=>setBacking(false)}>Close</button></div>
          :<button type="button" className="dash-pform-drop" disabled={Boolean(busy)} onClick={()=>{setBacking(true);setReason('');}}>Send back with a reason</button>)}
        <button type="button" className="dash-pform-drop" disabled={Boolean(busy)} onClick={()=>void act('remove',{action:'remove',id:wait.id},()=>{
          /* Asked 25 Dec 2026: after Remove the user fills the entry again. The form opens for typing with the removed entry still
             in its boxes (handed back as the typed draft), so only the wrong box is corrected; it is a new change, from the 1st OTP. */
          const held=Object.fromEntries(Object.entries(wait.values||{}).map(([field,value])=>[field,String(value??'')]));
          onSaved(`Removed from the waiting list: ${wait.fields.join(', ')} of ${view.person.code} ${view.person.name}. Nothing was changed. The boxes below still hold what was entered: correct them and keep or send again.`);
          tell.current?.(held);})}>Remove this change</button>
      </div>}
  </>:null;
  const needBox=view&&typed?<>
      <div className="dash-pform-need" role="group" aria-label="Mandatory boxes">
        <b>Mandatory filled {doneCount} / {total}</b>
        <span>{short?<>Still missing: {[...missing,...expiredWords].join(', ')}.</>:'Nothing missing.'} Boxes with <b className="req" aria-hidden="true">*</b> and required scans must be complete and valid before waiting list or OTP.</span>
      </div>
  </>:null;
  const strip=view&&typed?<>
      {/* Asked 29 Dec 2026 ("make this all single tabs in a single line"): one line of short tabs, so the boxes get the room.
          A <div>, never a <nav>: the app stretches every button inside a nav to the full width, which made eight lines of it. */}
      <div className="dash-pform-strip" role="group" aria-label="Sections of the form">
        {BLOCKS.map(block=>{
          const fields=block.fields.filter(one=>one.length===3).map(one=>one[0] as Field);
          const bad=fields.filter(field=>wrong[field]||dupOf(field)?.stop).length,blank=fields.filter(field=>need(field)&&!filled(field,typed[field]||'')).length;
          /* Point 5 (31 Dec 2026): a tick only when the section is really filled. A section with nothing mandatory says it is
             optional until every box of it is filled; a certificate whose date is over says so. */
          const held=fields.filter(field=>filled(field,typed[field]||'')),optional=must.size>0&&!fields.some(need),part=optional&&held.length<fields.length;
          const over=['vtcTill','imeTill'].filter(field=>fields.includes(field)&&typed[field]&&typed[field]<view.today).map(field=>field==='vtcTill'?'VTC':'IME').join(' and ');
          const rest=optional?[]:fields.filter(field=>!need(field)&&!held.includes(field)).map(field=>labels.get(field));
          const mark=bad||blank||(over?over+' expired':part?held.length?`optional, ${held.length} of ${fields.length}`:'optional, not filled':'✓');
          const full=block.title+(bad?` · ${bad} to correct`:blank?` · ${blank} missing`:over?` · ${over} expired`:part?` · ${mark}`:' ✓');
          return <button type="button" key={block.title} className={bad?'bad':blank||over?'miss':part?'later':'ok'} aria-label={full} title={full+(rest.length?` · optional, not filled: ${rest.join(', ')}`:'')} onClick={()=>blockAt.current[block.title]?.scrollIntoView?.({behavior:'smooth',block:'start'})}>{SHORT[block.title]||block.title}<b>{mark}</b></button>;})}
        {lic&&(()=>{const noScan=scans?.missing.some(one=>/licence/i.test(one)),mark=lic.expired?'expired':licMissing.length?String(licMissing.length):!scans?'…':noScan?'scan missing':'✓';
          const full='Driving licence'+(lic.expired?' · expired':licMissing.length?` · ${licMissing.length} missing`:!scans?' · reading its scan':noScan?' · scan missing':' ✓');
          return <button type="button" className={lic.expired?'bad':licMissing.length||noScan?'miss':scans?'ok':'later'} aria-label={full} title={full} onClick={()=>blockAt.current.licence?.scrollIntoView?.({behavior:'smooth',block:'start'})}>Licence<b>{mark}</b></button>;})()}
        <label><input type="checkbox" checked={onlyMissing} onChange={event=>setOnlyMissing(event.target.checked)}/>Show only missing</label>
      </div>
  </>:null;
  const body=view&&typed?<>
      {Object.entries(hints).map(([name,words])=><datalist key={name} id={'dash-pform-'+name}>{words.map(word=><option key={word} value={word}/>)}</datalist>)}
      <PersonScans grant={grant} person={person} name={view.person.name} typed={typed} canFill={open&&!view.person.gone} gone={view.person.gone} onCount={setScans}
        onFill={fields=>setTyped(current=>current?{...current,...fields}:current)} onLicence={onLicence}/>
      {BLOCKS.map(block=>{
        const drawn=block.fields.map(one=>one.length===3?box(one):shown(one[0],one[1])).filter(Boolean);
        return drawn.length?<div key={block.title} ref={node=>{blockAt.current[block.title]=node;}}><h5>{block.title}{block.title==='Bank details'&&<> <button type="button" className="ba-open" disabled={Boolean(busy)} onClick={()=>setBankOpen('list')}>Bank accounts</button>{/* A second account (30 Dec 2026), once a bank is on record: the same Add, with its passbook and both OTPs. */}
          {view.bankLocked?.includes('accountNo')&&!view.person.gone&&<> <button type="button" className="ba-open" disabled={Boolean(busy)} title="Added as Inactive, with its passbook and the Site HR's and the RHR's OTP" onClick={()=>setBankOpen('add')}>Add second bank account</button></>}</>}</h5><div className="dash-pform-grid">{drawn}</div></div>:null;})}
      {onlyMissing&&<p className="dash-note">Only the boxes that are blank, wrong or changed are shown. Untick "Show only missing" to see every box.</p>}
      {/* The driving licence of a driver or operator: shown here, changed only in the Update licence box (one place, its own rules). */}
      {view.licence&&<><h5 ref={node=>{blockAt.current.licence=node;}}>Driving licence<b className="req" title="Mandatory for a driver or operator" aria-hidden="true"> *</b></h5>
        <div className="dash-pform-lic">
          <span>DL number <b>{view.licence.dlNo||'not entered'}</b> · valid upto <b>{view.licence.dlTillLabel||'not entered'}</b>{view.licence.expired&&<em className="bad"> Expired: renew it with Update licence. Other details can still be approved, but this employee is not 100% complete until then.</em>}
            {!(view.licence.dlNo&&view.licence.dlTillLabel)&&<em className="warn"> Missing: enter it with the button</em>}</span>
          {onLicence&&!view.person.gone&&<button type="button" disabled={Boolean(busy)} onClick={onLicence}><IdCard aria-hidden="true"/>{view.licence.dlTillLabel?'Update licence':'Enter licence'}</button>}
        </div></>}
  </>:null;
  const review=view&&typed?<>
      {open&&changed.length>0&&<div className="dash-pform-review" role="group" aria-label="Changes to send">
        <b>Before the OTP: {changed.length} box{changed.length===1?'':'es'} changed{stops.length?`, ${stops.length} to correct`:''}</b>
        <ul>{changed.filter(field=>labels.has(field)).map(field=><li key={field} className={stopping(field)?'bad':undefined}>{labels.get(field)}: {said(field,view.values[field]||'')||'blank'} → <b>{said(field,(typed[field]||'').trim())||'blank'}</b>{stopping(field)&&<em> {wrong[field]||dupOf(field)?.message}</em>}</li>)}</ul>
        {stops.length>0&&<p className="error" role="alert">Correct the red box{stops.length===1?'':'es'} first: {stops.map(field=>labels.get(field)).join(', ').replace(/\.$/,'')}. Nothing is kept or sent until then.</p>}
      </div>}
  </>:null;
  const foot=view&&typed?<>
      <div className="dash-pform-foot">
        {open&&!(finalNow&&!expired)&&<><button type="button" className="dash-lic-go" disabled={off||!changed.length||blocked} title={scanStop?`Upload the ${scanWords} first`:undefined} onClick={()=>void keep(true).then(message=>{if(message)onSaved(message);})}>{busy==='send'?<RefreshCw className="spin" aria-hidden="true"/>:<Send aria-hidden="true"/>}{busy==='send'?'Sending…':view.siteHr&&!direct?'Send OTP to Site HR':'Send OTP to RHR'}</button>
          <button type="button" disabled={off||!changed.length||blocked} onClick={()=>void keep(false).then(message=>{if(message)onSaved(message);})}><ListPlus aria-hidden="true"/>{busy==='keep'?'Keeping…':edit?'Save changes':'Keep in waiting list'}</button>
          {page&&onKeptNext&&!edit&&<button type="button" disabled={off||!changed.length||blocked} onClick={()=>void keep(false).then(message=>{if(message)onKeptNext(message);})}><ChevronsRight aria-hidden="true"/>Keep and open next employee</button>}
          {edit&&<button type="button" disabled={Boolean(busy)} onClick={stopEdit}>Cancel edit</button>}</>}
        <button type="button" onClick={()=>{window.location.hash='#Employee Master';}}>Open Employee Master</button>
        {open&&<button type="button" disabled={off||!changed.length} title="Complete or not: every login that may edit this employee can open it and go on" onClick={()=>void saveDraft().then(message=>{if(message)onSaved(message);})}>{busy==='draft'?'Saving…':'Save as draft'}</button>}
        {lacking.length>0&&<button type="button" onClick={()=>goTo(lacking[0].at)}>Go to first missing item</button>}
        {!scans&&<span>Waiting for required scan checks.</span>}
        {checking&&<span>Waiting for duplicate checks.</span>}
        {open&&desStop&&<span className="warn">{desStop}</span>}
        {open&&lockStop&&<span className="warn">{lockStop}</span>}
        {open&&scanStop&&<span className="warn">Waiting list and OTP require the {scanWords}.</span>}
        {open&&<span>{changed.length?`${changed.length} box${changed.length===1?'':'es'} changed · `:''}Saved only after {chain}.</span>}
      </div>
  </>:null;
  /* The draft on this form, whose it is; and what somebody else did meanwhile. */
  const notes=view&&typed?<>
      {conflict&&<div className="dash-pform-wait clash" role="alert">
        <p><b>Somebody else worked on this employee.</b> {conflict.message}</p>
        <div className="dash-pform-foot"><button type="button" className="dash-lic-go" onClick={()=>readAgain(true)}>Read again and keep my boxes</button>
          <button type="button" onClick={()=>readAgain(false)}>Read again without my boxes</button></div></div>}
      {clash&&<p className="dash-pform-clash" role="status">{clash}</p>}
      {view.staleDraft?<p className="dash-pform-clash">{view.draftBy?`A draft of ${view.draftBy} (${view.draftAt})`:'An older draft'} is not shown: this employee was changed after it. Saving a new draft takes its place.</p>
        :view.draft&&view.draftBy?<div className="dash-pform-draft" role="group" aria-label="Shared draft"><span><b>Draft saved by {view.draftBy}</b> on {view.draftAt}. It is in the boxes, not in the Employee Master. Everyone who can edit this employee sees it.
          {view.draftLeft?.length?` Left out, because the record was changed meanwhile: ${view.draftLeft.join(', ')}.`:''}</span>
          {open&&<button type="button" disabled={Boolean(busy)} onClick={()=>{if(window.confirm(`Discard the draft of ${view.draftBy}? The boxes typed in it are lost.`))void act('draft',{action:'dropDraft',person,draftVersion:view.draftVersion},out=>{const got=(out as {conflict?:Conflict}).conflict;if(got){setConflict(got);setBusy('');}else onSaved('The draft was discarded. Employee Master is unchanged.');});}}>Discard draft</button>}</div>:null}
      {finalNow&&<div className={'dash-pform-final'+(expired?' wait':'')} role="group" aria-label="Final approval">
        <p><ShieldCheck aria-hidden="true"/><span>{expired?<><b>Renew the driving licence first.</b> Everything else is complete; the final approval comes after that.</>:<><b>Everything is complete.</b> No box was changed, so only the approval is left. No detail is changed by it.</>}</span></p>
        {!expired&&<div className="dash-pform-foot"><button type="button" className="dash-lic-go" disabled={off} onClick={()=>void finalApproval(true)}><Send aria-hidden="true"/>{busy==='send'?'Sending…':'Send for final approval'}</button>
          <button type="button" disabled={off} title="One OTP can then approve many employees together" onClick={()=>void finalApproval(false)}><ListPlus aria-hidden="true"/>Keep in waiting list</button>
          <span>{view.siteHr?`The Site HR's OTP (${view.siteHr}), then the RHR's (${rhr}).`:`The OTP of ${rhr}.`}</span></div>}</div>}
  </>:null;
  const wrongLine=problem?<p className="error" role="alert">{problem}</p>:null;
  if(page)return <section ref={root} className="dash-pform pf-page" aria-label="Employee form">
    <div className="pf-main">
      {busy==='load'&&<p role="status">Reading the form…</p>}
      {alerts}{strip}{body}
    </div>
    {view&&typed&&<div className="pf-side" role="group" aria-label="Status of this employee's form">
      <div role="group" aria-label="Mandatory boxes">
      <div className="pf-ring"><svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="#ece9f4" strokeWidth="8"/>
        <circle cx="32" cy="32" r="26" fill="none" stroke={short?'#522e90':'#17643a'} strokeWidth="8" strokeLinecap="round" transform="rotate(-90 32 32)" strokeDasharray="163.4" strokeDashoffset={total?163.4*(short/total):163.4}/></svg>
        <div><b>Mandatory filled {doneCount} / {total}</b><span>{view.person.source}</span></div></div>
      <h5>Still missing</h5>
      {lacking.length?<ul className="pf-lack">{lacking.map((one,index)=><li key={one.at+one.label}>{(index===0||lacking[index-1].group!==one.group)&&<small>{one.group}</small>}
        <button type="button" title="Go to this box" onClick={()=>{if(onlyMissing&&!root.current?.querySelector(one.at))setOnlyMissing(false);setTimeout(()=>goTo(one.at),0);}}>{one.label}</button></li>)}</ul>
        :<p className="pf-allok">Nothing missing.</p>}
      <p className="pf-rule">Boxes with <b className="req" aria-hidden="true">*</b> and required scans must be complete and valid before waiting list or OTP.</p>
      </div>
      <h5>This change</h5>
      {notes}{waits}
      {!wait&&!changed.length&&!finalNow&&<p className="pf-rule">Nothing changed yet.</p>}
      {review}{foot}{wrongLine}
    </div>}
    {!view&&wrongLine}
    {bankBox}
  </section>;
  return <section ref={root} className="dash-pform" aria-label="Employee form">
    <h4><FilePenLine aria-hidden="true"/>Employee form{view?` · ${view.person.source}`:''}</h4>
    {busy==='load'&&<p role="status">Reading the form…</p>}
    {alerts}{notes}{waits}{needBox}{strip}{body}{review}{foot}
    {wrongLine}
    {bankBox}
  </section>;
}
