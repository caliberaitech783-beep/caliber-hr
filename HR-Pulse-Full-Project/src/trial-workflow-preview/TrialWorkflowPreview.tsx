import {useEffect,useRef,useState} from 'react';
import {Upload} from 'lucide-react';
import AadhaarUploader from '../AadhaarUploader';
import DrivingLicenceUploader from '../DrivingLicenceUploader';
import {savedSession} from '../api';
import SmartPrintToolbar from '../smartPrint/SmartPrintToolbar';
import {listKey} from '../smartPrint/smartPrintModel';
import {siteDisplayName} from '../siteNames';
import {mountTrialPreview,type PrepareJoining} from './mount';
import {fetchTrialTrainer} from './telegramSend';
import type {TrialChecklistDocuments} from '../trialHandoff';
import {OVERVIEW_COLUMNS} from './views';
import CandidateGate from '../CandidateGate';

type Workflow = ReturnType<typeof mountTrialPreview>;
/* All candidates' Print/Export (owner, 15 Dec 2026): the list is drawn in a shadow root, which the workspace's
 * Smart Print never sees, so its toolbar is slotted into the list's head from here. */
const OVERVIEW_TITLE = 'Vehicle trial forms – All candidates';
const OVERVIEW_LIST = listKey(OVERVIEW_TITLE, OVERVIEW_COLUMNS);
/* The Approvals tab gets the same columns (owner, 15 Dec 2026: "add the same download to the Approvals tab too"). */
const APPROVALS_TITLE = 'Vehicle trial forms – Approvals';
const APPROVALS_LIST = listKey(APPROVALS_TITLE, OVERVIEW_COLUMNS);
/* And Part 2 · Driver Trainer (owner, 15 Dec 2026: "add the same download to Part 2 Driver Trainer tab"). */
const TRAINER_TITLE = 'Vehicle trial forms – Part 2 Driver Trainer';
const TRAINER_LIST = listKey(TRAINER_TITLE, OVERVIEW_COLUMNS);
/* And Part 1 · Site HR (owner, 15 Dec 2026: "add the same download to Part 1 Site HR tab"): every form submitted at the site. */
const SITE_HR_TITLE = 'Vehicle trial forms – Part 1 Site HR';
const SITE_HR_LIST = listKey(SITE_HR_TITLE, OVERVIEW_COLUMNS);

