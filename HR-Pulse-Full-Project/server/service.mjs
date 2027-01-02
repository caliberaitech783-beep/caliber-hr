import {resolveLegacyJoiningCompany} from './joining-company.mjs';
import {leaveHandoverRoster,requestEmployeeLookups,registerRequestEmployee,registerEmployeeKinds} from './request-employees.mjs';
const registerRequestKinds=['leaveRequests','outDutyRequests'];
import {managementModules} from './management-modules.mjs';
import {createTelegram,telegramLeaveFlow,odSiteFlow,telegramSteps,queueTelegram,leaveMessage,employeeActor,queueLeaveStep,leaveBot} from './telegram.mjs';
import {leaveOtpMessage,LEAVE_OTP_MINUTES,LEAVE_OTP_ATTEMPTS} from './leave-request-bot.mjs';
import {beforeNewOtp,beforeOtpCheck,wrongSoFar} from './otp-limits.mjs';
import {odApprovalWorkflow} from './out-duty.mjs';
import {createTransferFlows,transferWorkflow,applyTransfer,followTransferLines} from './employee-transfer-flow.mjs';
import {createAssets} from './assets.mjs';
import {payroll} from './payroll.mjs';
import {lpcSalary} from './lpc-salary.mjs';
import {createLpcConvert} from './lpc-convert.mjs';
import {createSheetPayslips} from './sheet-payslips.mjs';
import {createAttendance} from './attendance.mjs';
import {officeStaffHierarchy} from './office-staff-routing.mjs';
import {createHierarchies,employeeHierarchy,approvalSteps,nextApproval,isDriverOperator,joiningSiteReference} from './joining-hierarchy.mjs';
import {createHolidayDocuments,holidayAliases} from './holiday-documents.mjs';
import {createEmployeeDocuments} from './employee-documents.mjs';
import {createEmployeeMasterRegister,isEmployeeEntry,joinedMatches,bankLockProblem} from './employee-master-register.mjs';
import {createEmployeeScans} from './person-scans.mjs';
import {createWorkingHoursImport} from './working-hours-import.mjs';
import {createEmployeeMasterUpdate} from './employee-master-update.mjs';
import {createBiometricExceptions} from './biometric-exceptions.mjs';
import {createMessMaster,loadMessMaster} from './mess-master.mjs';
import {createPaidTraining} from './paid-training.mjs';
import {createCompliance} from './compliance.mjs';
import {createTalentPool} from './talent-pool.mjs';
import {createCandidateBlock} from './candidate-block.mjs';
import {assertCandidateFree,noteCandidateRejection,rejectKindOf,officeAadhaar,dayText} from './candidate-block-rules.mjs';
import {createRecruitment} from './recruitment.mjs';
import {createTasks} from './tasks.mjs';
import {createAuditTrail,auditViewer} from './audit-trail.mjs';
import {createUserAccess,canManage as userAccessManager} from './user-access.mjs';
import {createSalaryHeads} from './salary-heads.mjs';
import {createCompOff} from './comp-off.mjs';
import {createLoans} from './loans.mjs';
import {createGratuity} from './gratuity.mjs';
import {createLetters} from './letters.mjs';
import {createProbation} from './probation.mjs';
import {createSeparations} from './separation.mjs';
import {createLoanFlows} from './loan-flow.mjs';
import {createLoanImport} from './loans-import.mjs';
import {createSalaryHold} from './salary-hold.mjs';
import {createFinalRosterView} from './final-roster-view.mjs';
import {createPulseSalary} from './pulse-salary.mjs';
import {createPulsePayroll} from './pulse-payroll.mjs';
import {createSalaryIncrements} from './salary-increments.mjs';
import {createWorkingNow} from './working-now.mjs';
import {createBiometricLive} from './biometric-live.mjs';
import {createEsslPunches} from './essl-punches.mjs';
import {createDashboard} from './dashboard.mjs';
import {importOutDuty} from './od-import.mjs';
import {importApprovedLeave} from './approved-leave-import.mjs';
import {cancelApprovedLeave} from './leave-cancel.mjs';
import {employeeNumber,otherPersonWithNumber,holderLine,formsWithCode,onlyClosedForms,codeTakenMessage,ownUnsentDraft} from './employee-number.mjs';
import {createMisEmployeeSync} from './mis-employee-sync.mjs';
import {createMisSiteMove} from './mis-site-move.mjs';
import {createTripBatchBot} from './trip-batch-bot.mjs';
import {createMisTripCardDays} from './mis-trip-card-days.mjs';
import {createMisBiometricPunches} from './mis-biometric-punches.mjs';
import {createMisSalaryDetails} from './mis-salary-details.mjs';
import {createMisLoans} from './mis-loan-dues.mjs';
import {createMisLeaveOd} from './mis-leave-od.mjs';
import {createMisDeputations} from './mis-deputations.mjs';
import {createReportingManagers} from './reporting-managers.mjs';
import {createTransferOptions} from './transfer-options.mjs';
import {validateTrialJoining,verifiedTrial} from './trial-joining.mjs';
import {reserveEmployeeCode} from './employee-code.mjs';
import {checkTrialEmployeeId} from './trial-employee-id.mjs';
import {joiningReader,joiningEditor,formLocations,mayReadTrial} from './submitted-forms.mjs';
import {requireTrialRole,trialSite} from './trial-access.mjs';
import {isProjectManager,PM_EMPLOYEE_WRITE_ERROR} from './pm-access.mjs';
import {joiningFieldLabel, missingJoiningField, secondBankProblem, requiredEmployeeDetail, siteProjectMismatch, underageBirthDate} from './joining-required.mjs';
import {DEFAULT_WORKING_HOURS,WORKING_HOURS_FIELD,loadWorkingHours,normalizeWorkingHours,workingHoursProblem} from './working-hours.mjs';
import {importWithDrafts,resolveImportReferences,scheduleImportDraftRepair} from './import-drafts.mjs';
import {createDeletion} from './deletion.mjs';
import {deleteOnlyHere} from './employee-delete-rules.mjs';
import {balance,checkLeave,employeeLeaveKinds,leaveApprovalSteps} from './leave.mjs';
import {attachProgress,stepLabel} from './request-progress.mjs';
import {leaveCounts} from './leave-counts.mjs';
import {gatePassWorkflow} from './gate-pass.mjs';
import {nextRequestCode} from './request-number.mjs';
import { randomUUID,randomInt,createHash } from 'node:crypto';
import { complianceKinds, modules, grantedMenus, canRead, canWrite, validate, selfOnly } from './modules.mjs';
import {assignedSites,siteIds,scopeSql} from './scope.mjs';
import {createTelegramNotifier} from './telegram-notifications.mjs';
import {initiatedSteps} from './site-staff-routing.mjs';
import {ADDITION_BOT,queueAdditionStep,parseAdditionCallback,additionActor,additionMarkup,rejectChoiceMarkup} from './employee-addition-bot.mjs';
import {webhookSecretValid,botSecret,botToken,cmllHrEnabled,notSender,telegramUsers,additionBot,closeTelegramMessages} from './telegram.mjs';
import {employeeTrackSteps,missingTrackApprovers,otpEnterers,isEmployeeTrack,queueTrackStep,trackOtpMessage,trackMarkup,EMPLOYEE_TRACK_BOT,otpKeyPrefix,otpReplacedNote,otpClosedNote,alreadyDecided,GROUP_OTP_MAX,parseGroupOtpCallback,groupOtpKeyPrefix,groupOtpMarkup,trackGroupOtpMessage,groupOtpReplacedNote,groupOtpFinishedNote} from './employee-track.mjs';
import {odDeliveryBot,queueOdStep,odMessage,parseOdCallback} from './od-telegram.mjs';
import {requestSiteFilterSql} from './request-site-filter.mjs';
import {normalizeSearchText,smartSearchSql} from './smart-search.mjs';
export function problem(message,status=400) { return Object.assign(new Error(message),{status}); }
const uuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || '');
const employeeDetailFields={
  'Full Name *':'name','Mobile *':'mobile','Candidate E-mail *':'email','Date of Birth':'dateOfBirth',
  'Joining Date *':'joiningDate','Employment Type':'category','Department *':'departmentId',
  'Designation *':'designationId',Grade:'gradeId','Shift *':'shiftId',
};
const employeeCategories=new Map([['fixed-term','Contract'],['fixed term','Contract'],['temporary','Contract'],...modules.employees.fields.find(field=>field.key==='category').options.map(value=>[value.toLowerCase(),value])]);
const lockedEmployeeDetails=new Set(['Employee Code','Site *','Status','Employment Status']);
export function createService(pool,{telegram=createTelegramNotifier(),closeMessages=closeTelegramMessages}={}) {
  const employeeDocuments=createEmployeeDocuments(pool);
  /* Approval lists. `mine` keeps only requests the user submitted or must approve; every list stays inside the
     user's Pulse sites. `filter` and `limit` are fixed strings and numbers from this file, never user input. */
  /* The details of a joining record, as Update Existing Employee and Resubmit change them: checked, then written with the
     core fields they carry (name, mobile, department…). */
  async function checkEmployeeDetails(officeData){
    if(!officeData||typeof officeData!=='object'||Array.isArray(officeData))throw problem('Employee details are required');
    if(Object.hasOwn(officeData,WORKING_HOURS_FIELD)){const hours=officeData[WORKING_HOURS_FIELD],allowed=await loadWorkingHours(pool);if(typeof hours==='string'&&workingHoursProblem(hours,allowed))throw problem(workingHoursProblem(hours,allowed));if(typeof hours==='string')officeData={...officeData,[WORKING_HOURS_FIELD]:normalizeWorkingHours(hours,allowed)};}
    const changes=Object.entries(officeData);
    if(!changes.length||changes.length>250||changes.some(([key,value])=>key.length>150||typeof value!=='string'||value.length>4000))throw problem('Invalid employee details');
    if(officeData['New Account No']?.trim()&&!/^[0-9]{1,18}$/.test(officeData['New Account No'].trim()))throw problem('New Account No must contain up to 18 digits.');
    const missing=changes.find(([key,value])=>requiredEmployeeDetail(key)&&!value.trim());
    if(missing)throw problem(missing[0].replace(/\s*\*$/,'')+' is required');
    if(changes.some(([key])=>lockedEmployeeDetails.has(key)))throw problem('Use Employee Transfer for posting site changes. Employee code and status cannot be edited here.');
    return officeData;
  }
  async function writeEmployeeDetails(db,profile,record,officeData,action,{bankChange=false}={}){
    const id=record.id;
    // Bank accounts (30 Dec 2026): the bank of an employee is changed only under Bank accounts, which says bankChange.
    if(!bankChange&&['ACTIVE','APPROVED','INACTIVE'].includes(record.status)){
      const office=record.data.officeData??{};
      const before={bankName:office['Bank Name'],ifscCode:office['IFSC Code'],branch:office['Branch Name'],accountNo:String(office['New Account No']??'').trim()||office['Bank Account No']};
      const lock=bankLockProblem(before,{bankName:officeData['Bank Name'],ifscCode:officeData['IFSC Code'],branch:officeData['Branch Name'],accountNo:officeData['New Account No']});
      if(lock)throw problem(lock,409);
    }
    const savedAccount=String(record.data.officeData?.['Bank Account No']??'').trim();
    if(savedAccount&&Object.hasOwn(officeData,'Bank Account No')&&officeData['Bank Account No'].trim()!==savedAccount)throw problem('Bank account number is locked after it is saved.');
    if(Object.hasOwn(officeData,'Site / Project')){const mismatch=siteProjectMismatch({...record.data.officeData,...officeData});if(mismatch)throw problem(mismatch);}
    const coreChanges={};
    for(const [header,value] of Object.entries(officeData)){
      if(!Object.hasOwn(employeeDetailFields,header))continue;
      const field=employeeDetailFields[header];
      coreChanges[field]=field==='category'?(employeeCategories.get(value.trim().toLowerCase())??value):value;
    }
    const hasReferenceChanges=Object.keys(coreChanges).some(key=>key.endsWith('Id'));
    const resolved=hasReferenceChanges?await resolveImportReferences(db,'employees',coreChanges):coreChanges;
    const data={...record.data,officeData:{...record.data.officeData,...officeData}};
    if(Object.keys(resolved).length){
      const validated=validate('employees',{...record.data,code:record.code,name:record.name,...resolved});
      for(const key of Object.keys(resolved))data[key]=validated[key];
      if(hasReferenceChanges)await references(db,'employees',data,id);
    }
    const saved=(await db.query('UPDATE hr_records SET name=$1,data=$2,version=version+1,updated_by=$3,updated_at=now() WHERE id=$4 RETURNING *',[data.name??record.name,data,profile.actor,id])).rows[0];
    await audit(db,profile.actor,action,'employees',id,{code:record.code,fields:Object.keys(officeData)});
    return saved;
  }

  /* Employee Master's Edit and Update from Excel on a line listed with a joined employee (owner, 17 Dec 2026, "Option 1":
     JOINED_WRITES in employee-master-register.mjs). Saved exactly as Update Existing Employee saves it, inside the caller's
     transaction. A designation or reporting manager set by an Employee Transfer (designationTitle, reportingManagerName)
     comes before the form's own in every list, so it takes the new value too. */
  /* extra (owner, 18 Dec 2026: "make everything editable in employee master"), what Update Existing Employee itself never
     changes: {siteCode} moves the form to another site at once, kept as an approved Employee Transfer marked "Employee
     Master edit" (no approval route, nobody is told); {status:'LEFT'|'ACTIVE'} closes the form or opens it again;
     {leavingDate}. Each is audited. */
  async function writeJoinedFromMaster(db,profile,id,version,officeData,extra={}){
    authorize(profile,'employees',true);
    const details=Object.keys(officeData??{}).length>0;
    if(details)officeData=await checkEmployeeDetails(officeData);
    const record=(await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind='employees' FOR UPDATE",[id])).rows[0];
    if(!record)throw problem('The joining form of this employee was not found.',404);
    await locationAccess(db,profile,'employees',record.data,id);
    // A closed (LEFT) form takes only its leaving date, or everything once it is opened again in the same save.
    const reopened=record.status==='INACTIVE'&&extra.status==='ACTIVE',dateOnly=record.status==='INACTIVE'&&!details&&!extra.siteCode&&extra.status===undefined;
    if(record.status!=='ACTIVE'&&!reopened&&!dateOnly)throw problem(`The joining form of ${record.name} is ${record.status==='INACTIVE'?'closed (LEFT)':record.status}: only an active employee's joining form can be changed.`,409);
    if(record.version!==Number(version))throw problem('The joining form of this employee changed. Close and reopen it before saving.',409);
    let saved=record;
    if(details){
      saved=await writeEmployeeDetails(db,profile,record,officeData,'UPDATE',{bankChange:extra.bankChange===true});
      const titles={};
      if(Object.hasOwn(officeData,'Designation *')&&String(saved.data.designationTitle??'').trim())titles.designationTitle=officeData['Designation *'];
      if(Object.hasOwn(officeData,'Reporting To')&&String(saved.data.reportingManagerName??'').trim())titles.reportingManagerName=officeData['Reporting To'];
      if(Object.keys(titles).length)await db.query('UPDATE hr_records SET data=data||$2::jsonb WHERE id=$1',[id,JSON.stringify(titles)]);
    }
    const patch={},detail={code:record.code,source:'Employee Master',fields:[]},today=new Date(Date.now()+19800000).toISOString().slice(0,10);
    let status=saved.status;
    if(extra.siteCode){
      const site=(await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND code=$1 AND status='ACTIVE'",[extra.siteCode])).rows[0];
      const allowed=await siteIds(db,profile);
      if(!site||(allowed!==null&&!allowed.includes(site.id)))throw problem('The selected site is outside your access or is inactive.',403);
      const fromId=String(saved.data.siteId??'');
      if(fromId!==site.id){
        const from=fromId?(await db.query("SELECT name FROM hr_records WHERE kind='sites' AND id::text=$1",[fromId])).rows[0]?.name??'':'';
        // The move as an approved transfer, so HR's list of transfers and the trip card reports know of it.
        const code=await nextRequestCode(db,'employeeTransfers','',{employeeId:String(id),empCode:record.code,transferDate:today}),transferId=randomUUID(),reason='Site changed in Employee Master › Edit';
        await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employeeTransfers',$2,$3,$4,'APPROVED',$5,$5)",
          [transferId,code,reason,{code,name:reason,employeeId:String(id),registerId:'',empCode:record.code,employeeName:saved.name,transferDate:today,fromSiteId:fromId,toSiteId:site.id,source:'Employee Master edit',requestedBy:profile.actor},profile.actor]);
        Object.assign(patch,{siteId:site.id,transferredFromSiteId:fromId,lastTransferId:transferId,lastTransferDate:today});
        Object.assign(detail,{site:{from,to:site.name,transfer:code}});detail.fields.push('site');
      }
    }
    if(extra.status==='LEFT'&&status!=='INACTIVE'){status='INACTIVE';detail.status={from:saved.status,to:'LEFT'};detail.fields.push('status');}
    if(extra.status==='ACTIVE'&&status==='INACTIVE'){status='ACTIVE';detail.status={from:'LEFT',to:'ACTIVE'};detail.fields.push('status');if(extra.leavingDate===undefined&&String(saved.data.leavingDate??''))extra={...extra,leavingDate:''};}
    if(extra.leavingDate!==undefined&&extra.leavingDate!==String(saved.data.leavingDate??'')){
      if(extra.leavingDate&&!/^\d{4}-\d{2}-\d{2}$/.test(extra.leavingDate))throw problem('Leaving date must be a date.');
      patch.leavingDate=extra.leavingDate;detail.leavingDate={from:String(saved.data.leavingDate??''),to:extra.leavingDate};detail.fields.push('leavingDate');
    }
    if(!detail.fields.length)return saved;
    saved=(await db.query('UPDATE hr_records SET data=data||$2::jsonb,status=$3,version=version+1,updated_by=$4,updated_at=now() WHERE id=$1 RETURNING *',[id,JSON.stringify(patch),status,profile.actor])).rows[0];
    await audit(db,profile.actor,'UPDATE','employees',id,detail);
    return saved;
  }

  /* Owner, 29 Dec 2026: a waiting transfer follows its site's current line. A line nobody saved is made of Trial
     Hierarchy and Rectification OTP, which change without the transfer screen, so the inbox brings the waiting
     transfers in line before it is read, at most once in 30 seconds a server. A failure never hides the inbox. */
  let transferLinesAt=0;
  const followLines=async()=>{
    if(Date.now()-transferLinesAt<30000)return;
    transferLinesAt=Date.now();
    try{await followTransferLines(pool);}catch(error){transferLinesAt=0;console.error('transfer_lines_follow_failed',error?.message||error);}
  };
  const approvalRows=async(profile,{mine,filter='',limit,locations})=>{
    if(!locations&&!grantedMenus(profile).has('Approval Management'))throw problem('Approval Management permission required',403);
    await followLines();
    const sites=locations?locations.ids:await siteIds(pool,profile),params=mine?[profile.actor,sites]:[sites];
    const where=[mine?'(a.approvers ? $1 OR a.requested_by=$1)':'',filter,locations?"r.status<>'DRAFT'":'',scopeSql('r',mine?'$2':'$1')].filter(Boolean).join(' AND ');
    return (await pool.query("SELECT a.*,r.kind,a.record_snapshot->>'code' AS code,a.record_snapshot->>'name' AS name,a.record_snapshot->'data' AS data,(a.record_snapshot ? 'telegramFlow') AS telegram_flow,COALESCE(a.record_snapshot->'data'->'officeData'->>'Designation *',a.record_snapshot->'data'->>'designationTitle',(SELECT d.name FROM hr_records d WHERE d.kind='designations' AND d.id::text=a.record_snapshot->'data'->>'designationId')) AS designation FROM hr_approvals a JOIN hr_records r ON r.id=a.record_id WHERE "+where+" ORDER BY a.created_at DESC"+(locations||limit===null?"":" LIMIT "+Number(limit)),params)).rows;
  };
  const audit = (db,actor,action,kind,id,detail={}) => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)',[actor,action,kind,id,detail]);
  async function transaction(fn) {
    const afterCommit=[];
    const db=await pool.connect();
    try { await db.query('BEGIN'); const result=await fn(db,effect=>afterCommit.push(effect)); await db.query('COMMIT');for(const effect of afterCommit)try{await effect();}catch(error){console.error('Post-commit notification failed',error instanceof Error?error.message:error);}return result; }
    catch(error) { await db.query('ROLLBACK'); throw error; }
    finally { db.release(); }
  }
  /* Security audit, 8 Dec 2026, finding 8: an employee login (selfOnly) changes and submits only the requests it raised
     itself. Before this, only the site was checked, so a colleague's draft or rejected request could be changed and sent. */
  const lettersSent=new Map();
  const selfRequestKinds=['leaveRequests','outDutyRequests','gatePasses'];
  function ownRequest(profile,kind,record){
    if(kind==='employees'&&record.status==='DRAFT'&&record.created_by!==profile.actor)throw problem('Only the creator can change this draft.',403);
    if(kind==='employees'&&record.status==='REJECTED')throw problem('Use Employee Verify to resubmit a rejected joining form.',409);
    if(selfOnly(profile)&&selfRequestKinds.includes(kind)&&record.created_by!==profile.actor)throw problem('You can change only the requests you raised yourself',403);
  }
  /* Security audit, 8 Dec 2026, finding 4: the Leave menu lets an employee login read the employees list (the request forms
     need a name), and the list gave every colleague's whole record: Aadhaar, PAN, bank account and salary. An employee login
     now reads only its own employee line, with only the plain fields of the form, and only its own leave, OD and gate pass
     requests: the ones it raised, and the ones HR raised for it. Its own line is found the way a new request finds it
     (save, below): the Pulse name or the mapped Pulse username, and one Employee Master line of that name. */
  const ownLineSql=(alias,name,login)=>`((${name}<>'' AND lower(trim(${alias}.name))=lower(trim(${name}))) OR (${login}<>'' AND lower(trim(COALESCE(${alias}.data->>'actor','')))=lower(trim(${login}))))`;
  const selfLogin=profile=>String(profile.actor||profile.login||profile.username||'');
  async function ownEmployeeIds(profile){
    const scope=await siteIds(pool,profile),name=String(profile.name||'');
    const own=(await pool.query("SELECT r.id::text AS id FROM hr_records r WHERE r.kind='employees' AND "+ownLineSql('r','$1','$2')+" AND "+scopeSql('r','$3'),[name,selfLogin(profile),scope])).rows.map(row=>row.id);
    if(!own.length&&name.trim()){
      const lines=(await pool.query("SELECT id::text AS id FROM hr_employee_master_register WHERE hr_employee_register_visible(site_code,name,data) AND ($1::uuid[] IS NULL OR site_id=ANY($1)) AND lower(btrim(name))=lower(btrim($2)) LIMIT 2",[scope,name])).rows;
      if(lines.length===1)own.push(lines[0].id);
    }
    return own;
  }
  const employeeFormKeys=new Set(modules.employees.fields.map(field=>field.key));
  function authorize(profile,kind,write=false) {
    if (!modules[kind]) throw problem('Module not found',404);
    if (write&&kind==='employees'&&isProjectManager(profile)) throw problem(PM_EMPLOYEE_WRITE_ERROR,403);
    if (!(write?canWrite:canRead)(profile,kind)) throw problem('Your Pulse HR permissions do not allow this operation',403);
  }
  /* The employee of a transfer: an HR-joined employee (uuid) or an Employee Master register line ("reg:<uuid>", owner 23 Nov 2026).
     From location, employee ID and name always come from that record, never from the form. */
  async function transferEmployee(db,input,existing){
    const picked=String(input.employeeId||'');let employeeId=picked,registerId=String(input.registerId||''),site='',empCode='',employeeName='';
    if(picked.startsWith('reg:')){registerId=picked.slice(4);employeeId='';}
    if(employeeId){
      if(!uuid(employeeId))throw problem('Employee: choose an existing record');
      const e=(await db.query("SELECT code,name,data->>'siteId' AS site FROM hr_records WHERE id=$1 AND kind='employees'",[employeeId])).rows[0];
      site=e?.site||'';empCode=e?.code||'';employeeName=e?.name||'';registerId='';
    }else if(registerId){
      if(!uuid(registerId))throw problem('Employee: choose an existing record');
      const r=(await db.query("SELECT site_id::text AS site,name,data->>'employeeId' AS code FROM hr_employee_master_register WHERE id=$1",[registerId])).rows[0];
      if(!r)throw problem('This employee is no longer in Employee Master',404);
      site=r.site||'';empCode=r.code||'';employeeName=r.name||'';
    }
    const next={...input,employeeId,registerId,empCode,employeeName,fromSiteId:site||input.fromSiteId};
    return {...next,code:await nextRequestCode(db,'employeeTransfers',existing?.code,next)};
  }
  async function locationAccess(db,profile,kind,data,id){
    const ids=await siteIds(db,profile);if(ids===null)return;
    let site=data.siteId;
    if(kind==='holidays'&&site&&!ids.includes(site))site=(await db.query("SELECT id FROM hr_records WHERE kind='sites' AND (code=$1 OR name=$1)",[site])).rows.find(r=>ids.includes(r.id))?.id;
    if(kind==='sites')site=id;
    if(kind==='employeeTransfers'&&!data.employeeId)site=data.fromSiteId;
    else if(['assetEmployees','assetAllocationLog','assetExitClearances','employeeTransfers','outDutyRequests','gatePasses'].includes(kind)||employeeLeaveKinds.includes(kind))site=(await db.query("SELECT data->>'siteId' AS site FROM hr_records WHERE id=$1 AND kind='employees'",[data.employeeId])).rows[0]?.site;
    if(!Object.hasOwn(managementModules,kind)&&![...complianceKinds,'calendarEvents','assetEmployees','assetAllocationLog','assetExitClearances','assets','employees','sites','shifts','holidays','leaveBlocks','leaveRequests','leaveAllocations','leaveEncashments','employeeTransfers','outDutyRequests','gatePasses'].includes(kind))throw problem('Global master changes require an account without a site restriction',403);
    if(!site&&registerEmployeeKinds.includes(kind))site=(await registerRequestEmployee(db,data.employeeId))?.data.siteId;
    if(!ids.includes(site))throw problem('This record is outside your assigned Pulse site',403);
  }
  async function references(db,kind,data,id) {
    const linked={};
    for (const field of modules[kind].fields.filter(x=>x.type==='reference')) {
      if (!data[field.key]) continue;
      if (!uuid(data[field.key])) throw problem(`${field.label}: choose an existing record`);
      if (data[field.key]===id) throw problem('A record cannot refer to itself');
      const found=await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind=$2 AND status IN ('ACTIVE','APPROVED')"+(kind==='leaveRequests'&&field.key==='employeeId'?' FOR UPDATE':field.reference==='leavePeriods'?' FOR SHARE':''),[data[field.key],field.reference]);
      if(!found.rowCount && field.key==='employeeId' && registerEmployeeKinds.includes(kind)) {
        const employee=await registerRequestEmployee(db,data.employeeId,{lock:true});
        if(employee?.status==='ACTIVE'){found.rows=[employee];found.rowCount=1;}
      }
      if (!found.rowCount) throw problem(`${field.label} is not active`);
      if(Object.hasOwn(managementModules,kind) && field.reference!=='sites' && found.rows[0].data.siteId!==data.siteId)throw problem(field.label+' must belong to the selected site');
      linked[field.key]=found.rows[0];
    }
    for(const key of ['siteId','departmentId']) if(linked[key]?.data.companyId && data.companyId && linked[key].data.companyId!==data.companyId) throw problem('Site and department must belong to the selected company');
    if (linked.shiftId?.data.siteId && data.siteId && linked.shiftId.data.siteId!==data.siteId) throw problem('Shift must belong to the selected site');
    if (linked.designationId?.data.departmentId && data.departmentId && linked.designationId.data.departmentId!==data.departmentId)throw problem('Designation must belong to the selected department');
    if (linked.designationId?.data.gradeId && data.gradeId && linked.designationId.data.gradeId!==data.gradeId)throw problem('Grade must match the selected designation');
    if (linked.employeeId && linked.policyId && linked.employeeId.data.companyId!==linked.policyId.data.companyId) throw problem('Leave policy must belong to the employee company');
    if(registerRequestKinds.includes(kind)&&linked.employeeId&&data.siteId&&data.siteId!==linked.employeeId.data.siteId)throw problem('Site must match the selected employee');
    if(registerRequestKinds.includes(kind)&&linked.employeeId&&!data.siteId)data.siteId=linked.employeeId.data.siteId;
    if(kind==='leaveAllocations'&&linked.employeeId)data.name=linked.employeeId.name;
    if(kind==='leaveRequests'&&linked.employeeId){
      const employee=linked.employeeId;
      if(data.companyId&&data.companyId!==employee.data.companyId)throw problem('Company must match the selected employee');
      data.employeeName=employee.name;
      data.companyId=employee.data.companyId||'';
    }
    await checkLeave(db,kind,data,linked,id);
    if(kind==='leaveRequests') {
      const overlap=await db.query("SELECT 1 FROM hr_records WHERE kind='leaveRequests' AND status IN ('PENDING','APPROVED') AND data->>'employeeId'=$1 AND data->>'fromDate'<=$2 AND data->>'toDate'>=$3 AND id<>$4",[data.employeeId,data.toDate,data.fromDate,id||randomUUID()]);
      if(overlap.rowCount) throw problem('Employee already has overlapping pending or approved leave',409);
      const days=data.days??((Date.parse(data.toDate)-Date.parse(data.fromDate))/86400000+1);
      const year=data.fromDate.slice(0,4);
      if(!data.periodId&&year!==data.toDate.slice(0,4))throw problem('Split leave requests across calendar years');
      const used=await db.query("SELECT COALESCE(SUM(COALESCE((data->>'days')::numeric, (data->>'toDate')::date-(data->>'fromDate')::date+1)),0) AS days FROM hr_records WHERE kind='leaveRequests' AND status IN ('PENDING','APPROVED') AND data->>'employeeId'=$1 AND data->>'policyId'=$2 AND (CASE WHEN $5='' THEN left(data->>'fromDate',4)=$3 ELSE data->>'periodId'=$5 END) AND id<>$4",[data.employeeId,data.policyId,year,id||randomUUID(),data.periodId||'']);
      if(linked.policyId&&days+Number(used.rows[0].days)>Number(linked.policyId.data.annualDays))throw problem('Leave exceeds the configured annual entitlement');
    }
  }
  async function save(db,profile,kind,input,id) {
    authorize(profile,kind,true);
    let data; let existing;
    if(id){
      if(!uuid(id))throw problem('Invalid record ID');
      existing=(await db.query('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 FOR UPDATE',[id,kind])).rows[0];
      if(!existing)throw problem('Record not found',404);
      if(existing.version!==Number(input.version))throw problem('This record changed. Reload it before saving.',409);
      if(['leaveRequests','leaveEncashments','outDutyRequests','gatePasses','employeeTransfers'].includes(kind)&&['APPROVED','CANCELLED','INACTIVE'].includes(existing.status))throw problem('Finalized requests cannot be edited',409);
      if(kind==='leaveAllocations'&&existing.data.__importDraft!=='true'&&['employeeId','leaveTypeId','periodId'].some(key=>existing.data[key]!==input[key]))throw problem('Allocation employee, type and period cannot be changed. Create another allocation instead.',409);
      if(existing.status==='PENDING')throw problem('A record awaiting approval cannot be edited',409);
      ownRequest(profile,kind,existing);
      if(selfOnly(profile)&&selfRequestKinds.includes(kind)&&input.employeeId&&input.employeeId!==existing.data.employeeId)throw problem('You can raise a request only for yourself',403);
      if(!(existing.data.__importDraft==='true'&&existing.created_by===profile.actor))await locationAccess(db,profile,kind,existing.data,id);
      /* This save writes a draft holding only the form's own fields: an approved employee would stop being ACTIVE and lose
         the joining record. Their edits go through updateEmployeeDetails. */
      if(kind==='employees'&&['ACTIVE','APPROVED'].includes(existing.status))throw problem('An approved employee is edited in Update Existing Employee. Reload the page and try again.',409);
    }
    if(existing?.data.__importDraft==='true')input=await resolveImportReferences(db,kind,input);
    if(kind==='outDutyRequests'){
      const imported=uuid(input.employeeId)?await registerRequestEmployee(db,input.employeeId):null;
      const numbered={...input,empCode:imported?.code||input.empCode};
      input={...numbered,code:await nextRequestCode(db,kind,existing?.code,numbered)};
    }
    if(kind==='gatePasses')input={...input,code:await nextRequestCode(db,kind,existing?.code,input)};
    /* A transfer always starts from the employee's current posting: From location is read from Employee Master, never typed. */
    if(kind==='employeeTransfers')input=await transferEmployee(db,input,existing);
    data=validate(kind,input);
    await locationAccess(db,profile,kind,data,id);
    await references(db,kind,data,id);
    /* One number, one person (employee-number.mjs): a new or changed employee number must not belong to someone else. */
    if(kind==='employees'&&(!existing||employeeNumber(existing.code)!==employeeNumber(data.code))){
      const other=await otherPersonWithNumber(db,{code:data.code,name:data.name,registerFilter:isEmployeeEntry,exceptRecordId:id});
      if(other)throw problem('Employee number '+data.code+' already belongs to '+holderLine(other)+'. Use the number HR Pulse gives for a new employee.',409);
    }
    /* The exact code is unique for every status: say which form holds it instead of a bare duplicate-key error. */
    if(kind==='employees'&&(!existing||existing.code!==data.code)){
      const [holder]=await formsWithCode(db,data.code,id);
      if(holder)throw problem(codeTakenMessage(data.code,holder),409);
    }
    const status=['employeeTransfers','outDutyRequests','gatePasses'].includes(kind)?'DRAFT':kind==='holidays'?'PENDING':['employees','leaveRequests','leaveEncashments','outDutyRequests'].includes(kind)?'DRAFT':'ACTIVE';
    let result;
    if(id) result=await db.query('UPDATE hr_records SET code=$1,name=$2,data=$3,status=$4,version=version+1,updated_by=$5,updated_at=now() WHERE id=$6 RETURNING *',[data.code,data.name,data,status,profile.actor,id]);
    else result=await db.query('INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7) RETURNING *',[randomUUID(),kind,data.code,data.name,data,status,profile.actor]);
    const row=result.rows[0];
    await audit(db,profile.actor,id?'UPDATE':'CREATE',kind,row.id,{code:row.code,fields:Object.keys(data)});
    if(kind==='holidays'){
      const steps=[{stage:1,label:'HR Manager — holiday approval',approvers:['vinodpinjarkar']}];
      await db.query('INSERT INTO hr_approvals(id,record_id,approvers,requested_by,record_snapshot,approval_steps) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),row.id,JSON.stringify(['vinodpinjarkar']),profile.actor,{code:row.code,name:row.name,data:row.data},JSON.stringify(steps)]);
      await audit(db,profile.actor,'SUBMIT',kind,row.id,{approver:'vinodpinjarkar',stages:1});
    }
    return row;
  }
   /* The new employee route for a site (null when the site is outside every region): Site HR from the saved hierarchy,
      the region's fixed Regional HR (or the office's HR Manager) and the Directors by OTP. */
   async function employeeTrackRoute(db,siteId,officeRoute,hierarchy,requester){
        if(!siteId)return null;
        const code=(await db.query("SELECT code FROM hr_records WHERE id::text=$1 AND kind='sites'",[String(siteId)])).rows[0]?.code;
        if(!code)return null;
        const saved=officeRoute?(await db.query("SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1",[code])).rows[0]?.data?.steps:hierarchy?.data?.steps;
        /* OB / COAL (owner, 21 Nov 2026): Site PM and Office HR must be set in Approval Master › Hierarchy. */
        const missing=missingTrackApprovers({code,steps:saved||[]});
        if(missing.length){const name=(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='sites'",[String(siteId)])).rows[0]?.name||code;
         throw problem(`Set the ${missing.join(' and ')} for ${name} in Approval Master › Hierarchy and enable it, then submit again.`,409);}
        const steps=employeeTrackSteps({code,steps:saved||[],requester});
        return steps?.length?steps:null;
   }
   /* Directors' OTP (leave and new employees): a fresh 6-digit OTP goes to the Directors of the OTP step on that workflow's bot;
      whoever enters it (otpEnterers) hears it from a Director. 15 minutes, single use, five wrong tries. */
   const otpCode=id=>'LO-'+id,otpHash=(id,otp)=>createHash('sha256').update(otpCode(id)+':'+otp).digest('hex');
   /* Owner, 5 Dec 2026: the Directors' OTP messages of a decided step lose their buttons and say the result; a Resend
      closes the older OTP messages. Telegram is called after the commit and never waited for by the request. */
   const istNow=()=>new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
   const closeOtpMessages=input=>{void Promise.resolve().then(()=>closeMessages(pool,input)).catch(error=>console.error('Closing Telegram OTP messages failed',error instanceof Error?error.message:error));};
   /* One OTP for several employees (employeeGroupOtp): its one message stays open while anyone in it still waits for it, and is
      closed once everyone in it is decided or has a newer OTP. Never waited for. */
   const groupOtpCode=ids=>'GO-'+createHash('sha256').update(ids.join(',')).digest('hex').slice(0,12).toUpperCase();
   function closeFinishedGroups(groups,note){
        void Promise.resolve().then(async()=>{
          for(const group of new Set(groups.filter(Boolean))){
            const waiting=(await pool.query("SELECT 1 FROM hr_records o JOIN hr_approvals a ON a.id::text=o.data->>'approvalId' WHERE o.kind='leaveOtps' AND o.status='PENDING' AND o.data->>'group'=$1 AND a.state='PENDING' AND a.stage=(o.data->>'stage')::int LIMIT 1",[group])).rows.length;
            if(!waiting)await closeMessages(pool,{like:groupOtpKeyPrefix(group)+'%',note});
          }
        }).catch(error=>console.error('Closing Telegram group OTP messages failed',error instanceof Error?error.message:error));
   }
   /* The Directors' OTP of one form was right: the step is approved (the last step of a new employee makes them Active). */
   async function acceptDirectorsOtp(db,{profile,approval,record,steps,old,siteName},afterCommit){
        const id=approval.id,at=new Date().toISOString();
        await db.query("UPDATE hr_records SET data=$2,status='APPROVED',updated_at=now() WHERE kind='leaveOtps' AND code=$1",[otpCode(id),{...old,status:'APPROVED',otpHash:null,approvedAt:at,enteredBy:profile.actor}]);
        const history=[...approval.history,{actor:'directors-otp',stage:approval.stage+1,decision:'APPROVED',comments:`Directors' OTP entered by ${profile.name||profile.actor} (Regional HR)${old.group?`, one OTP for ${old.groupSize} employees`:''}`,at}];
        /* New employee: the Directors' OTP is the last step, so it makes the employee Active. */
        const final=approval.stage+1>=steps.length;
        if(final)await db.query('UPDATE hr_approvals SET stage=$1,state=$2,history=$3,version=version+1,updated_at=now() WHERE id=$4',[approval.stage+1,'APPROVED',JSON.stringify(history),id]);
        else await db.query('UPDATE hr_approvals SET stage=$1,history=$2,version=version+1,updated_at=now() WHERE id=$3',[approval.stage+1,JSON.stringify(history),id]);
        if(final)await db.query("UPDATE hr_records SET status=$1,version=version+1,updated_by=$2,updated_at=now() WHERE id=$3",[record.kind==='employees'?'ACTIVE':'APPROVED',profile.actor,record.id]);
        await audit(db,profile.actor,'APPROVED',record.kind,record.id,{stage:approval.stage+1,via:'directors-otp',...(old.group?{group:old.group,groupSize:old.groupSize}:{})});
        if(!old.group)afterCommit(()=>closeOtpMessages({like:otpKeyPrefix(record.kind,id)+'%',note:otpClosedNote({approved:true,by:profile.name||profile.actor,viaOtp:true,active:final&&record.kind==='employees',at:istNow()})}));
        if(final&&record.kind==='employees')await queueTrackStep(db,queueTelegram,additionBot(),{key:id+':otp:'+approval.version,approvalId:id,record:approval.record_snapshot,siteName,steps,stage:approval.stage+1,state:'APPROVED',requestedBy:approval.requested_by,sender:profile.actor,actor:profile.name||profile.actor,decidedAt:new Date(at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})});
        return {status:'APPROVED',final,next:steps[approval.stage+1]?.label||''};
   }
   async function issueDirectorsOtp(db,{approval,record,steps,stage,requester,siteName,resend=false},afterCommit){
        const code=otpCode(approval.id),old=(await db.query("SELECT data FROM hr_records WHERE kind='leaveOtps' AND code=$1 FOR UPDATE",[code])).rows[0]?.data;
        /* one Resend a minute, and the wrong tries of this step are carried into the new OTP (otp-limits.mjs, audit finding 6) */
        const wrongTotal=beforeNewOtp(old,resend&&old?.status==='PENDING'&&old.stage===stage);   /* the first OTP of a step, sent when the step opens, is not a Resend */
        const otp=String(randomInt(100000,1000000)),expires=new Date(Date.now()+LEAVE_OTP_MINUTES*60000).toISOString(),resends=old?(old.resends||0)+1:0;
        const data={status:'PENDING',approvalId:approval.id,stage,otpHash:otpHash(approval.id,otp),expires,attempts:0,wrongTotal,requestedBy:requester.actor,requestedAt:new Date().toISOString(),resends};
        await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'leaveOtps',$1,$2,$3,'PENDING',$4,$4) ON CONFLICT(kind,code) DO UPDATE SET data=$3,name=$2,status='PENDING',updated_by=$4,updated_at=now()",[code,"Directors' OTP – "+record.code,data,requester.actor]);
        const to=steps[stage].approvers.filter(notSender(requester.actor));
        const prefix=otpKeyPrefix(record.kind,approval.id),key=prefix+resends;
        if(resends&&afterCommit)afterCommit(()=>closeOtpMessages({like:prefix+'%',except:key,note:otpReplacedNote(istNow())}));
        if(old?.group&&afterCommit)afterCommit(()=>closeFinishedGroups([old.group],otpReplacedNote(istNow())));
        if(record.kind==='employees')await queueTelegram(db,key,to,trackOtpMessage({record:approval.record_snapshot||record,siteName,otp,requestedBy:requester.name||requester.actor,minutes:LEAVE_OTP_MINUTES}),additionBot(),trackMarkup(approval.id,stage));
        else await queueTelegram(db,key,to,leaveOtpMessage({record,siteName,otp,requestedBy:requester.name||requester.actor}),leaveBot());
        await audit(db,requester.actor,record.kind==='employees'?'EMPLOYEE_OTP_REQUEST':'LEAVE_OTP_REQUEST',record.kind,record.id,{stage:stage+1,sentTo:to});
        return {status:'OTP_SENT',expires,sentTo:to};
   }
   const siteNameOf=async(db,approval,record)=>approval.record_snapshot?.telegramSiteName||(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='sites'",[String(record.data?.siteId||'')])).rows[0]?.name||'';
   async function submitRecord(db,profile,kind,id,version,afterCommit){
        const record=(await db.query('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 FOR UPDATE',[id,kind])).rows[0];
        if(!record)throw problem('Record not found',404);
        if(record.data.__importDraft==='true')throw problem('Resolve the imported draft and save it before submitting',409);
        ownRequest(profile,kind,record);
        if(record.version!==Number(version)||!['DRAFT','REJECTED'].includes(record.status))throw problem('Reload the record; only drafts or rejected records can be submitted',409);
        await locationAccess(db,profile,kind,record.data,id);
        /* A rejected candidate waits 3 months, then needs the Directors' OTP (owner, 30 Dec 2026): Submit, Resubmit, the
           Rejoining Form and the Excel import all pass here. */
        if(kind==='employees'){const place=(await db.query("SELECT name,code FROM hr_records WHERE kind='sites' AND id::text=$1",[String(record.data.siteId||'')])).rows[0];
          await assertCandidateFree(db,{aadhaar:officeAadhaar(record.data.officeData),name:record.name,siteName:place?.name,siteCode:place?.code,form:record.code,actor:profile.actor});}
        await references(db,kind,record.data,id);
        let companyId=record.data.companyId,siteId=record.data.siteId;
        let employeeDepartment='';
        if(['leaveRequests','leaveEncashments','outDutyRequests','gatePasses'].includes(kind)){const employee=(await db.query('SELECT data FROM hr_records WHERE id=$1',[record.data.employeeId])).rows[0]||(registerRequestKinds.includes(kind)?await registerRequestEmployee(db,record.data.employeeId):null);companyId=employee?.data.companyId;siteId=employee?.data.siteId;if(employee?.data.departmentId)employeeDepartment=(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='departments'",[String(employee.data.departmentId)])).rows[0]?.name||'';else employeeDepartment=employee?.data.department||'';}
        const telegramFlow=kind==='leaveRequests'?await telegramLeaveFlow(db,siteId):null,odFlow=['outDutyRequests','gatePasses'].includes(kind)?await odSiteFlow(db,siteId,kind):null,siteFlow=telegramFlow||odFlow;
        /* Site flow: only the site HR Manager raises leave / OD requests (on the employee's behalf). */
        if(kind!=='leaveRequests'&&siteFlow?.type==='site'&&siteFlow.hods&&siteFlow.hrManager&&siteFlow.hrManager!==profile.actor){const siteName=(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='sites'",[siteId||''])).rows[0]?.name||'this site';throw problem(`${kind==='outDutyRequests'?'OD':kind==='gatePasses'?'Gate pass':'Leave'} requests at ${siteName} are raised by the site HR Manager (${siteFlow.hrManager}). Please contact them to submit this request.`,403);}
        if(kind==='leaveRequests'&&!telegramFlow)throw problem('Configure and enable the site’s leave approval route in Approval Hierarchy before submitting.',409);
        /* Office staff (Nagpur office, Chandrapur HO): office HR initiates → that office's HR Manager → Directors (office-staff-routing.mjs). */
        const officeRoute=kind==='employees'?await officeStaffHierarchy(db,siteId,profile.actor):null;
        const hierarchy=officeRoute||(telegramFlow?{id:null,data:{steps:telegramSteps(telegramFlow,employeeDepartment,profile.actor)}}:kind==='outDutyRequests'?odApprovalWorkflow(odFlow,employeeDepartment):kind==='gatePasses'?gatePassWorkflow(odFlow,employeeDepartment):kind==='employeeTransfers'?await transferWorkflow(db,record.data.fromSiteId,profile.actor):['employees','leaveRequests'].includes(kind)?await employeeHierarchy(db,siteId,{optional:kind==='employees',driverOperator:kind!=='employees'||await (async()=>{const d=record.data||{};const names=[];for(const [k,kindName] of [['departmentId','departments'],['designationId','designations']])if(d[k])names.push((await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind=$2",[String(d[k]),kindName])).rows[0]?.name||'');const f=d.fields||d.officeData||{};names.push(f['Department'],f['Designation'],f['Employee Category'],d.department,d.designation,d.category);return isDriverOperator(names.filter(Boolean).join(' '));})()}):null);
        const rules=(await db.query("SELECT * FROM hr_records WHERE kind='approvalRules' AND status='ACTIVE' AND data->>'target'=$1 AND (COALESCE(data->>'companyId','')='' OR data->>'companyId'=$2) AND (COALESCE(data->>'siteId','')='' OR data->>'siteId'=$3)",[kind,companyId||'',siteId||''])).rows;
        const weight=r=>(r.data.companyId?1:0)+(r.data.siteId?2:0);rules.sort((a,b)=>weight(b)-weight(a));
        if(!hierarchy&&kind==='employeeTransfers')throw problem('Enable transfer routing and set the approvers in Approval Master › Employee Transfer before submitting',409);
        const trackSteps=kind==='employees'?await employeeTrackRoute(db,siteId,officeRoute,hierarchy,profile.actor):null;
        if(!hierarchy&&!trackSteps&&!rules.length&&(kind==='leaveRequests'||!record.data.approver))throw problem('Configure an active approval-matrix rule for this module before submitting',409);
        if(!hierarchy&&!trackSteps&&rules.length>1&&weight(rules[0])===weight(rules[1]))throw problem('Approval rules overlap. Resolve the approval matrix before submitting.',409);
        const workflow=hierarchy||(trackSteps?{id:null,data:{}}:null)||(!rules.length&&record.data.approver?{id:null,data:{approvers:record.data.approver}}:(await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind='workflows' AND status='ACTIVE'",[rules[0].data.workflowId])).rows[0]);
        if(!workflow)throw problem('The configured workflow is not active',409);
        /* New employees (owner, 21 Nov 2026): Site HR initiates → Site PM → Office HR (OB / COAL sites) → Regional HR → Directors (OTP), employee-track.mjs. */
        const steps=trackSteps?trackSteps:kind==='employees'&&hierarchy?initiatedSteps(hierarchy.data.steps,profile.actor):hierarchy?hierarchy.data.steps:kind==='leaveRequests'?leaveApprovalSteps(workflow):workflow.data.approvers.split(',').map(actor=>({stage:1,label:'Approval',approvers:[actor]}));
        const approvers=steps.flatMap(s=>s.approvers);
        if(approvers.includes(profile.actor))throw problem('The requester cannot be an approver in their own workflow. Configure another approver.',409);
        const telegramSiteName=(telegramFlow||odFlow)?(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='sites'",[siteId||''])).rows[0]?.name:null;
        const snapshot={code:record.code,name:record.name,data:{...record.data},...(telegramFlow?{telegramFlow,telegramSiteName}:{}),...(kind==='outDutyRequests'&&odFlow?{odFlow,telegramSiteName}:{})};
        for(const field of modules[kind].fields.filter(x=>x.type==='reference'))if(record.data[field.key]){
          const ref=(await db.query('SELECT code,name FROM hr_records WHERE id=$1',[record.data[field.key]])).rows[0]||(field.key==='employeeId'&&registerRequestKinds.includes(kind)?await registerRequestEmployee(db,record.data.employeeId):null);
          if(ref)snapshot.data[field.key]=`${ref.code} · ${ref.name}`;
        }
        const approvalId=randomUUID();
        await db.query('INSERT INTO hr_approvals(id,record_id,approvers,requested_by,record_snapshot,approval_steps) VALUES($1,$2,$3,$4,$5,$6)',[approvalId,id,JSON.stringify(approvers),profile.actor,snapshot,JSON.stringify(steps)]);
        if(telegramFlow)await queueLeaveStep(db,{key:approvalId+':submitted',record,steps,stage:0,siteName:telegramSiteName,sender:profile.actor});
        else if(kind==='outDutyRequests'&&odFlow)await queueOdStep(db,queueTelegram,{key:approvalId+':od:submitted',approvalId,record,steps,stage:0,siteName:telegramSiteName,sender:profile.actor,bot:odDeliveryBot(cmllHrEnabled(),leaveBot())});
        await db.query("UPDATE hr_records SET status='PENDING',version=version+1,updated_by=$1,updated_at=now() WHERE id=$2",[profile.actor,id]);
        await audit(db,profile.actor,'SUBMIT',kind,id,{workflowId:workflow.id,stages:steps.length});
        if(kind==='employees'){const siteName=(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='sites'",[siteId||''])).rows[0]?.name||'';
          if(isEmployeeTrack(steps))await queueTrackStep(db,queueTelegram,additionBot(),{key:approvalId+':submitted',approvalId,record:snapshot,siteName,steps,stage:0,state:'SUBMITTED',requestedBy:profile.actor,sender:profile.actor});
          else await queueAdditionStep(db,queueTelegram,{approvalId,record:snapshot,siteName,steps,stage:0,state:'SUBMITTED',requestedBy:profile.actor,assignedOnly:cmllHrEnabled()});}
        return {status:'PENDING'};
  }
  /* Payroll Management › Salary Hold (salary-hold.mjs): its API, the bot's ✅ Release taps and the feed timer. */
  const salaryHold=createSalaryHold(pool);
  const recruitment=createRecruitment(pool);
  const loans=createLoans(pool);
  const gratuity=createGratuity(pool);
  const probation=createProbation(pool);
  const separation=createSeparations(pool);
  /* Dashboard › Serial No. 3, Biometric Live (biometric-live.mjs, owner 21 Dec 2026): the machines' "I am alive" call, hour by hour, and its alerts. */
  const esslPunches=createEsslPunches(pool);
  const bioLive=createBiometricLive(pool,{punchSummary:esslPunches.esslPunchSummary});
  const telegramBase=createTelegram(pool,{salaryHoldTap:salaryHold.salaryHoldTap,recruitmentTap:recruitment.recruitmentTap,loanTap:loans.loanTap,gratuityTap:gratuity.gratuityTap,probationTap:probation.probationTap,separationTap:separation.separationTap,bioLiveTap:bioLive.bioLiveTap});
  /* Dashboard › Working now (working-now.mjs): the logins signed in right now, site by site, with Pulse-II's. */
  const working=createWorkingNow(pool);
  /* Task Management (tasks.mjs, owner 15 Dec 2026): an HR login joins the list of people tasks go to when it signs in. */
  const taskService=createTasks(pool);
  /* Audit Trail (audit-trail.mjs, owner 15 Dec 2026): every delete, edit and cancellation with who, when and from where. */
  const auditTrail=createAuditTrail(pool);
  /* User Access (user-access.mjs, owner 18 Dec 2026): menu and sub menu rights of each HR login. */
  const userAccess=createUserAccess(pool);
  /* Payroll Management › LPC Salary › Convert (lpc-convert.mjs): the saved Pulse-II sheet, read only; no connection is held while Pulse-II is asked. */
  const lpcConvert=createLpcConvert(pool).lpcConvert;
  /* Payslip generation › Payslips from Salary Processing (sheet-payslips.mjs): the saved Pulse-II sheets, read only. */
  const sheetPayslips=createSheetPayslips(pool).sheetPayslips;
  /* Dashboard (dashboard.mjs, owner 14 Dec 2026): ten tabs worked out here, each login its own sites. Reads only. Employee Master's
     Employee Status column asks its kept reading. */
  /* Salary Headcount Reconciliation reads this month's Final Attendance Roster of a site with the login of the person looking. */
  const rosterOf=(profile,site,month,fresh)=>createFinalRosterView().finalRosterApi(profile,'site',new URLSearchParams({site,month,...(fresh?{fresh:'1'}:{})}));
  /* Its light list of the month's sites (Pulse-II's roster overview): asked first, so a roster that is not final refuses in a second. */
  const rosterStatesOf=(profile,month)=>createFinalRosterView().finalRosterApi(profile,'sites',new URLSearchParams({month}));
  const board=createDashboard(pool,{writeJoined:writeJoinedFromMaster,roster:rosterOf,rosterStates:rosterStatesOf});
  const masterRegister=createEmployeeMasterRegister(pool,{writeJoined:writeJoinedFromMaster,employeeStatus:()=>board.employeeStatuses()});
  /* Employee Master › View › Document Checklist: the employee form's scans (person-scans.mjs). The View's own read makes the access check. */
  const employeeScans=createEmployeeScans(pool,{
    line:async(profile,id)=>{const view=await masterRegister.employeeMasterRegisterDetails(profile,id);return {employeeId:view.fields?.employeeId||'',name:view.name||'',source:view.source||''};},
    formOf:async id=>(await joinedMatches(pool,[id])).get(String(id))?.id||((await pool.query("SELECT 1 FROM hr_records WHERE kind='employees' AND id::text=$1",[String(id)])).rowCount?String(id):'')});
  return {...telegramBase,biometricLive:bioLive.biometricLive,biometricLiveMachine:bioLive.biometricLiveMachine,biometricLiveFeed:bioLive.biometricLiveFeed,esslPunchFeed:esslPunches.esslPunchFeed,biometricLiveTick:bioLive.biometricLiveTick,userAccessApply:userAccess.apply,userAccessGate:userAccess.gate,userAccess:userAccess.read,userAccessAction:userAccess.act,auditTrail:auditTrail.read,auditTrailAction:auditTrail.act,auditTrailJob:auditTrail.job,salaryHoldApi:salaryHold.salaryHoldApi,finalRosterApi:createFinalRosterView().finalRosterApi,pulseSalaryApi:createPulseSalary().pulseSalaryApi,pulsePayrollApi:createPulsePayroll().pulsePayrollApi,pollSalaryHold:salaryHold.pollSalaryHold,workingNow:working.workingNow,noteWorking:profile=>{working.noteWorking(profile);taskService.noteTaskPerson(profile);},tasks:taskService.tasks,taskAction:taskService.taskAction,taskReminders:taskService.taskReminders,...createAssets(pool),...createAttendance(pool),...employeeDocuments,
    payroll:(profile,method,params,input)=>method==='GET'&&params.has('sheet')?sheetPayslips(profile,params):transaction(db=>payroll(db,profile,method,params,input)),
    /* Payroll Management › LPC Salary (lpc-salary.mjs): read only. */
    lpcSalary:(profile,params)=>params.get('convert')?lpcConvert(profile,params):transaction(db=>lpcSalary(db,profile,params)),
    ...createDeletion(pool),
    /* Dashboard (dashboard.mjs, owner 14 Dec 2026): ten tabs worked out here, each login its own sites. Reads only. */
    ...board,
    ...createHierarchies(pool),
    ...createTransferFlows(pool),
    ...createHolidayDocuments(pool),
    ...masterRegister,employeeScans,
    ...createWorkingHoursImport(pool),
    ...createEmployeeMasterUpdate(pool,{writeJoined:writeJoinedFromMaster,mandatory:()=>board.mandatoryMissing()}),
    ...createBiometricExceptions(pool),
    ...createMessMaster(pool),
    ...createSalaryHeads(pool),
    ...createPaidTraining(pool),...recruitment,...createCompOff(pool),
    /* Compliance & Statutory (compliance.mjs, owner 15 Dec 2026). */
    ...createCompliance(pool),
    /* Employee Management › Talent Pool and Fit Analyzer (talent-pool.mjs, owner 15 Dec 2026). */
    ...createTalentPool(pool),
    // A rejected candidate waits 3 months, then needs the Directors' OTP (candidate-block.mjs; owner, 30 Dec 2026).
    ...createCandidateBlock(pool),
    /* Employee Master › Probation Evaluation (probation.mjs, owner 23 Dec 2026). */
    ...probation,
    /* Employee Master › Employee Separation (separation.mjs, owner 30 Dec 2026). */
    ...separation,
    ...loans,
    /* Approval Master › Loan (loan-flow.mjs, owner 15 Dec 2026): Office HR → RHR → Director per site. */
    ...createLoanFlows(pool),
    /* Payroll Management › Salary Increment (salary-increments.mjs, owner 9 Dec 2026). */
    ...createSalaryIncrements(pool),...gratuity,
    /* Employee Master › Official Correspondence (letters.mjs, owner 2 Jan 2027). */
    ...createLetters(pool),
    ...createLoanImport(pool),
    ...createMisEmployeeSync(pool),
    ...createMisSiteMove(pool),
    ...createTripBatchBot(pool),
    ...createMisTripCardDays(pool),
    ...createMisBiometricPunches(pool),
    ...createMisSalaryDetails(pool),
    ...createMisLoans(pool),
    ...createMisLeaveOd(pool),
    ...createMisDeputations(pool),
    ...createReportingManagers(pool),
    ...createTransferOptions(pool),
    async config(profile) { const scoped=assignedSites(profile)!==null;
      /* Working Hour Master (working-hours.mjs): the hours every Working Hours field offers. A failed read leaves the
         starting list on the screen; the save still checks the master. */
      const workingHours=await loadWorkingHours(pool).catch(()=>DEFAULT_WORKING_HOURS);
      /* Mess Master (mess-master.mjs): the saved food (mess) deduction master, or null to keep the website's starting one. */
      const messMaster=await loadMessMaster(pool).catch(()=>null);
      return {profile:{...profile,auditTrail:auditViewer(profile),userAccessAdmin:userAccessManager(profile)},workingHours,messMaster,modules:Object.fromEntries(Object.entries(modules).filter(([kind])=>canRead(profile,kind)).map(([kind,config])=>[kind,{...config,fields:config.fields.map(field=>registerEmployeeKinds.includes(kind)&&field.key==='employeeId'?{...field,reference:'requestEmployees'}:field),canWrite:canWrite(profile,kind)&&(!scoped||Object.hasOwn(managementModules,kind)||[...complianceKinds,'employees','sites','shifts','holidays','leaveBlocks','leaveRequests','leaveAllocations','leaveEncashments','outDutyRequests','gatePasses'].includes(kind))}]))}; },
    async list(profile,kind,params) {
      authorize(profile,kind);
      const page=Math.max(1,Math.min(10000,Number(params.get('page'))||1));
      const search=normalizeSearchText((params.get('search')||'').slice(0,150));const status=params.get('status')||'';
      const self=selfOnly(profile);   /* an employee login: its own line and its own requests only, and no search by Aadhaar (audit finding 4) */
      let filter="r.kind=$1 AND "+smartSearchSql(['r.code','r.name',...(self?[]:["CASE WHEN $1='employees' THEN COALESCE(r.data->'officeData'->>'Aadhaar No. *',r.data->'officeData'->>'Aadhaar No.') END"])],'$2')+" AND ($3='' OR r.status=$3) AND "+scopeSql('r','$4','$5');
      const values=[kind,search,status,await siteIds(pool,profile),profile.actor];
      if(kind==='employees')filter+=" AND (r.status<>'DRAFT' OR r.created_by=$5)";
      if(self&&kind==='employees'){values.push(String(profile.name||''),selfLogin(profile));filter+=' AND '+ownLineSql('r','$'+(values.length-1),'$'+values.length);}
      if(self&&selfRequestKinds.includes(kind)){values.push(await ownEmployeeIds(profile));filter+=" AND (r.created_by=$5 OR r.data->>'employeeId'=ANY($"+values.length+"::text[]))";}
      const filters=[['leaveTypeId',"r.data->>'leaveTypeId'"],['periodId',"r.data->>'periodId'"],['year',"left(r.data->>'date',4)"],['departmentId',"COALESCE(r.data->>'departmentId',(SELECT e.data->>'departmentId' FROM hr_records e WHERE e.id::text=r.data->>'employeeId'))"]];
      for(const [key,expression] of filters){const value=params.get(key);if(value){values.push(value);filter+=' AND '+expression+'=$'+values.length;}}
      if(params.get('siteId')){
        values.push(params.get('siteId'));const siteParameter='$'+values.length;
        filter+=' AND '+requestSiteFilterSql('r',siteParameter);
      }
      if(kind==='holidays'&&(params.get('holidaySite')||params.get('holidayGroup'))){values.push(holidayAliases(params.get('holidaySite'),params.get('holidayGroup')).map(x=>x.toLowerCase()));filter+=" AND (lower(r.data->>'siteId')=ANY($"+values.length+") OR EXISTS(SELECT 1 FROM hr_records hs WHERE hs.kind='sites' AND hs.id::text=r.data->>'siteId' AND lower(hs.code)=ANY($"+values.length+")))";}
      if(params.get('fromDate')){values.push(params.get('fromDate'));filter+=" AND COALESCE(r.data->>'toDate',r.data->>'date',r.data->>'outDutyDate',r.data->>'passDate') >= $"+values.length;}
      if(params.get('toDate')){values.push(params.get('toDate'));filter+=" AND COALESCE(r.data->>'fromDate',r.data->>'date',r.data->>'outDutyDate',r.data->>'passDate') <= $"+values.length;}
      const count=await pool.query(`SELECT count(*) FROM hr_records r WHERE ${filter}`,values);
      const result=await pool.query(`SELECT r.* FROM hr_records r WHERE ${filter} ORDER BY r.updated_at DESC,r.id LIMIT 50 OFFSET $${values.length+1}`,[...values,(page-1)*50]);
      if(self&&kind==='employees')for(const row of result.rows)row.data=Object.fromEntries(Object.entries(row.data||{}).filter(([key])=>employeeFormKeys.has(key)));
      if(registerRequestKinds.includes(kind))scheduleImportDraftRepair(result.rows,row=>transaction(db=>save(db,profile,kind,{...row.data,version:row.version},row.id)));
      await attachProgress(pool,kind,result.rows);
      if(kind==='leaveAllocations')for(const row of result.rows)if(row.data.__importDraft!=='true')row.data={...row.data,...await balance(pool,row.data.employeeId,row.data.leaveTypeId,row.data.periodId)};
      const siteOptions=kind==='holidays'?(await pool.query("SELECT DISTINCT r.data->>'siteId' AS value FROM hr_records r WHERE r.kind='holidays' AND COALESCE(r.data->>'siteId','')<>'' AND "+scopeSql('r','$1','$2')+" ORDER BY value",[await siteIds(pool,profile),profile.actor])).rows.map(r=>r.value):undefined;
      /* The counts are an extra: a failure there never hides the list. */
      const counts=['leaveRequests','outDutyRequests','gatePasses'].includes(kind)?await leaveCounts(pool,filter,values).catch(error=>{console.error('Leave counts failed',error.message);return undefined;}):undefined;
      return {rows:result.rows,total:Number(count.rows[0].count),page,pageSize:50,siteOptions,counts};
    },
    /* Read-only: the employee details a leave / OD form fills in, and the approval route it would take. Nothing is saved. */
    async requestPreview(profile,params) {
      const kind=params.get('kind')||'',employeeId=params.get('employeeId')||'';
      if(kind==='employeeTransfers'&&employeeId.startsWith('reg:')){
        authorize(profile,kind);
        const id=employeeId.slice(4);if(!uuid(id))throw problem('Invalid request preview');
        const ids=await siteIds(pool,profile),r=(await pool.query("SELECT site_id::text AS site,name,data FROM hr_employee_master_register WHERE id=$1",[id])).rows[0];
        if(!r||(ids!==null&&!ids.map(String).includes(r.site)))throw problem('Employee not found',404);
        let route=null,routeNote='';
        try{const steps=(await transferWorkflow(pool,r.site,profile.actor))?.data?.steps;if(steps?.length)route=steps.map(s=>stepLabel(s.label));else routeNote='Transfer routing is not switched on. Set it in Approval Master › Employee Transfer.';}catch(e){routeNote=e.message||'The approval route is not configured for this site yet.';}
        const d=r.data||{};
        return {employee:{name:r.name,companyId:'',siteId:r.site,department:String(d.department||''),designation:String(d.designation||''),reportingTo:String(d.reportingTo||'')},route,routeNote,missing:[]};
      }
      if(!['leaveRequests','outDutyRequests','gatePasses','employeeTransfers'].includes(kind)||!uuid(employeeId))throw problem('Invalid request preview');
      authorize(profile,kind);
      const ids=await siteIds(pool,profile);
      let employee=(await pool.query("SELECT r.id,r.name,r.data FROM hr_records r WHERE r.id=$1 AND r.kind='employees' AND "+scopeSql('r','$2','$3'),[employeeId,ids,profile.actor])).rows[0];
      if(!employee&&registerRequestKinds.includes(kind)){
        const imported=await registerRequestEmployee(pool,employeeId);
        if(imported&&(ids===null||ids.map(String).includes(imported.data.siteId)))employee=imported;
      }
      if(!employee)throw problem('Employee not found',404);
      const name=async(id,kindName)=>id?(await pool.query('SELECT name FROM hr_records WHERE id::text=$1 AND kind=$2',[String(id),kindName])).rows[0]?.name||'':'';
      const d=employee.data||{},f=d.officeData||d.fields||{},siteId=d.siteId||'';
      const department=await name(d.departmentId,'departments')||String(f['Department']||d.department||'');
      const designation=String(d.designationTitle||'')||await name(d.designationId,'designations')||String(f['Designation *']||f['Designation']||d.designation||'');
      const reportingTo=String(d.reportingManagerName||f['Reporting To']||d.reportingTo||'');
      let route=null,routeNote='';
      try{
        const flow=kind==='employeeTransfers'?null:kind==='leaveRequests'?await telegramLeaveFlow(pool,siteId):await odSiteFlow(pool,siteId,kind);
        const steps=kind==='employeeTransfers'?(await transferWorkflow(pool,siteId,profile.actor))?.data?.steps:kind==='gatePasses'?gatePassWorkflow(flow,department).data.steps:flow&&kind==='leaveRequests'?telegramSteps(flow,department):kind==='outDutyRequests'?odApprovalWorkflow(flow,department).data.steps:(await employeeHierarchy(pool,siteId))?.data?.steps;
        if(steps?.length)route=steps.map(s=>stepLabel(s.label));else routeNote=kind==='employeeTransfers'?'Transfer routing is not switched on. Set it in Approval Master › Employee Transfer.':'The approval matrix sets the route when you submit.';
      }catch(e){routeNote=e.message||'The approval route is not configured for this employee yet.';}
      return {employee:{name:employee.name,companyId:d.companyId||'',siteId,department,designation,reportingTo},route,routeNote,missing:[d.companyId?'':'Company',siteId?'':'Site'].filter(Boolean)};
    },
    async lookups(profile) {
      if(!grantedMenus(profile).size)throw problem('No HR permissions assigned',403);
      const kinds=[...new Set(Object.entries(modules).filter(([kind])=>canRead(profile,kind)).flatMap(([,config])=>config.fields.filter(x=>x.type==='reference').map(x=>x.reference)))];
      if(grantedMenus(profile).has('Approval Management')&&!kinds.includes('employees'))kinds.push('employees');
      if(canRead(profile,'outDutyRequests')||canRead(profile,'gatePasses')||canRead(profile,'employeeTransfers'))for(const kind of ['departments','designations','sites'])if(!kinds.includes(kind))kinds.push(kind);
      const result=await pool.query("SELECT r.id,r.kind,r.code,r.name,CASE WHEN r.kind='designations' THEN r.data->>'departmentId' END AS department_id,CASE WHEN r.kind='employees' THEN r.data->>'siteId' END AS site_id,r.data->>'actor' AS actor FROM hr_records r WHERE r.kind=ANY($1) AND r.status IN ('ACTIVE','APPROVED') AND "+scopeSql('r','$2')+" ORDER BY r.name LIMIT 10000",[kinds,await siteIds(pool,profile)]);
      if(registerEmployeeKinds.some(kind=>canRead(profile,kind))){
        result.rows.push(...await requestEmployeeLookups(pool,await siteIds(pool,profile),result.rows.filter(row=>row.kind==='employees')));
      }
      if(profile.permissions?.leaveOnly){
        const normalized=value=>String(value||'').trim().toLowerCase().replace(/&/g,'and').replace(/\bltd\b/g,'limited').replace(/[^a-z0-9]/g,'');
        const employeeName=normalized(profile.name),employeeLogin=normalized(profile.actor||profile.login||profile.username);
        const caliberCompany=new Set(['caliberminingandlogisticslimited','cmll','cmpl']);
        const personal=result.rows.filter(row=>['employees','requestEmployees'].includes(row.kind)?normalized(row.name)===employeeName||Boolean(employeeLogin&&normalized(row.actor)===employeeLogin):row.kind==='companies'?caliberCompany.has(normalized(row.name))||caliberCompany.has(normalized(row.code)):true);
        const self=personal.filter(row=>row.kind==='requestEmployees');
        if(!personal.some(row=>row.kind==='employees')&&self.length===1)personal.push({...self[0],kind:'employees'});
        return personal;
      }
      return result.rows;
    },
    async save(profile,kind,data,id) {
      if(profile.permissions?.leaveOnly&&['leaveRequests','outDutyRequests','gatePasses'].includes(kind)&&!id){
        let employee=(await pool.query("SELECT r.id FROM hr_records r WHERE r.kind='employees' AND r.status IN ('ACTIVE','APPROVED') AND (lower(trim(r.name))=lower(trim($1)) OR lower(trim(COALESCE(r.data->>'actor','')))=lower(trim($2))) AND "+scopeSql('r','$3')+" ORDER BY r.updated_at DESC LIMIT 1",[profile.name,profile.actor||profile.login||profile.username||'',await siteIds(pool,profile)])).rows[0];
        if(!employee&&registerRequestKinds.includes(kind)){
          const matches=(await requestEmployeeLookups(pool,await siteIds(pool,profile),[])).filter(row=>row.name.trim().toLowerCase()===String(profile.name||'').trim().toLowerCase());
          if(matches.length===1)employee=matches[0];
        }
        const company=(await pool.query("SELECT id FROM hr_records WHERE kind='companies' AND status IN ('ACTIVE','APPROVED') AND (upper(regexp_replace(code,'[^A-Z0-9]','','g')) IN ('CMLL','CMPL') OR lower(regexp_replace(name,'[^a-z0-9]','','g'))='caliberminingandlogisticslimited') ORDER BY updated_at DESC LIMIT 1")).rows[0];
        if(!employee)throw problem('Your Pulse employee name is not linked to an active HR Employee Master record.',409);
        if(!company)throw problem('Caliber Mining and Logistics Limited is not configured in Company Master.',409);
        data={...data,employeeId:employee.id,companyId:company.id};
      }
      return transaction(db=>save(db,profile,kind,data,id));
    },
    async updateEmployeeDetails(profile,id,{version,officeData}) {
      authorize(profile,'employees',true);
      if(!uuid(id))throw problem('Invalid employee ID');
      officeData=await checkEmployeeDetails(officeData);
      return transaction(async db=>{
        const record=(await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind='employees' FOR UPDATE",[id])).rows[0];
        if(!record)throw problem('Employee not found',404);
        await locationAccess(db,profile,'employees',record.data,id);
        if(record.status!=='ACTIVE')throw problem('Only active employees can be edited here',409);
        if(record.version!==Number(version))throw problem('This employee changed. Reload the employee list before editing again.',409);
        // Owner, 29 Dec 2026: the designation of a joined employee is changed only on the HR Analytics employee form, with a
        // reason and the RHR's OTP (person-form.mjs). Only this route is closed: that form saves through writeJoinedFromMaster.
        if(Object.hasOwn(officeData,'Designation *')&&officeData['Designation *'].trim()!==String(record.data.officeData?.['Designation *']??'').trim())
          throw problem('Designation is locked here. Change it on the employee\'s form in HR Analytics (Change designation): it is saved only after the RHR\'s OTP.',409);
        return writeEmployeeDetails(db,profile,record,officeData,'UPDATE');
      });
    },
    /* Employee Verify › Review › Resubmit (owner, 16 Dec 2026: "I need here the option of resubmit"). The details edited in
       the review form are saved on the joining record and the form goes through its approval route again from the first
       step, exactly as Submit Employee sends it. A form waiting for approval is resubmitted only by the login that
       submitted it. The same applies after rejection. Employee Code, Site and Status stay as submitted. */
    async resubmitEmployee(profile,approvalId,{version,officeData}={}) {
      if(!grantedMenus(profile).has('Approval Management'))throw problem('Approval Management permission required',403);
      authorize(profile,'employees',true);
      if(!uuid(approvalId))throw problem('Invalid approval');
      const edited=officeData===undefined||officeData===null||(typeof officeData==='object'&&!Array.isArray(officeData)&&!Object.keys(officeData).length)?{}:await checkEmployeeDetails(officeData);
      return transaction(async(db,afterCommit)=>{
        const approval=(await db.query('SELECT * FROM hr_approvals WHERE id=$1 FOR UPDATE',[approvalId])).rows[0];
        if(!approval)throw problem('Approval not found',404);
        if(approval.version!==Number(version))throw problem('This form changed. Close it and open it again before resubmitting.',409);
        const record=(await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind='employees' FOR UPDATE",[approval.record_id])).rows[0];
        if(!record)throw problem('Employee form not found',404);
        await locationAccess(db,profile,'employees',record.data,record.id);
        if(approval.state==='PENDING'){
          if(approval.requested_by!==profile.actor)throw problem('Only '+approval.requested_by+', who submitted this form, can resubmit it while it waits for approval. To ask for changes, reject it with a reason.',403);
          if(record.status!=='PENDING')throw problem('This form changed. Close it and open it again before resubmitting.',409);
        }else if(approval.state==='REJECTED'){
          if(approval.requested_by!==profile.actor)throw problem('Only the original submitter can correct and resubmit this form.',403);
          if(record.status!=='REJECTED')throw problem('This form has already been sent again. Close it and open the latest one.',409);
        }else throw problem('Only a form waiting for approval or a rejected form can be resubmitted.',409);
        const before=record.data.officeData||{};
        const changes=Object.fromEntries(Object.entries(edited).filter(([key,value])=>String(before[key]??'')!==value));
        const underage=Object.hasOwn(changes,'Date of Birth')?underageBirthDate(changes['Date of Birth']):'';
        if(underage)throw problem(underage);
        const history=[...approval.history,{actor:profile.actor,stage:approval.stage+1,decision:'RESUBMITTED',comments:Object.keys(changes).length?'Resubmitted with changes: '+Object.keys(changes).map(key=>key.replace(/\s*\*$/,'')).join(', ').slice(0,1800):'Resubmitted without changes',at:new Date().toISOString()}];
        await db.query("UPDATE hr_approvals SET state='RESUBMITTED',history=$1,version=version+1,updated_at=now() WHERE id=$2",[JSON.stringify(history),approval.id]);
        let current=(await db.query("UPDATE hr_records SET status='DRAFT',version=version+1,updated_by=$1,updated_at=now() WHERE id=$2 RETURNING *",[profile.actor,record.id])).rows[0];
        if(Object.keys(changes).length)current=await writeEmployeeDetails(db,profile,current,changes,'RESUBMIT_EDIT');
        await submitRecord(db,profile,'employees',current.id,current.version,afterCommit);
        await audit(db,profile.actor,'RESUBMIT','employees',record.id,{code:record.code,approval:approval.id,was:approval.state,fields:Object.keys(changes)});
        return {status:'PENDING',changed:Object.keys(changes)};
      });
    },

    async cancel(profile,kind,id,version){
      authorize(profile,kind,true);if(!['leaveRequests','leaveEncashments','outDutyRequests','gatePasses'].includes(kind)||!uuid(id))throw problem('Invalid cancellation');
       return transaction(async(db,afterCommit)=>{
        await db.query("SELECT id FROM hr_approvals WHERE record_id=$1 AND state='PENDING' FOR UPDATE",[id]);
        const record=(await db.query('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 FOR UPDATE',[id,kind])).rows[0];
        if(!record)throw problem('Record not found',404);
        await locationAccess(db,profile,kind,record.data,id);
        if(record.version!==Number(version)||!['DRAFT','PENDING','REJECTED'].includes(record.status))throw problem('Only draft, pending or rejected requests can be cancelled',409);
        if(record.created_by!==profile.actor)throw problem('Only the requester can cancel this request',403);
        await db.query("UPDATE hr_approvals SET state='CANCELLED',version=version+1,updated_at=now() WHERE record_id=$1 AND state='PENDING'",[id]);
        await db.query("UPDATE hr_records SET status='CANCELLED',version=version+1,updated_by=$1,updated_at=now() WHERE id=$2",[profile.actor,id]);
        await audit(db,profile.actor,'CANCEL',kind,id);return {status:'CANCELLED'};
      });
    },
    /* OD requests › Import Excel (od-import.mjs): check the lines, or save and submit the chosen ones into the OD route. */
    async importOutDuty(profile,body){
      authorize(profile,'outDutyRequests',true);
      if(profile.permissions?.leaveOnly)throw problem('A leave-only login raises its own OD from Apply OD',403);
      return importOutDuty({pool,service:this,profile,scope:await siteIds(pool,profile),body});
    },
    /* Leave requests › Import approved leave (approved-leave-import.mjs): check the lines, or save the chosen ones as APPROVED
       leave paid as working days (owner, 1 Dec 2026). Not for a leave-only login, which raises its own leave. */
    async importApprovedLeave(profile,body){
      authorize(profile,'leaveRequests',true);
      if(profile.permissions?.leaveOnly)throw problem('A leave-only login raises its own leave from Apply Leave',403);
      return importApprovedLeave({pool,transaction,service:this,profile,scope:await siteIds(pool,profile),body});
    },
    /* Leave requests › Cancel approved leave (leave-cancel.mjs, owner, 2 Dec 2026): list the approved leave of the login's
       sites, or cancel the chosen ones with a reason. Not for a leave-only login. */
    async cancelApprovedLeave(profile,body){
      authorize(profile,'leaveRequests',true);
      if(profile.permissions?.leaveOnly||isProjectManager(profile))throw problem('This login cannot cancel approved leave',403);
      return cancelApprovedLeave({pool,transaction,profile,scope:await siteIds(pool,profile),body});
    },
    async importMasters(profile,kind,records){
      if(!['assets','assetCategories','assetEmployees','assetAllocationLog','assetExitClearances','holidays','leaveTypes','leavePolicies','leavePeriods','leaveAllocations','leaveRequests','leaveEncashments','leaveBlocks'].includes(kind))throw problem('Unsupported import');
      authorize(profile,kind,true);if(!Array.isArray(records)||!records.length||records.length>500)throw problem('Import 1–500 rows');
      return transaction(db=>importWithDrafts(db,profile,kind,records,input=>save(db,profile,kind,input)));
    },
    async deactivate(profile,kind,id,version) {
      authorize(profile,kind,true);if(['leaveRequests','leaveEncashments','outDutyRequests','gatePasses'].includes(kind))throw problem('Use Cancel for requests',409);if(!uuid(id))throw problem('Invalid record ID');
      return transaction(async(db,afterCommit)=>{
        const current=(await db.query('SELECT * FROM hr_records WHERE id=$1 AND kind=$2 FOR UPDATE',[id,kind])).rows[0];
        if(!current)throw problem('Record not found',404);
        await locationAccess(db,profile,kind,current.data,id);
        if(kind==='employeeTransfers'&&current.status==='APPROVED')throw problem('Approved transfers cannot be disabled',409);
        if(kind==='leaveAllocations'){await db.query('SELECT id FROM hr_records WHERE id=$1 FOR UPDATE',[current.data.employeeId]);const b=await balance(db,current.data.employeeId,current.data.leaveTypeId,current.data.periodId);if(b.used+b.reserved>0)throw problem('Allocation has used or pending days',409);}
        if(kind==='leavePeriods'){const pending=await db.query("SELECT id FROM hr_records WHERE kind IN ('leaveRequests','leaveEncashments') AND status='PENDING' AND data->>'periodId'=$1",[id]);if(pending.rowCount)throw problem('Resolve pending requests before closing this period',409);}
        const result=await db.query("UPDATE hr_records SET status='INACTIVE',version=version+1,updated_by=$1,updated_at=now() WHERE id=$2 AND kind=$3 AND version=$4 AND status<>'PENDING' RETURNING *",[profile.actor,id,kind,version]);
        if(!result.rowCount)throw problem('Reload the record; pending records cannot be deactivated',409);
        await audit(db,profile.actor,'DEACTIVATE',kind,id);return result.rows[0];
      });
    },
    async saveTrialEmployee(profile,input) {
      if (!grantedMenus(profile).has('Employee Master')) throw problem('Employee Master permission required',403);
      const {employee,trial}=input||{};
      const clearance=validateTrialJoining(trial,employee||{},employee?.__officeData);
      return this.importEmployees(profile,[employee],false,clearance);
    },
    async importEmployees(profile,records,submitForApproval=false,trialClearance) {
      authorize(profile,'employees',true);
      if(!Array.isArray(records)||!records.length||records.length>500)throw problem('Import 1–500 rows at a time');
      return transaction(async(db,afterCommit)=>{
        let count=0,submitted=0,workingHoursList=null;
        for(const record of records){
          const input={...record};
          const officeData=input.__officeData;delete input.__officeData;
          if(officeData&&(!officeData.constructor||officeData.constructor!==Object))throw problem(`Row ${count+1}: Corporate / HO employee data is invalid`);
          if(officeData){const mismatch=siteProjectMismatch(officeData);if(mismatch)throw problem('Row '+(count+1)+': '+mismatch);}
          if(officeData&&Object.hasOwn(officeData,WORKING_HOURS_FIELD)){const hours=officeData[WORKING_HOURS_FIELD],allowed=workingHoursList||(workingHoursList=await loadWorkingHours(db)),normal=normalizeWorkingHours(hours,allowed);if(normal===null)throw problem('Row '+(count+1)+': '+workingHoursProblem(hours,allowed));officeData[WORKING_HOURS_FIELD]=normal;}
          if (submitForApproval||trialClearance) {
            const missing=missingJoiningField(officeData);
            if(missing)throw problem('Row '+(count+1)+': '+joiningFieldLabel(missing)+' is required');
            const secondBank=secondBankProblem(officeData);
            if(secondBank)throw problem('Row '+(count+1)+': '+secondBank);
            const underage=underageBirthDate(officeData?.['Date of Birth']||input.dateOfBirth);
            if(underage)throw problem('Row '+(count+1)+': '+underage);
          }
          if(trialClearance){
            if(!joiningEditor(profile)||!await mayReadTrial(db,profile,trialClearance.site)){
              if(profile.userAccess||profile.loginType)throw problem('Joining access is required for this trial site.',403);
              await requireTrialRole(db,profile,'hr',trialClearance);
            }
            trialClearance=await verifiedTrial(db,trialClearance,record,officeData);
          }
          if(trialClearance)await checkTrialEmployeeId(db,trialClearance.formNo,input.code);
          if(!input.companyId){
            const companies=await db.query("SELECT id FROM hr_records WHERE kind='companies' AND status IN ('ACTIVE','APPROVED') ORDER BY (lower(code)='cmll') DESC,created_at LIMIT 2");
            if(companies.rowCount>1){const cmll=await db.query("SELECT id FROM hr_records WHERE kind='companies' AND lower(code)='cmll' AND status IN ('ACTIVE','APPROVED') LIMIT 2");if(cmll.rowCount===1)companies.rows=[cmll.rows[0]];companies.rowCount=cmll.rowCount;}
            if(companies.rowCount!==1)throw problem(`Row ${count+1}: configure exactly one active company before importing the Corporate / HO format`);
            input.companyId=companies.rows[0].id;
          }
          const siteJoining=trialClearance||(submitForApproval&&['WCL','NCL'].includes(officeData?.['Joining Category *']));
          if(officeData&&!uuid(input.siteId)){
            const selected=[input.siteId,officeData['Site *'],officeData.Site].map(v=>String(v||'').trim()).find(Boolean);
            const project=siteJoining?trialSite(officeData['Site / Project'])?.code:'';
            input.siteId=joiningSiteReference(selected||project);
          }
          if(siteJoining&&!String(input.siteId||'').trim()){
            throw problem('Row '+(count+1)+': select the joining site before submitting this employee.');
          }
          for(const field of modules.employees.fields.filter(x=>x.type==='reference')){
            if(input[field.key]&&!uuid(input[field.key])){
              const found=await db.query("SELECT id FROM hr_records WHERE kind=$1 AND (code=$2 OR ($3 AND lower(name)=lower($2))) AND status IN ('ACTIVE','APPROVED') LIMIT 2",[field.reference,String(input[field.key]).trim(),Boolean(officeData)]);
              if(found.rowCount!==1)throw problem(`Row ${count+1}: unknown or ambiguous ${field.label} code/name`);
              input[field.key]=found.rows[0].id;
            }
          }
          if (trialClearance) {
            await locationAccess(db,profile,'employees',input);
            const location=(await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND id=$1",[input.siteId])).rows[0];
            const expected=trialSite(trialClearance.site)?.code;
            if(!expected||![location?.code,location?.name].some(site=>trialSite(site)?.code===expected))
              throw problem('The joining site must match the cleared trial.',409);
            await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['trial-joining:'+trialClearance.formNo]);
            const used=(await db.query("SELECT t.data,t.created_by,e.status FROM hr_records t LEFT JOIN hr_records e ON e.id::text=t.data->>'employeeId' AND e.kind='employees' WHERE t.kind='trialJoinings' AND (t.code=$1 OR t.name=$2 OR t.data->>'formNo'=$2)",[trialClearance.id,trialClearance.formNo])).rows[0];
            if (used) {
              if (used.status==='ACTIVE' && used.created_by===profile.actor && used.data.employeeCode===input.code && used.data.siteId===(input.siteId||'')) {
                return {imported:1,submitted:0,status:'ACTIVE'};
              }
              throw problem('This trial is already linked to an employee.',409);
            }
          }
          /* A rejected candidate is not saved again inside the 3 months, nor after them without the Directors' OTP. */
          if(officeAadhaar(officeData)){const place=uuid(input.siteId)?(await db.query("SELECT name,code FROM hr_records WHERE kind='sites' AND id=$1",[input.siteId])).rows[0]:null;
            try{await assertCandidateFree(db,{aadhaar:officeAadhaar(officeData),name:input.name,siteName:place?.name,siteCode:place?.code,form:input.code,actor:profile.actor});}
            catch(error){throw problem('Row '+(count+1)+': '+error.message,error.status||409);}}
          if(submitForApproval&&!trialClearance)await resolveLegacyJoiningCompany(db,input,officeData);
          try {
            /* A complete joining form takes over the same person's unsent draft under this number (employee-number.mjs). */
            const draft=(submitForApproval||trialClearance)&&input.code?ownUnsentDraft(await formsWithCode(db,input.code),input.name):null;
            const saved=draft?await save(db,profile,'employees',{...input,version:draft.version},draft.id):await save(db,profile,'employees',input);
            if (trialClearance) {
              await db.query("UPDATE hr_records SET status='ACTIVE',data=data||jsonb_build_object('officeData',$1::jsonb,'trialJoiningId',$2::text) WHERE id=$3",[JSON.stringify(officeData),trialClearance.id,saved.id]);
              const link={...trialClearance,employeeId:saved.id,employeeCode:saved.code,siteId:saved.data.siteId};
              await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'trialJoinings',$2,$3,$4,'ACTIVE',$5,$5)",[randomUUID(),trialClearance.id,trialClearance.formNo,link,profile.actor]);
              await audit(db,profile.actor,'JOIN_FROM_TRIAL','employees',saved.id,{trialFormNo:trialClearance.formNo,post:trialClearance.post});
            } else {
              if(officeData)await db.query("UPDATE hr_records SET data=data||jsonb_build_object('officeData',$1::jsonb) WHERE id=$2",[JSON.stringify(officeData),saved.id]);
              if(submitForApproval){
                /* A completed joining form is a submission, never a silent draft. Run the same route resolution and
                   validation used by Submit so a configured Office Staff hierarchy is used and a bad setup returns
                   its exact error instead of reporting a successful draft save. */
                await submitRecord(db,profile,'employees',saved.id,saved.version,afterCommit);submitted++;
              }
            }
          } catch(error){throw problem(`Row ${count+1}: ${error.code==='23505'?'employee number already exists':error.status?error.message:'unable to save this row'}`,error.status||400);}
          count++;
        }
        return {imported:count,submitted,status:trialClearance?'ACTIVE':submitted===count?'PENDING':'DRAFT'};
      });
    },
    async submit(profile,kind,id,version){authorize(profile,kind,true);if(!['employees','leaveRequests','leaveEncashments','outDutyRequests','gatePasses','employeeTransfers'].includes(kind)||!uuid(id))throw problem('Invalid approval submission');return transaction((db,afterCommit)=>submitRecord(db,profile,kind,id,version,afterCommit));},
    async approvals(profile) {
      return approvalRows(profile,{mine:true,limit:200});
    },
    // Site visibility applies only to the submitted register. The action inbox remains personal.
    async employeeApprovals(profile) {
      const shared=joiningReader(profile);
      const locations=shared?await formLocations(pool,profile):undefined;
      // Filter by the caller's sites and assignment before loading any earlier decisions.
      const rows=await approvalRows(profile,{mine:!shared,locations,filter:"r.kind='employees' AND a.state IN ('PENDING','REJECTED')",limit:null});
      const ids=[...new Set(rows.map(row=>row.record_id).filter(Boolean))];
      if(!ids.length)return rows;
      const prior=await pool.query(
        "SELECT record_id,approval_steps,history FROM hr_approvals WHERE state='RESUBMITTED' AND record_id=ANY($1::uuid[])"+
        (shared?"":" AND (approvers ? $2 OR requested_by=$2)")+" ORDER BY created_at DESC,id DESC",
        shared?[ids]:[ids,profile.actor]);
      const rejections=row=>(row.history||[]).filter(h=>h.decision==='REJECTED').map(h=>({
        actor:h.actor, name:h.name, designation:h.designation, stage:h.stage, at:h.at, comments:h.comments, kind:h.kind,
        step:row.approval_steps?.[h.stage-1]?.label
      }));
      const previous=new Map();
      for(const row of prior.rows){
        if(!previous.has(row.record_id))previous.set(row.record_id,[]);
        previous.get(row.record_id).push(...rejections(row));
      }
      const result=rows.map(row=>({...row,rejections:[...rejections(row),...(previous.get(row.record_id)||[])]}));
      const actors=[...new Set(result.flatMap(row=>row.rejections.map(h=>h.actor)).filter(Boolean))];
      if(actors.length){
        const directory=await pool.query("SELECT actor,name,role FROM hr_task_people WHERE actor=ANY($1::text[])",[actors])
          .catch(error=>{if(error.code==='42P01')return {rows:[]};throw error;});
        const people=new Map(directory.rows.map(user=>[user.actor,user]));
        for(const row of result)for(const h of row.rejections){
          const user=people.get(h.actor);
          if(!h.name||h.name===h.actor)h.name=user?.name||h.actor;
          h.designation ||= h.step||user?.role||'';
        }
      }
      return result;
    },
    /* Completed Form: every fully approved employee in the user's Pulse sites, whoever submitted or approved it
       (owner, 21 Nov 2026). */
    async completedEmployees(profile) {
      const locations=joiningReader(profile)?await formLocations(pool,profile):undefined;
      const rows=await approvalRows(profile,{mine:false,locations,filter:"r.kind='employees' AND a.state='APPROVED'",limit:2000});
      if(!locations)return rows;
      // A cleared driver/operator joining is saved directly as Active, without a second approval.
      const direct=await pool.query(`SELECT j.id, e.kind,e.code,e.name,e.data,j.created_by AS requested_by,j.created_at,
        'APPROVED' AS state,0 AS stage,ARRAY[]::text[] AS approvers,t.data->'history' AS history,j.name AS trial_number
        FROM hr_records j JOIN hr_records e ON e.id::text=j.data->>'employeeId' AND e.kind='employees'
        LEFT JOIN hr_records t ON t.kind='trialForms' AND t.status='ACTIVE' AND t.code=j.name
          AND t.data->>'site'=j.data->>'site'
        WHERE j.kind='trialJoinings' AND j.status='ACTIVE' AND e.status IN ('ACTIVE','APPROVED')
        AND ($1::text[] IS NULL OR (e.data->>'siteId'=ANY($1) AND j.data->>'siteId'=ANY($1)))
        AND NOT EXISTS (SELECT 1 FROM hr_approvals a WHERE a.record_id=e.id AND a.state='APPROVED')`,[locations.ids]);
      for(const row of direct.rows){
        row.history=(Array.isArray(row.history)?row.history:[]).map((h,index)=>({
          stage:index+1,actor:h.by||h.actor||h.role,decision:h.action,comments:h.comments||h.remarks||'',at:h.at
        }));
      }
      return [...rows,...direct.rows].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
    },
    // Completed Form › permanent delete erased an employee without any OTP: closed (owner, 21 Dec 2026; employee-delete.mjs).
    async permanentDeleteCompletedEmployee() { throw deleteOnlyHere(); },
    /* Leave at the Directors' step: Regional HR requests the OTP (sent to the Directors on the Leave Request bot),
       a Director tells it to Regional HR, who enters it here. 15 minutes, single use, five wrong tries. */
    async leaveOtp(profile,id,input,verify=false) {
      if(!grantedMenus(profile).has('Approval Management'))throw problem('Approval Management permission required',403);
      if(!uuid(id))throw problem('Invalid approval');
      const code=otpCode(id);
      const result=await transaction(async(db,afterCommit)=>{
        const approval=(await db.query('SELECT * FROM hr_approvals WHERE id=$1 FOR UPDATE',[id])).rows[0];
        if(!approval)throw problem('Approval not found',404);
        const steps=approvalSteps(approval),step=steps[approval.stage];
        const record=(await db.query('SELECT * FROM hr_records WHERE id=$1 FOR UPDATE',[approval.record_id])).rows[0];
        const what=record?.kind==='employees'?'new employee':'leave';
        if(approval.state!=='PENDING'||!step?.otp)throw problem(`This ${what} is not waiting for the Directors' OTP. Reload it.`,409);
        if(!otpEnterers(steps,approval.stage).includes(profile.actor))throw problem(`Only Regional HR for this ${what} can request or enter the Directors' OTP.`,403);
        await locationAccess(db,profile,record.kind,record.data,record.id);
        const old=(await db.query("SELECT data FROM hr_records WHERE kind='leaveOtps' AND code=$1 FOR UPDATE",[code])).rows[0]?.data;
        const siteName=await siteNameOf(db,approval,record);
        if(!verify)return issueDirectorsOtp(db,{approval,record,steps,stage:approval.stage,requester:profile,siteName,resend:true},afterCommit);
        const otp=String(input.otp||'').replace(/\D/g,'');
        if(!old||old.stage!==approval.stage)throw problem('Request the OTP from the Directors first.',404);
        if(old.group)throw problem(`The newest OTP was sent for ${old.groupSize} employees together. Enter it for all of them in the approvals popup, or press Resend OTP for this one.`,409);
        beforeOtpCheck(old);
        if(new Date(old.expires)<new Date())throw problem('OTP expired – press Resend OTP.',410);
        if((old.attempts||0)>=LEAVE_OTP_ATTEMPTS)throw problem('Too many wrong attempts – press Resend OTP.',429);
        if(otp.length!==6||otpHash(id,otp)!==old.otpHash){
          const attempts=(old.attempts||0)+1;
          await db.query("UPDATE hr_records SET data=$2,updated_at=now() WHERE kind='leaveOtps' AND code=$1",[code,{...old,attempts,wrongTotal:wrongSoFar(old)+1}]);
          return {wrong:LEAVE_OTP_ATTEMPTS-attempts};
        }
        return acceptDirectorsOtp(db,{profile,approval,record,steps,old,siteName},afterCommit);
      });
      if(result.wrong!==undefined)throw problem(`Wrong OTP (${result.wrong} attempt${result.wrong===1?'':'s'} left).`,400);
      return result;
    },
    /* Owner, 14 Dec 2026: one Directors' OTP for all ticked new employees. input.ids = the approvals. Every employee keeps
       the OTP record of its own, so the limits of otp-limits.mjs hold for each of them, whoever it is ticked with:
       a new OTP at most once a minute, and wrong tries counted on everyone in the group. */
    async employeeGroupOtp(profile,input,verify=false) {
      if(!grantedMenus(profile).has('Approval Management'))throw problem('Approval Management permission required',403);
      const ids=[...new Set((Array.isArray(input?.ids)?input.ids:[]).map(id=>String(id).toLowerCase()))].sort();   /* one order, so two logins never wait on each other */
      if(!ids.length||!ids.every(uuid))throw problem('Tick the employees first');
      if(ids.length>GROUP_OTP_MAX)throw problem(`One OTP can cover up to ${GROUP_OTP_MAX} employees. Tick fewer names.`);
      const group=groupOtpCode(ids);
      const result=await transaction(async(db,afterCommit)=>{
        const members=[],skipped=[];
        for(const id of ids){
          const approval=(await db.query('SELECT * FROM hr_approvals WHERE id=$1 FOR UPDATE',[id])).rows[0];
          if(!approval)throw problem('Approval not found',404);
          const steps=approvalSteps(approval),step=steps[approval.stage],name=approval.record_snapshot?.name||'This employee';
          const record=(await db.query('SELECT * FROM hr_records WHERE id=$1 FOR UPDATE',[approval.record_id])).rows[0];
          if(record?.kind!=='employees')throw problem('One OTP for several people is only for new employees.');
          await locationAccess(db,profile,record.kind,record.data,record.id);
          if(approval.state!=='PENDING'||!step?.otp){
            if(!verify)throw problem(`${name} is not waiting for the Directors any more. Reload the list.`,409);
            skipped.push(name);continue;
          }
          if(!otpEnterers(steps,approval.stage).includes(profile.actor))throw problem(`Only Regional HR for ${name} can request or enter the Directors' OTP.`,403);
          const old=(await db.query("SELECT data FROM hr_records WHERE kind='leaveOtps' AND code=$1 FOR UPDATE",[otpCode(id)])).rows[0]?.data;
          if(verify&&(old?.group!==group||old.stage!==approval.stage||old.status!=='PENDING')){skipped.push(name);continue;}
          members.push({id,approval,record,steps,step,old,name,siteName:await siteNameOf(db,approval,record)});
        }
        if(verify){
          if(!members.length)throw problem('Send one OTP for exactly these employees first.',409);
          for(const m of members)beforeOtpCheck(m.old);
          if(members.some(m=>new Date(m.old.expires)<new Date()))throw problem('OTP expired – press Resend OTP.',410);
          const tries=Math.max(...members.map(m=>m.old.attempts||0));
          if(tries>=LEAVE_OTP_ATTEMPTS)throw problem('Too many wrong attempts – press Resend OTP.',429);
          const otp=String(input.otp||'').replace(/\D/g,'');
          if(otp.length!==6||members.some(m=>otpHash(m.id,otp)!==m.old.otpHash)){
            for(const m of members)await db.query("UPDATE hr_records SET data=$2,updated_at=now() WHERE kind='leaveOtps' AND code=$1",[otpCode(m.id),{...m.old,attempts:tries+1,wrongTotal:wrongSoFar(m.old)+1}]);
            return {wrong:LEAVE_OTP_ATTEMPTS-tries-1};
          }
          for(const m of members)await acceptDirectorsOtp(db,{profile,...m},afterCommit);
          afterCommit(()=>closeFinishedGroups([group],groupOtpFinishedNote({by:profile.name||profile.actor,viaOtp:true,at:istNow()})));
          return {status:'APPROVED',approved:members.map(m=>m.id),skipped};
        }
        /* The Directors who may approve every one of them. */
        const to=members.map(m=>m.step.approvers).reduce((all,list)=>all.filter(actor=>list.includes(actor))).filter(notSender(profile.actor));
        if(!to.length)throw problem('No Director can approve all of these together. Tick fewer names.',409);
        const otp=String(randomInt(100000,1000000)),now=Date.now(),expires=new Date(now+LEAVE_OTP_MINUTES*60000).toISOString(),key=groupOtpKeyPrefix(group)+now;
        for(const m of members){
          let wrongTotal;try{wrongTotal=beforeNewOtp(m.old,m.old?.status==='PENDING'&&m.old.stage===m.approval.stage,now);}
          catch(error){throw problem(`${m.name}: ${error.message}`,error.status);}
          const data={status:'PENDING',approvalId:m.id,stage:m.approval.stage,otpHash:otpHash(m.id,otp),expires,attempts:0,wrongTotal,requestedBy:profile.actor,requestedAt:new Date(now).toISOString(),resends:m.old?(m.old.resends||0)+1:0,group,groupSize:members.length};
          await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'leaveOtps',$1,$2,$3,'PENDING',$4,$4) ON CONFLICT(kind,code) DO UPDATE SET data=$3,name=$2,status='PENDING',updated_by=$4,updated_at=now()",[otpCode(m.id),"Directors' OTP – "+m.record.code,data,profile.actor]);
          await audit(db,profile.actor,'EMPLOYEE_OTP_REQUEST','employees',m.record.id,{stage:m.approval.stage+1,sentTo:to,group,groupSize:members.length});
          afterCommit(()=>closeOtpMessages({like:otpKeyPrefix('employees',m.id)+'%',note:groupOtpReplacedNote(members.length,istNow())}));
        }
        await queueTelegram(db,key,to,trackGroupOtpMessage({people:members.map(m=>({record:m.approval.record_snapshot||m.record,siteName:m.siteName})),otp,requestedBy:profile.name||profile.actor,minutes:LEAVE_OTP_MINUTES}),additionBot(),groupOtpMarkup(group,members.length));
        afterCommit(()=>closeOtpMessages({like:groupOtpKeyPrefix(group)+'%',except:key,note:otpReplacedNote(istNow())}));
        afterCommit(()=>closeFinishedGroups(members.map(m=>m.old?.group).filter(code=>code&&code!==group),otpReplacedNote(istNow())));
        return {status:'OTP_SENT',expires,sentTo:to};
      });
      if(result.wrong!==undefined)throw problem(`Wrong OTP (${result.wrong} attempt${result.wrong===1?'':'s'} left).`,400);
      return result;
    },
    async handoverEmployees(profile,id){
      if(!uuid(id)||!grantedMenus(profile).has('Approval Management'))throw problem('Approval Management permission required',403);
      const approval=(await pool.query('SELECT * FROM hr_approvals WHERE id=$1',[id])).rows[0];
      if(!approval||approval.state!=='PENDING'||!approval.record_snapshot?.telegramFlow||
          nextApproval(approval,profile.actor,'APPROVED').state!=='APPROVED')throw problem('Only the final leave approver can select the handover.',403);
      const record=(await pool.query("SELECT data FROM hr_records WHERE kind='leaveRequests' AND id=$1",[approval.record_id])).rows[0];
      if(!record||String(record.data.chargeHandedOverTo||'').trim())throw problem('Reload the leave request to check the handover.',409);
      await locationAccess(pool,profile,'leaveRequests',record.data,approval.record_id);
      return leaveHandoverRoster(pool,await siteIds(pool,profile),record.data);
    },
    async decide(profile,id,input,trusted=false) {
      if(!trusted&&!grantedMenus(profile).has('Approval Management'))throw problem('Approval Management permission required',403);
      if(!uuid(id)||!['APPROVED','REJECTED'].includes(input.decision))throw problem('Invalid approval decision');
      const comments=String(input.comments||'').trim();if(comments.length>2000||input.decision==='REJECTED'&&!comments)throw problem('A rejection reason is required (maximum 2000 characters)');
      return transaction(async(db,afterCommit)=>{
        /* A waiting transfer is decided on its site's line as it stands now (owner, 29 Dec 2026). */
        await followTransferLines(db,{approvalId:id});
        const approval=(await db.query('SELECT * FROM hr_approvals WHERE id=$1 FOR UPDATE',[id])).rows[0];
        if(!approval)throw problem('Approval not found',404);
        if(approval.state!=='PENDING'||approval.version!==Number(input.version))throw problem('This approval has changed. Reload it.',409);
        const next=nextApproval(approval,profile.actor,input.decision);
        const record=(await db.query('SELECT * FROM hr_records WHERE id=$1 FOR UPDATE',[approval.record_id])).rows[0];
        if(!trusted)await locationAccess(db,profile,record.kind,record.data,record.id);
        if(trusted&&(!['employees','outDutyRequests'].includes(record.kind)||Number(input.stage)!==approval.stage))throw problem('This request has already moved on.',409);
        const flow=approval.record_snapshot?.telegramFlow;
        const odFlow=record.kind==='outDutyRequests'?approval.record_snapshot?.odFlow:null;
        /* Owner, 21 Nov 2026: at the Directors' step a Director may approve directly; the OTP through Regional HR is the backup. */
        let handoverActor='';
        // A submitted handover is authoritative. Never infer a Telegram recipient from a typed name.
        const finalLeave=flow&&input.decision==='APPROVED'&&next.state==='APPROVED';
        const submittedHandover=finalLeave&&record.kind==='leaveRequests'&&typeof record.data.chargeHandedOverTo==='string'
          ?record.data.chargeHandedOverTo.trim():'';
        const chargeId=submittedHandover?record.data.chargeEmployeeId:input.chargeEmployeeId;
        if(finalLeave&&(!submittedHandover||chargeId)){
          if(!uuid(chargeId)||chargeId===record.data.employeeId)throw problem('Select another active employee to take charge',422);
          const siteLeave=record.kind==='leaveRequests'&&!submittedHandover;
          const handover=(await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind='employees' AND status IN ('ACTIVE','APPROVED') FOR SHARE",[chargeId])).rows[0]||(siteLeave?await registerRequestEmployee(db,chargeId,{lock:true}):null);
          if(!handover||handover.status==='INACTIVE'||/exited|terminated|inactive/i.test(String(handover.data.employmentStatus||handover.data.officeData?.Status||'')))throw problem('Choose an active employee to take charge',422);
          if(siteLeave){
            const roster=await leaveHandoverRoster(db,await siteIds(db,profile),record.data);
            if(!roster.rows.some(row=>row.id===chargeId))throw problem('Select a current employee of the leave site.',422);
          }
          await locationAccess(db,profile,'employees',handover.data,handover.id);
          handoverActor=await employeeActor(db,handover.id);
          if(!handoverActor&&!siteLeave)throw problem('Link the selected employee to their Pulse username in Telegram Hierarchy first',422);
          if(!submittedHandover){
            record.data={...record.data,chargeEmployeeId:handover.id,chargeHandedOverTo:handover.name};
            await db.query('UPDATE hr_records SET data=$1 WHERE id=$2',[record.data,record.id]);
            await db.query("UPDATE hr_approvals SET record_snapshot=jsonb_set(record_snapshot,'{data,chargeHandedOverTo}',to_jsonb($1::text)) WHERE id=$2",[handover.name,id]);
          }
        }
        const stage=next.stage;
        const state=next.state;
        const rejection=record.kind==='employees'&&input.decision==='REJECTED'
          ?{name:profile.name||profile.actor,designation:profile.designation||approvalSteps(approval)[approval.stage]?.label||profile.assignedRole||''}:{};
        /* Owner, 30 Dec 2026: Reject on a joining form is "Send back for correction" (as before) or "Reject the candidate",
           which blocks the person for 3 months and then needs the Directors' OTP (candidate-block-rules.mjs). */
        const rejectKind=record.kind==='employees'&&input.decision==='REJECTED'?rejectKindOf(input.rejectKind):'';
        const history=[...approval.history,{actor:profile.actor,...rejection,stage:approval.stage+1,decision:input.decision,comments,at:new Date().toISOString(),...(rejectKind?{kind:rejectKind}:{})}];
        const blocked=rejectKind==='candidate'?await noteCandidateRejection(db,record.id,{at:history.at(-1).at,by:profile.actor,byName:profile.name||'',step:approvalSteps(approval)[approval.stage]?.label||'',reason:comments}):null;
        const saidComments=rejectKind?comments+(blocked?` · Candidate rejected: taken again only with the Directors' or Regional HR's OTP (3 months end on ${dayText(blocked.until)})`:' · Sent back for correction'):comments;
        await db.query('UPDATE hr_approvals SET stage=$1,state=$2,history=$3,version=version+1,updated_at=now() WHERE id=$4',[stage,state,JSON.stringify(history),id]);
        if(state!=='PENDING')await db.query('UPDATE hr_records SET status=$1,version=version+1,updated_by=$2,updated_at=now() WHERE id=$3',[state==='APPROVED'&&['employees','holidays'].includes(record.kind)?'ACTIVE':state,profile.actor,record.id]);
        if(state==='APPROVED'&&record.kind==='employeeTransfers')await applyTransfer(db,record,profile.actor);
        if(odFlow){
          const siteName=approval.record_snapshot.telegramSiteName||'';
          const decision={actor:profile.actor,name:profile.name,at:history.at(-1).at,comments};
          if(state==='PENDING')await queueOdStep(db,queueTelegram,{key:id+':od:decision:'+approval.version,approvalId:id,record,steps:approvalSteps(approval),stage,siteName,sender:profile.actor,bot:odDeliveryBot(cmllHrEnabled(),leaveBot()),decision});
          else{const employee=await employeeActor(db,record.data.employeeId,approval.requested_by);
           const recipients=[...new Set([employee,approval.requested_by].filter(Boolean).filter(notSender(profile.actor)))];
           await queueTelegram(db,id+':od:decision:'+approval.version,recipients,odMessage(record,state,{siteName,...decision}),odDeliveryBot(cmllHrEnabled(),leaveBot()));}
        }else if(flow&&(record.kind==='leaveRequests'||flow.hods)){   /* Notify the next saved Leave step, then the employee and requester. */
          const siteName=approval.record_snapshot.telegramSiteName||'';
          const account=(await db.query('SELECT telegram_user_id FROM hr_telegram_accounts WHERE actor=$1',[profile.actor])).rows[0];
          const decision={actor:profile.actor,name:profile.name,telegramId:account?.telegram_user_id,at:history.at(-1).at,comments};
          if(state==='PENDING')await queueLeaveStep(db,{key:id+':decision:'+approval.version,record,steps:approvalSteps(approval),stage,siteName,sender:profile.actor,decision});
          else{const employee=await employeeActor(db,record.data.employeeId,approval.requested_by);
           await queueTelegram(db,id+':decision:'+approval.version,[employee,approval.requested_by,handoverActor].filter(Boolean).filter(notSender(profile.actor)),leaveMessage(record,state,{siteName,firstRole:flow.firstRole||'HOD',...decision}),leaveBot());}
        }else if(flow){
          const employee=await employeeActor(db,record.data.employeeId,approval.requested_by);
          const flowSteps=approvalSteps(approval),stageRole=flowSteps[approval.stage]?.label.replace(/ — .*/,''),nextRole=flowSteps[stage]?.label.replace(/ — .*/,'');
          const recipients=cmllHrEnabled()?(state==='PENDING'?(flowSteps[stage]?.approvers||[]).flatMap(telegramUsers).filter(notSender(profile.actor)):[]):flow.hods?(state==='APPROVED'?[employee,flow.hrManager,...flowSteps.flatMap(x=>x.approvers),handoverActor]:state==='REJECTED'?[employee,flow.hrManager,flow.regionalHr]:[employee,flow.hrManager,...(flowSteps[stage]?.approvers||[])])
           :(state==='APPROVED'?[employee,flow.siteHr,...flow.directors,handoverActor]:state==='REJECTED'?[employee,flow.siteHr,flow.regionalHr]:[employee,flow.regionalHr]);
          const siteName=approval.record_snapshot.telegramSiteName||(await db.query("SELECT s.name FROM hr_records e JOIN hr_records s ON s.id::text=e.data->>'siteId' AND s.kind='sites' WHERE e.id::text=$1 AND e.kind='employees'",[record.data.employeeId||''])).rows[0]?.name;
          const account=(await db.query('SELECT telegram_user_id FROM hr_telegram_accounts WHERE actor=$1',[profile.actor])).rows[0];
          await queueTelegram(db,id+':decision:'+approval.version,recipients,leaveMessage(record,state,{siteName,firstRole:flow.firstRole,stageRole,nextRole,actor:profile.actor,name:profile.name,telegramId:account?.telegram_user_id,at:history.at(-1).at,comments}));
        }
        await audit(db,profile.actor,input.decision,record.kind,record.id,{stage:approval.stage+1,comments,...(rejectKind?{rejectKind,...(blocked?{blockedTill:blocked.until}:{})}:{}),...(submittedHandover?{chargeHandedOverTo:submittedHandover}:{}),...(finalLeave&&record.data.chargeEmployeeId?{chargeEmployeeId:record.data.chargeEmployeeId}:{})});
        /* A Director decided the OTP step (a tap or in HRMS): every Director's OTP message of it is closed with the result. */
        if(approvalSteps(approval)[approval.stage]?.otp)afterCommit(()=>closeOtpMessages({like:otpKeyPrefix(record.kind,id)+'%',note:otpClosedNote({approved:input.decision==='APPROVED',by:profile.name||profile.actor,active:state==='APPROVED'&&record.kind==='employees',at:istNow()})}));
        if(record.kind==='employees'&&approvalSteps(approval)[approval.stage]?.otp){
          const group=(await db.query("SELECT data FROM hr_records WHERE kind='leaveOtps' AND code=$1",[otpCode(id)])).rows[0]?.data?.group;
          if(group)afterCommit(()=>closeFinishedGroups([group],groupOtpFinishedNote({by:profile.name||profile.actor,at:istNow()})));
        }
        if(record.kind==='employees'&&isEmployeeTrack(approvalSteps(approval))){
          /* Site HR → Regional HR → Directors: Regional HR's approval sends the Directors Approve / Reject buttons with the backup OTP. */
          const steps=approvalSteps(approval),siteName=await siteNameOf(db,approval,record),decidedAt=new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
          if(state==='PENDING'&&steps[stage]?.otp){
            const after={...approval,stage,history};
            const sent=await issueDirectorsOtp(db,{approval:after,record,steps,stage,requester:profile,siteName},afterCommit);
            return {state,otpSentTo:sent.sentTo};
          }
          await queueTrackStep(db,queueTelegram,additionBot(),{key:id+':decision:'+approval.version,approvalId:id,record:approval.record_snapshot,siteName,steps,stage,state,requestedBy:approval.requested_by,sender:profile.actor,actor:profile.name||profile.actor,comments:saidComments,decidedAt});
        }else if(record.kind==='employees'){
          const siteName=(await db.query("SELECT name FROM hr_records WHERE id::text=$1 AND kind='sites'",[record.data.siteId||''])).rows[0]?.name||'';
          await queueAdditionStep(db,queueTelegram,{approvalId:id,record:approval.record_snapshot,siteName,steps:approvalSteps(approval),stage,state,requestedBy:approval.requested_by,actor:profile.name||profile.actor,sender:profile.actor,assignedOnly:cmllHrEnabled(),comments:saidComments,decidedAt:new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})});
        }
        return {state,...(blocked?{blockedTill:blocked.until}:{})};
      });
    },
    /* Next employee code for a company. The same Aadhaar always gets the same code, and two HR users scanning at the same
       time never get the same code. For CMLL / CMPL the number is the first one nobody holds above the old numbering
       (employee-number.mjs): the Employee Master register counts too, so a new joiner never gets a working employee's number. */
    /* Security audit, 8 Dec 2026, finding 7: /api/letters/email sends a PDF from the company mail. Only a login that issues
       letters (Employee Master or Employee Onboarding, never an employee login) may send, at most 30 an hour, each on record. */
    letterSender(profile){
      const granted=grantedMenus(profile);
      if(selfOnly(profile)||!(granted.has('Employee Master')||granted.has('Employee Onboarding')))throw problem('Only HR logins with Employee Master or Employee Onboarding can e-mail letters',403);
      const now=Date.now(),sent=(lettersSent.get(profile.actor)||[]).filter(at=>now-at<3600000);
      if(sent.length>=30)throw problem('30 letters were e-mailed from this login in the last hour. Try again later.',429);
      lettersSent.set(profile.actor,[...sent,now]);
    },
    async letterSent(profile,detail){
      await pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'EMAIL_LETTER','employees',NULL,$2)",[profile.actor,detail]);
    },
    async nextEmployeeCode(profile,input){
      /* Security audit, 8 Dec 2026, finding 14: only a login that may write employee forms reserves a number or asks which number an Aadhaar holds. */
      authorize(profile,'employees',true);
      const aadhaar=String(input?.aadhaar||'').replace(/\D/g,'').slice(-12);
      return transaction(db=>reserveEmployeeCode(db,{aadhaar,company:input?.company,prefix:input?.prefix,rejoin:input?.rejoin===true,actor:profile.actor}));
    },
    async summary(profile) {
      if(!['Dashboard','Reports & MIS'].some(x=>grantedMenus(profile).has(x)))throw problem('Dashboard or Reports permission required',403);
      const ids=await siteIds(pool,profile);
      const counts=(await pool.query('SELECT r.kind,r.status,count(*)::int AS count FROM hr_records r WHERE '+scopeSql('r','$1')+' GROUP BY r.kind,r.status',[ids])).rows;
      const sites=(await pool.query("SELECT COALESCE(s.name,'Unassigned') AS site,count(*)::int AS count FROM hr_records e LEFT JOIN hr_records s ON s.id::text=e.data->>'siteId' WHERE e.kind='employees' AND e.status='ACTIVE' AND "+scopeSql('e','$1')+" GROUP BY s.name ORDER BY count(*) DESC",[ids])).rows;
      return {counts,sites};
    },
    async audit(profile) {
      if(!grantedMenus(profile).has('Audit Logs')||!auditViewer(profile))throw problem('The Audit Trail is for the Directors and a login of every site at Admin level.',403);
      return (await pool.query('SELECT a.* FROM hr_audit a JOIN hr_records r ON r.id=a.record_id WHERE '+scopeSql('r','$1')+' ORDER BY a.id DESC LIMIT 200',[await siteIds(pool,profile)])).rows;
    },
    /* @NagpurEmployeeAdditionBot: an Approve / Reject tap decides the employee approval through decide(), like the HR app. */
    async telegramWebhook(secret,update,bot='leave'){
      const groupTap=parseGroupOtpCallback(update?.callback_query?.data);
      const cmllAddition=bot==='mt'&&cmllHrEnabled()&&Boolean(groupTap||parseAdditionCallback(update?.callback_query?.data));
      const track=bot===EMPLOYEE_TRACK_BOT;
      const odTap=parseOdCallback(update?.callback_query?.data),odCallback=Boolean(odTap)&&['leave','leave-request','mt'].includes(bot);
      if((bot!==ADDITION_BOT&&!cmllAddition&&!track&&!odCallback)||!update?.callback_query)return telegramBase.telegramWebhook(secret,update,bot);
      if(!webhookSecretValid(secret,botSecret(bot)))throw problem('Unauthorized webhook',403);
      if(!Number.isSafeInteger(update.update_id))throw problem('Invalid update');
      const updates=(cmllAddition||(odCallback&&bot==='mt'))?'hr_telegram_mt_updates':track?'hr_telegram_employee_track_updates':odCallback&&bot==='leave-request'?'hr_telegram_leave_request_updates':'hr_telegram_updates';
      if(!(await pool.query(`INSERT INTO ${updates}(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id`,[update.update_id])).rowCount)return {ok:true};
      const cb=update.callback_query,tap=odCallback?odTap:parseAdditionCallback(cb.data);
      const say=async text=>{const token=botToken(bot);if(token)await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({callback_query_id:cb.id,text,show_alert:false}),signal:AbortSignal.timeout(8000)}).catch(()=>{});};
      const reply=async text=>{const token=botToken(bot);if(!token)return;const call=(method,body)=>fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)}).catch(()=>{});
        await call('answerCallbackQuery',{callback_query_id:cb.id,text,show_alert:false});
        if(cb.message?.chat?.id&&cb.message.message_id)await call('editMessageReplyMarkup',{chat_id:cb.message.chat.id,message_id:cb.message.message_id,reply_markup:{inline_keyboard:[]}});};
      if(!tap&&!groupTap){await reply('Unknown action');return {ok:true};}
      const linkedColumn=odCallback?(bot==='mt'?(cmllHrEnabled()?'cmll_hr_connected':'mt_hr_enabled'):bot==='leave-request'?'leave_request_connected':'leave_connected'):cmllAddition?'cmll_hr_connected':track?'employee_track_connected':'';
      const actor=linkedColumn?(await pool.query(`SELECT actor FROM hr_telegram_accounts WHERE telegram_user_id=$1 AND ${linkedColumn}`,[String(cb.from?.id||'')])).rows[0]?.actor:await additionActor(pool,cb.from?.id);
      if(!actor){await reply(track?'Join with your personal Employee Track link first (ask HR: Approval Master › Employee Track bot).':odCallback?'Connect Telegram from HRMS before approving this OD request.':'Connect your Pulse login to this bot first (Caliber HR › Connect Telegram).');return {ok:true};}
      if(groupTap&&!odCallback){   /* "Approve all" under one OTP for several new employees: each one is decided like a tap on its own */
        const waiting=(await pool.query("SELECT a.* FROM hr_approvals a JOIN hr_records o ON o.kind='leaveOtps' AND o.data->>'approvalId'=a.id::text WHERE o.data->>'group'=$1 AND o.status='PENDING' AND a.state='PENDING' AND a.stage=(o.data->>'stage')::int ORDER BY a.id",[groupTap])).rows;
        if(!waiting.length){await reply('Already decided, or a newer OTP was sent. Nothing was changed.');return {ok:true};}
        const mine=waiting.filter(a=>approvalSteps(a)[a.stage]?.approvers.includes(actor)&&a.requested_by!==actor);
        if(!mine.length){await say('You are not the approver for this step');return {ok:true};}
        await say(`Approving ${mine.length} employee${mine.length===1?'':'s'}…`);   /* Telegram waits only a few seconds for the answer; the message itself shows the result */
        for(const a of mine)try{await this.decide({actor,name:actor},a.id,{decision:'APPROVED',version:a.version,stage:a.stage,comments:''},true);}
          catch(error){console.error('Approve all on Telegram failed for one employee',error instanceof Error?error.message:error);}
        return {ok:true};
      }
      const approval=(await pool.query('SELECT * FROM hr_approvals WHERE id=$1',[tap.id])).rows[0];
      if(!approval){await reply('This request was not found');return {ok:true};}
      if(approval.state!=='PENDING'||approval.stage!==tap.stage){await reply(odCallback?`Already handled (${String(approval.state).toLowerCase()})`:alreadyDecided(approval));return {ok:true};}
      if(odCallback&&approval.record_snapshot?.odFlow==null){await reply('This is not an OD Telegram approval');return {ok:true};}
      if(!approvalSteps(approval)[approval.stage]?.approvers.includes(actor)||approval.requested_by===actor){await reply('You are not the approver for this step');return {ok:true};}
      /* A joining form's Reject first asks which kind; Back puts Approve / Reject back (owner, 30 Dec 2026). */
      if(!odCallback&&['r','k'].includes(tap.action)){
        const token=botToken(bot),call=(method,body)=>fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)}).catch(()=>{});
        if(token){await call('answerCallbackQuery',{callback_query_id:cb.id,text:tap.action==='r'?'Choose: send back for correction, or reject the candidate':'Nothing was changed',show_alert:false});
          if(cb.message?.chat?.id&&cb.message.message_id)await call('editMessageReplyMarkup',{chat_id:cb.message.chat.id,message_id:cb.message.message_id,reply_markup:tap.action==='r'?rejectChoiceMarkup(tap.id,tap.stage):additionMarkup(tap.id,tap.stage)});}
        return {ok:true};
      }
      const candidate=!odCallback&&tap.action==='c';
      try{
        const result=await this.decide({actor,name:actor},tap.id,{decision:tap.approve?'APPROVED':'REJECTED',version:approval.version,stage:tap.stage,...(odCallback||tap.approve?{}:{rejectKind:candidate?'candidate':'correction'}),comments:tap.approve?'':candidate?`Candidate rejected on Telegram by ${actor}`:`Rejected on Telegram by ${actor}`},true);
        await reply(odCallback?(tap.approve?(result.state==='APPROVED'?'OD approved ✅':`Approved ✅ – sent to ${approvalSteps(approval)[tap.stage+1]?.label?.split(' — ')[0]||'the next step'}`):'OD rejected ❌'):tap.approve?(result.state==='APPROVED'?'Approved ✅ – employee is now Active':result.otpSentTo?"Approved ✅ – the Directors got the OTP. Ask one of them and enter it in HRMS › Approvals.":'Approved ✅ – sent to the next step'):candidate?'Rejected ❌ – the candidate is blocked (an OTP is needed to take again)':'Rejected ❌ – sent back to Site HR');
      }catch(error){await reply(error instanceof Error?error.message.slice(0,180):'Could not save the decision');}
      return {ok:true};
    },
  };
}
