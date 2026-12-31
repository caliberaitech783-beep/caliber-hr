import {useCallback,useEffect,useRef,useState} from 'react';
import {Camera,Eye,RefreshCw,ScanLine,Upload} from 'lucide-react';
import {api} from './api';
import ScanPicker from './ScanPicker';
import {combineAadhaarSides} from './trial-workflow-preview/combineAadhaarSides';
import {prepareImage,readGeminiAadhaar,readGeminiDrivingLicence,type AadhaarDetails,type DrivingLicenceDetails} from './geminiOcr';
import {licenceNext} from './LicenceUpdate';
import './person-scans.css';

/* The Aadhaar card scan and the driving licence scan on the employee form of the person card (owner, 29 Dec 2026: "while
   updating the employee i want to bring here the aadhaar as well as driving licence scan here also and first make it
   mandate and take the reference as it is already developed while employee joining"; six points and
   docs/Employee-Form-Aadhaar-Licence-Scan-Preview.html, "Yes, build it"). Server: server/person-scans.mjs.
   - One picker per card, using the joining form's readers.
   - Mandatory: without them Send OTP is off (and refused by the server); Keep in waiting list is not.
   - The driving licence scan only for a driver or operator.
   - The Aadhaar scan fills the blank boxes only; where the card and the form differ both are shown and HR chooses. The
     name and the Employee ID are never changed by a scan.
   - The licence scan changes nothing by itself: its number and validity are handed to the Update licence box.
   - The bank passbook scan (29 Dec 2026: "here also add upload passbook option. We also make that also mandate"; eight points and
     docs/Bank-Passbook-Mandatory-Preview.html, "Build as shown"): a third box, for everybody, mandatory as the Aadhaar scan is. The
     first page of the passbook or a cancelled cheque. It is only kept, never read: HR types the bank boxes as before.
   - The picture is kept at once, with no OTP; the boxes it fills are saved as any box is, after the OTPs. */

type Entry={source:'UPLOAD'|'JOINING';name:string;by:string;at:string};
type Kind='AADHAAR'|'DL_COMPLETE'|'DL_FRONT'|'DL_BACK'|'PASSBOOK'|'PHOTO';
export type ScanStatus={aadhaar:Entry|null;licence:{complete?:Entry|null;front:Entry|null;back:Entry|null;joining:boolean}|null;bank?:Entry|null;photo?:Entry|null;missing:string[]};
export type ScanCount={missing:string[];total:number};
type Differ={field:string;label:string;card:string;now:string};
export type AadhaarRead={fill:Record<string,string>;differ:Differ[];read:string[];name:string};

const LABELS:Record<string,string>={fatherName:'Father\'s name',dob:'Date of birth',aadhaar:'Aadhaar number',address:'Village / Address',pin:'PIN code'};
const squash=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
/** A date as the form's date box takes it (yyyy-mm-dd), from yyyy-mm-dd or dd-mm-yyyy / dd/mm/yyyy; else ''. */
export const isoDay=(value:string)=>{const raw=String(value||'').trim();if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;
  const m=raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:'';};
const dayWords=(iso:string)=>/^\d{4}-\d{2}-\d{2}$/.test(iso)?`${iso.slice(8)}-${iso.slice(5,7)}-${iso.slice(0,4)}`:iso;
/** The boxes of the form a card's reading holds: father's name, date of birth, Aadhaar number, address, PIN code; '' where not read. */
export function aadhaarCard(details:AadhaarDetails):Record<string,string>{
  const uid=String(details.uid||'').replace(/\D/g,''),address=String(details.address||'').replace(/\s+/g,' ').trim();
  return {fatherName:String(details.relationName||'').replace(/\s+/g,' ').trim().slice(0,80),dob:isoDay(details.dob),aadhaar:uid.length===12?uid:'',
    address:address.slice(0,200),pin:(address.match(/\b[1-9]\d{5}\b(?!.*\b[1-9]\d{5}\b)/)||[''])[0]};
}
/** What the card's reading gives the form: the blank boxes it fills, and the boxes where the card and the form differ. */
export function aadhaarFill(details:AadhaarDetails,typed:Record<string,string>):AadhaarRead{
  const card=aadhaarCard(details);
  const fill:Record<string,string>={},differ:Differ[]=[],read:string[]=[];
  for(const [field,value] of Object.entries(card)){
    if(!value)continue;
    read.push(LABELS[field]);
    const now=(typed[field]||'').trim();
    if(!now)fill[field]=value;else if(squash(now)!==squash(value))differ.push({field,label:LABELS[field],card:value,now});
  }
  return {fill,differ,read,name:String(details.name||'').replace(/\s+/g,' ').trim()};
}
/** The licence's validity as read: the transport date first (a driver's), then the non-transport, then the last date read. */
export const licenceTill=(details:DrivingLicenceDetails)=>isoDay(details.validUptoTR)||isoDay(details.validUptoNT)||isoDay(details.validUpto[details.validUpto.length-1]||'');
const kept=(entry:Entry)=>entry.source==='JOINING'?'With the joining form':`${entry.name||'File'} · uploaded by ${entry.by||'HR'} on ${dayWords(new Date(new Date(entry.at).getTime()+19_800_000).toISOString().slice(0,10))}`;
const base64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(new Error('Could not read the file.'));reader.readAsDataURL(blob);});