export default function TrialWorkflowPreview({owner,legacyOwner,name,site,region,group,company,department,designation='',onCleared}: {
  owner: string; legacyOwner?: string; name: string; site: string; region: string; group: string; company: string; department: string; designation?:string; onCleared?: (rows:Parameters<PrepareJoining>[0],documents:TrialChecklistDocuments)=>ReturnType<PrepareJoining>;
}) {
  const host=useRef<HTMLDivElement>(null);
  const [workflow,setWorkflow] = useState<Workflow | null>(null);
  const [disabled,setDisabled] = useState(false);
  const [uploadVersion,setUploadVersion] = useState(0);
  const [uploadMenu,setUploadMenu] = useState<'root'|'aadhaar'|'front'|'back'|'complete'>();
  const [aadhaarFile,setAadhaarFile] = useState<File>();
  const [licenceFront,setLicenceFront] = useState<File>();
  const checklistDocuments=useRef<TrialChecklistDocuments>({});
  checklistDocuments.current={aadhaar:aadhaarFile,drivingLicence:licenceFront};
  const signerName=name||savedSession()?.profile?.name||savedSession()?.profile?.username||'';
  const cleared=useRef(onCleared);
  cleared.current=onCleared;
  useEffect(()=>{
    const node=host.current;
    if (!node) return;
    const mounted = mountTrialPreview(node.shadowRoot||node.attachShadow({mode:'open'}),{owner,legacyOwner,name:signerName,site,region,group,company,department,designation},{
      reset: () => {setUploadVersion(version => version + 1);setAadhaarFile(undefined);setLicenceFront(undefined);},
      setDisabled,
      documents:()=>checklistDocuments.current,
    },onCleared?async rows=>cleared.current?.(rows,checklistDocuments.current):undefined);
    setDisabled(Boolean(savedSession()?.grant));
    setWorkflow(mounted);
    let active=true;
    const refreshTrainer=()=>{
      if(!savedSession()?.grant)return;
      void fetchTrialTrainer({site,region,group,company,department})
        .then(trainer=>{if(active){mounted.setTrainer(trainer.name,trainer.reason);mounted.setTrainers(trainer.trainers||[]);mounted.setRoles(trainer.roles,trainer.overview,trainer.canStartJoining);}})
        .catch(error=>{if(active){mounted.setTrainer('',error instanceof Error?error.message:'Could not load the Driver Trainer hierarchy.');mounted.setRoles([]);}});
    };
    window.addEventListener('focus',refreshTrainer);
    if(savedSession()?.grant){
      void fetchTrialTrainer({site,region,group,company,department})
        .then(trainer=>{if(active){mounted.setTrainer(trainer.name,trainer.reason);mounted.setTrainers(trainer.trainers||[]);mounted.setRoles(trainer.roles,trainer.overview,trainer.canStartJoining);}})
        .catch(error=>{if(active){mounted.setTrainer('',error instanceof Error?error.message:'Could not load the Driver Trainer hierarchy.');mounted.setRoles([]);}});
    } else mounted.setTrainer(signerName);
    return ()=>{active=false;window.removeEventListener('focus',refreshTrainer);mounted.dispose();};
  },[owner,legacyOwner,signerName,site,region,group,company,department]);
  useEffect(()=>{
    const preview=host.current?.shadowRoot;
    if(!preview)return;
    const vehicle=({'Loader Operator':'Loader','Dumper Operator':'Dumper/Tipper','Grader Operator':'Grader','Excavator Operator':'Excavator','Drill Operator':'Other'} as Record<string,string>)[designation];
    preview.querySelectorAll<HTMLInputElement>('input[name="f_vehicle"]').forEach(input=>{input.checked=input.value===vehicle;});
    const other=preview.querySelector<HTMLInputElement>('#f_vother');
    if(other){other.hidden=vehicle!=='Other';other.value=vehicle==='Other'?'Drill':'';}
  },[designation,workflow]);
  /* A rejected candidate waits 3 months, then needs the Directors' OTP (owner, 30 Dec 2026): the gate sits under Part 1's
     Aadhaar box. The box is in the shadow root and is also filled from the uploaded card, so it is read, not listened to. */
  const [gateAadhaar,setGateAadhaar] = useState('');
  const [gateName,setGateName] = useState('');
  useEffect(()=>{
    const read=()=>{const root=host.current?.shadowRoot;setGateAadhaar(root?.querySelector<HTMLInputElement>('#f_aadhaar')?.value||'');setGateName(root?.querySelector<HTMLInputElement>('#f_name')?.value||'');};
    const timer=setInterval(read,700);read();
    return ()=>clearInterval(timer);
  },[workflow]);
  return <div ref={host} aria-label="Trial workflow local preview">
    {workflow && <div slot="candidate-gate"><CandidateGate grant={savedSession()?.grant||''} aadhaar={gateAadhaar} name={gateName} site={site} formKind="trial" onState={state=>workflow.setCandidateGate(gateAadhaar.replace(/\D/g,''),state)}/></div>}
    {workflow && <div slot="overview-export" className="trial-overview-export">
      <SmartPrintToolbar title={OVERVIEW_TITLE} subtitle={site?siteDisplayName(site):''} list={OVERVIEW_LIST} columns={OVERVIEW_COLUMNS}
        read={()=>({columns:OVERVIEW_COLUMNS,rows:workflow.overviewRows()})}/>
    </div>}
    {workflow && <div slot="approvals-export" className="trial-overview-export">
      <SmartPrintToolbar title={APPROVALS_TITLE} subtitle={site?siteDisplayName(site):''} list={APPROVALS_LIST} columns={OVERVIEW_COLUMNS}
        read={()=>({columns:OVERVIEW_COLUMNS,rows:workflow.approvalRows()})}/>
    </div>}
    {workflow && <div slot="trainer-export" className="trial-overview-export">
      <SmartPrintToolbar title={TRAINER_TITLE} subtitle={site?siteDisplayName(site):''} list={TRAINER_LIST} columns={OVERVIEW_COLUMNS}
        read={()=>({columns:OVERVIEW_COLUMNS,rows:workflow.trainerRows()})}/>
    </div>}
    {workflow && <div slot="hr-export" className="trial-overview-export">
      <SmartPrintToolbar title={SITE_HR_TITLE} subtitle={site?siteDisplayName(site):''} list={SITE_HR_LIST} columns={OVERVIEW_COLUMNS}
        read={()=>({columns:OVERVIEW_COLUMNS,rows:workflow.siteHrRows()})}/>
    </div>}
    {workflow && <div slot="aadhaar-upload" className="trial-document-uploads">
      <div className="trial-document-menu">
        <button disabled={disabled} type="button" className="employee-import" aria-expanded={Boolean(uploadMenu)} onClick={()=>setUploadMenu(menu=>menu?undefined:'root')}><Upload/>Upload A/D</button>
        {uploadMenu==='root'&&<div className="aadhaar-source-menu trial-document-options">
          <button type="button" onClick={()=>setUploadMenu('aadhaar')}>Upload Aadhaar Image</button>
          <button type="button" onClick={()=>setUploadMenu('front')}>Upload Front Driving License Image</button>
          <button type="button" onClick={()=>setUploadMenu('back')}>Upload Back Driving License Image</button>
          <button type="button" onClick={()=>setUploadMenu('complete')}>Upload Complete Driving License</button>
        </div>}
      </div>
      <AadhaarUploader key={uploadVersion} disabled={disabled} onBusy={workflow.setAadhaarBusy} photo={aadhaarFile} onPhoto={setAadhaarFile}
        fillDetails={workflow.fillAadhaarDetails} showScanInstructions={false}
        primaryButtonLabel="Upload Aadhar Image" combineSides hideSecond hidePrimary openMenu={uploadMenu==='aadhaar'} onMenuChange={open=>!open&&setUploadMenu(undefined)}/>
      <DrivingLicenceUploader key={'dl-'+uploadVersion} disabled={disabled} onBusy={workflow.setDrivingLicenceBusy} onFront={setLicenceFront} allowComplete
        onReady={workflow.setDrivingLicenceReady} onDetails={workflow.fillDrivingLicenceDetails} hideLaunchers openMenu={uploadMenu==='front'||uploadMenu==='back'||uploadMenu==='complete'?uploadMenu:undefined} onMenuChange={menu=>!menu&&setUploadMenu(undefined)}/>
    </div>}
  </div>;
}