export default function PersonScans({grant,person,name,typed,canFill,gone,onFill,onCount,onLicence}:{grant:string;person:string;name:string;typed:Record<string,string>;canFill:boolean;gone:boolean;
  onFill:(fields:Record<string,string>)=>void;onCount:(count:ScanCount|null)=>void;onLicence?:()=>void}){
  const [status,setStatus]=useState<ScanStatus|null>(null),[problem,setProblem]=useState(''),[openA,setOpenA]=useState(false),[openD,setOpenD]=useState(false),[saving,setSaving]=useState(0),[unread,setUnread]=useState(false);
  const [read,setRead]=useState<AadhaarRead|null>(null),[dl,setDl]=useState<DrivingLicenceDetails|null>(null);
  const tell=useRef(onCount),fill=useRef(onFill),values=useRef(typed),may=useRef(canFill),queue=useRef<Promise<void>>(Promise.resolve());
  tell.current=onCount;fill.current=onFill;values.current=typed;may.current=canFill;
  useEffect(()=>{
    let live=true;setStatus(null);setUnread(false);setProblem('');setRead(null);setDl(null);
    api<ScanStatus>(grant,'person-scans?person='+encodeURIComponent(person)).then(out=>{
      if(!live)return;
      if(!out||!Array.isArray(out.missing))return setUnread(true);
      setStatus(out);setOpenA(!out.aadhaar);setOpenD(Boolean(out.licence&&!(out.licence.complete||out.licence.joining||(out.licence.front&&out.licence.back))));
    }).catch(error=>{if(live)setProblem('The scans on record could not be read: '+(error as Error).message);});
    return()=>{live=false;};
  },[grant,person]);
  useEffect(()=>{tell.current(status?{missing:status.missing,total:3+(status.licence?1:0)}:null);},[status]);
  /* One upload at a time, so the answer shown is always the latest. The picture is made smaller as the reader makes it. */
  const upload=useCallback((kind:Kind,label:string,picked?:File)=>{
    if(!picked)return Promise.resolve();
    const task=queue.current.then(async()=>{
      setSaving(count=>count+1);setProblem('');
      try{
        const image=await prepareImage(picked),named=image.type==='image/jpeg'?picked.name.replace(/\.[A-Za-z0-9]+$/,'')+'.jpg':picked.name;
        setStatus(await api<ScanStatus>(grant,'person-scans','POST',{person,kind,file:{name:named,data:await base64(image)}},90_000));
      }catch(error){throw new Error(`${label} was not kept. ${(error as Error).message}`);}
      finally{setSaving(count=>count-1);}
    });
    queue.current=task.catch(error=>setProblem(error.message));
    return task;
  },[grant,person]);
  async function saveCard(front:File,back?:File){
    const card=back?await combineAadhaarSides(front,back):front;
    setRead(null);
    await upload('AADHAAR','The Aadhaar card',card);
    try{return fillDetails(await readGeminiAadhaar(card,grant));}
    catch{return 'Aadhaar saved. Automatic reading failed. Check the details manually.';}
  }
  async function saveLicence(front:File,back?:File){
    setDl(null);
    if(back){
      await upload('DL_FRONT','The front of the driving licence',front);
      await upload('DL_BACK','The back of the driving licence',back);
    }else await upload('DL_COMPLETE','The driving licence',front);
    try{
      setDl(await readGeminiDrivingLicence(back?[front,back]:[front],grant));
      return 'Driving licence saved. Verify the licence details below.';
    }catch{return 'Driving licence saved. Automatic reading failed. Check the details manually.';}
  }
  const bankInput=useRef<HTMLInputElement>(null),photoInput=useRef<HTMLInputElement>(null);
  /* The candidate photo (29 Dec 2026: "also add upload candidate photo also at side of bank passbook scan"): a picture only, kept at
     once like the scans. Mandatory since the same day ("yes make candidate photo mandatory"): counted, listed, and Send OTP waits for it. The picture on record is
     shown in the tile: it is asked for once it is known to be an upload, and again after a new one is kept. */
  const [face,setFace]=useState(''),photoAt=status?.photo?.source==='UPLOAD'?status.photo.at:'';
  useEffect(()=>{
    setFace('');
    if(!photoAt)return;
    let live=true,address='';
    api<{mime:string;data:string}>(grant,`person-scans?person=${encodeURIComponent(person)}&file=PHOTO`).then(out=>{
      if(!live||!out?.data||!/^image\//.test(out.mime||''))return;
      address=URL.createObjectURL(new Blob([Uint8Array.from(atob(out.data),char=>char.charCodeAt(0))],{type:out.mime}));setFace(address);
    }).catch(()=>{/* The tile still says it is on record; View opens it. */});
    return()=>{live=false;if(address)URL.revokeObjectURL?.(address);};
  },[grant,person,photoAt]);
  function fillDetails(details:AadhaarDetails){
    const out=aadhaarFill(details,values.current),filled=Object.keys(out.fill);
    setRead(out);
    if(!out.read.length)return 'The card could not be read automatically. The picture is kept: enter the details in the boxes below.';
    if(may.current&&filled.length)fill.current(out.fill);
    return `Read from the card: ${out.read.join(', ')}.${filled.length?may.current?` Filled the blank boxes: ${filled.map(field=>LABELS[field]).join(', ')}.`:' The form is not open for typing, so no box was filled.':''} Check them against the card.`;
  }
  async function view(kind:Kind){
    setProblem('');
    try{const out=await api<{mime:string;name:string;data:string}>(grant,`person-scans?person=${encodeURIComponent(person)}&file=${kind}`);
      const bytes=Uint8Array.from(atob(out.data),char=>char.charCodeAt(0));window.open(URL.createObjectURL(new Blob([bytes],{type:out.mime})),'_blank','noopener');}
    catch(error){setProblem((error as Error).message);}
  }
  const useCard=(one:Differ)=>{fill.current({[one.field]:one.card});setRead(current=>current?{...current,differ:current.differ.filter(other=>other.field!==one.field)}:current);};
  const toLicence=()=>{if(!dl)return;licenceNext.person=person;licenceNext.dlNo=dl.licenceNumber.trim().toUpperCase().slice(0,25);licenceNext.dlTill=licenceTill(dl);onLicence?.();};
  const star=<b className="req" title="Mandatory" aria-hidden="true"> *</b>,lic=status?.licence||null,licDone=Boolean(lic&&(lic.complete||lic.joining||(lic.front&&lic.back)));
  return <div className="dash-pform-scans" role="group" aria-label="Scan documents">
    <h5>Scan documents</h5>
    {!status&&!problem&&<p className="dash-note" aria-live="polite">{unread?'The scans on record could not be read just now. Close the card and open it again.':'Reading the scans on record…'}</p>}
    {status&&<div className="dash-scan-grid">
      <section className={'dash-scan'+(status.aadhaar?' done':' miss')} aria-label="Aadhaar card scan">
        <b><ScanLine aria-hidden="true"/>Aadhaar card scan{star}</b>
        {status.aadhaar?<p>On record: {kept(status.aadhaar)}.</p>:<p className="warn">Missing: upload the Aadhaar card. Send OTP waits for it.</p>}
        {status.aadhaar&&<div className="dash-scan-acts">
          {status.aadhaar.source==='UPLOAD'&&<button type="button" onClick={()=>void view('AADHAAR')}><Eye aria-hidden="true"/>View</button>}
          {!gone&&!openA&&<button type="button" onClick={()=>setOpenA(true)}><RefreshCw aria-hidden="true"/>Scan again</button>}
        </div>}
        {openA&&!gone&&<ScanPicker aadhaar save={saveCard}/> }
        {read&&read.name&&squash(read.name)!==squash(name)&&<p className="warn">Name on the card: <b>{read.name}</b>; on record: <b>{name}</b>. The name is changed only in Employee Master › Edit.</p>}
        {read&&read.differ.length>0&&<ul className="dash-scan-differ" aria-label="The card and the form differ">
          {read.differ.map(one=><li key={one.field}><span>{one.label}: the card says <b>{one.field==='dob'?dayWords(one.card):one.card}</b>, the form has <b>{one.field==='dob'?dayWords(one.now):one.now}</b>.</span>
            {canFill&&<button type="button" onClick={()=>useCard(one)}>Use the card's value</button>}</li>)}
        </ul>}
      </section>
      {lic&&<section className={'dash-scan'+(licDone?' done':' miss')} aria-label="Driving licence scan">
        <b><ScanLine aria-hidden="true"/>Driving licence scan{star} <small>driver or operator</small></b>
        {lic.complete?<p>On record: {kept(lic.complete)}</p>:lic.joining?<p>On record: with the joining form.</p>:licDone?<p>On record. Front: {kept(lic.front!)}. Back: {kept(lic.back!)}.</p>
          :<p className="warn">Missing: upload the front and back of the driving licence in one file or as two separate files.</p>}
        <div className="dash-scan-acts">
          {lic.complete&&<button type="button" onClick={()=>void view('DL_COMPLETE')}><Eye aria-hidden="true"/>View licence</button>}
          {lic.front&&<button type="button" onClick={()=>void view('DL_FRONT')}><Eye aria-hidden="true"/>View front</button>}
          {lic.back&&<button type="button" onClick={()=>void view('DL_BACK')}><Eye aria-hidden="true"/>View back</button>}
          {!gone&&!openD&&<button type="button" onClick={()=>setOpenD(true)}><RefreshCw aria-hidden="true"/>Scan again</button>}
        </div>
        {openD&&!gone&&<ScanPicker save={saveLicence}/> }
        {dl&&<div className="dash-scan-read">
          <span>Read from the licence: DL number <b>{dl.licenceNumber||'not read'}</b> · valid upto <b>{dayWords(licenceTill(dl))||'not read'}</b>{dl.classDetails.length?<> · classes <b>{dl.classDetails.map(one=>one.code).filter(Boolean).join(', ')}</b></>:null}.
            Nothing is changed by the scan: the licence is saved in the Update licence box.</span>
          {onLicence&&!gone&&dl.licenceNumber&&<button type="button" onClick={toLicence}>Use in Update licence</button>}
        </div>}
      </section>}
      <section className={'dash-scan'+(status.bank?' done':' miss')} aria-label="Bank passbook scan">
        <b><ScanLine aria-hidden="true"/>Bank passbook scan{star} <small>everybody</small></b>
        {status.bank?<p>On record: {kept(status.bank)}.</p>:<p className="warn">Missing: upload the first page of the bank passbook, or a cancelled cheque. Send OTP waits for it.</p>}
        {!status.bank&&!gone&&<p>The page that shows the name, account no. and IFSC code. JPG, PNG or PDF.</p>}
        <div className="dash-scan-acts">
          {status.bank?.source==='UPLOAD'&&<button type="button" onClick={()=>void view('PASSBOOK')}><Eye aria-hidden="true"/>View</button>}
          {!gone&&<button type="button" onClick={()=>bankInput.current?.click()}>{status.bank?<RefreshCw aria-hidden="true"/>:<Upload aria-hidden="true"/>}{status.bank?'Scan again':'Upload Bank Passbook'}</button>}
        </div>
        {!gone&&<input ref={bankInput} type="file" hidden aria-label="Bank passbook file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
          onChange={event=>{const picked=event.target.files?.[0];event.target.value='';upload('PASSBOOK','The bank passbook',picked);}}/>}
      </section>
      <section className={'dash-scan photo'+(status.photo?' done':' miss')} aria-label="Candidate photo">
        <b><Camera aria-hidden="true"/>Candidate photo{star} <small>everybody</small></b>
        {face&&<img className="dash-scan-face" src={face} alt={`Photo of ${name}`}/>}
        {status.photo?<p>On record: {kept(status.photo)}.</p>:<p className="warn">Missing: upload the photo of the employee. Send OTP waits for it.</p>}
        {!status.photo&&!gone&&<p>A clear passport-size photo of the employee's face. JPG or PNG.</p>}
        <div className="dash-scan-acts">
          {status.photo?.source==='UPLOAD'&&<button type="button" onClick={()=>void view('PHOTO')}><Eye aria-hidden="true"/>View</button>}
          {!gone&&<button type="button" onClick={()=>photoInput.current?.click()}>{status.photo?<RefreshCw aria-hidden="true"/>:<Upload aria-hidden="true"/>}{status.photo?'Change photo':'Upload Candidate Photo'}</button>}
        </div>
        {!gone&&<input ref={photoInput} type="file" hidden aria-label="Candidate photo file" accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          onChange={event=>{const picked=event.target.files?.[0];event.target.value='';upload('PHOTO','The candidate photo',picked);}}/>}
      </section>
    </div>}
    {saving>0&&<p className="dash-note" aria-live="polite">Keeping the picture…</p>}
    {status&&<p className="dash-note">The picture is kept as soon as it is uploaded and is sent to Google Gemini to be read, as on the joining form. The boxes it fills are saved only after the OTP. The bank passbook and the candidate photo are only kept, not read: type the bank boxes yourself.</p>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </div>;
}
