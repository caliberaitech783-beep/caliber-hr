export const ROLES = {hr: 'Site HR', trainer: 'Driver Trainer', pm: 'PM', ohr: 'Office HR', rhr: 'Regional HR', director: 'Director',observer:'Read-only overview'} as const;
export type Role = keyof typeof ROLES;
export const NEXT = {pm: 'ohr', ohr: 'rhr', rhr: 'director', director: 'done'} as const;
export type Approver = keyof typeof NEXT;
export const canApprove = (role: Role): role is Approver => Object.hasOwn(NEXT, role);
export const STAGES = [
  ['trainer', 'Trial pending', 'With Driver Trainer'],
  ['pm', 'PM approval', 'With PM'],
  ['ohr', 'Office HR', 'With Office HR'],
  ['rhr', 'Regional HR', 'With Regional HR'],
  ['director', 'Directors', 'With Directors'],
  ['done', 'Completed', 'Completed'],
  ['rejected', 'Rejected', 'Rejected'],
] as const;
export type Stage = typeof STAGES[number][0];
export const VEHICLES = ['Dumper/Tipper','Excavator','Loader','Dozer','Grader','Water Tanker','Other'];
export const DOCS = [
  ['dl','Original driving licence (valid, correct class)'],
  ['hemm','Licence class (HEMM / LMV / Heavy)'],
  ['aadhaar','Aadhaar card'],
  ['medical','Medical fitness certificate (incl. eyesight)'],
  ['exp','Experience certificate'],
] as const;
export type Post = 'Driver' | 'Operator';
export type Result = 'PASS' | 'FAIL' | '';
export type Check = {seen: string; remarks: string};
export type DrivingLicenceClass={code:string;issuedBy:string;dateOfIssue:string;vehicleCategory:string;badgeNumber:string;badgeIssuedDate:string;badgeIssuedBy:string};
export type Candidate = {
  name: string; father: string; dob: string; mobile: string; aadhaar: string; address: string; photo: string;
  post: Post; vehicles: string[]; otherVehicle: string; dl: string; dlClasses?:DrivingLicenceClass[];dlIssue?: string; dlValid: string;dlValidDates?:string[];dlValidTR?:string;dlValidNT?:string; experience: string;
  employer: string; trialDate: string; referredBy: string; trialConductedBy?:string; docs: Record<typeof DOCS[number][0],Check>;
};
export type History = {role: Role; action: string; by: string; at: string; note?: string};
export type Trial = Candidate & {
  submittedBy?:string;submittedAt?:string;
  joined?: {employeeCode:string;employeeId:string}|null;
  id: string; formNo: string; batch: string; site: string; createdAt: string;
  stage: Stage; result: Result; history: History[]; outcome?: Outcome & {at: string};
  /** Part 1 reached the server, so the Driver Trainer and the admin overview can see it. */
  sent?: boolean;
};
/** One line per Driver Trainer when the site has two or more (owner, 20 Nov 2026). */
export type TrainerVote = {actor: string; name: string; vote: 'YES' | 'NO' | ''};
/** PASS only when every trainer says Yes; one No makes it FAIL; empty until all have ticked. */
export const voteResult = (votes: TrainerVote[]): Result => votes.some(v=>!v.vote) ? '' : votes.every(v=>v.vote==='YES') ? 'PASS' : 'FAIL';
export const votesText = (votes?: TrainerVote[]) => (votes||[]).map(v=>`${v.name}: ${v.vote}`).join('; ');
/** PM and Directors approve by OTP; Office HR requests it and enters it (owner, 20 Nov 2026). */
/* Owner, 21 Nov 2026: the PM approves directly like the Driver Trainer. Directors approve directly too, with the OTP through Office HR as the backup when they are out of station. */
export const OTP_ROLES = ['director'] as const;
export const isOtpRole = (role: string): role is 'director' => (OTP_ROLES as readonly string[]).includes(role);
export type Outcome = {
  result: Result; post: Post; machine: string; reason: string; trainer: string; remarks: string;
  votes?: TrainerVote[];
  attachment?: {id: string; name: string};
  videoAttachment?: {id: string; name: string};
};
export function approvalStage(history: History[], resultAt=''): Stage {
  let stage: Stage='pm';
  const started=Date.parse(resultAt);
  for(const entry of history){
    if(entry.role!==stage||Number.isFinite(started)&&Date.parse(entry.at)<started)continue;
    if(entry.action==='Rejected')return 'rejected';
    if(entry.action==='Approved'&&canApprove(entry.role))stage=NEXT[entry.role];
  }
  return stage;
}
export const normalizeTrialApproval=(row:Trial):Trial=>row.outcome&&row.result==='PASS'&&row.stage!=='trainer'
  ?{...row,stage:approvalStage(row.history,row.outcome.at)}:row;
export const isClearedForJoining = (row: Trial): row is Trial & {stage: 'done'; result: 'PASS'; outcome: NonNullable<Trial['outcome']>} =>
  !row.joined && row.stage === 'done' && row.result === 'PASS' && approvalStage(row.history,row.outcome?.at)==='done' && (row.outcome?.post === 'Driver' || row.outcome?.post === 'Operator');
/* Owner, 29 Dec 2026: "if the trial form is completed and he is approved finally by the director, that should not be shown in
 * the trial form approval list". Cleared by the Directors: off All candidates. Not joined yet: on the Cleared tab. */
export const isCleared = (row: Trial) => row.stage === 'done' && row.result === 'PASS';
export const awaitsJoining = (row: Trial) => isCleared(row) && !row.joined;
export const post = (value: string): Post => value === 'Operator' ? 'Operator' : 'Driver';
export const equipment = (row: Candidate) => row.vehicles.map(item => item === 'Other' ? row.otherVehicle || item : item).join(', ');
export const status = (row: Trial) => row.joined ? `Joined${row.joined.employeeCode?' · '+row.joined.employeeCode:''}` : row.stage === 'done'
  ? row.result === 'PASS' ? 'Cleared to join' : 'Closed – fail'
  : STAGES.find(([stage]) => row.stage === stage)?.[2] || '';
const INDIA = 'Asia/Kolkata';
export const indiaDay = (time = new Date()) => time.toLocaleDateString('sv-SE', {timeZone: INDIA});
export const indiaTime = (time = new Date()) => time.toLocaleTimeString('en-GB', {timeZone: INDIA, hour:'2-digit',minute:'2-digit'});
export const localDateTime = () => indiaDay()+'T'+indiaTime();
export const date = (value: string) => value ? value.slice(0,10).split('-').reverse().join('-') : '';
export const dateTime = (value: string) => value.endsWith('Z')
  ? date(indiaDay(new Date(value)))+' '+indiaTime(new Date(value))
  : [date(value),value.slice(11,16)].filter(Boolean).join(' ');
export function nextNumber(records: Trial[], offset = 0) {
  const [year, month] = indiaDay().split('-').map(Number);
  const start = month < 4 ? year-1 : year;
  const prefix = `TF/${start}-${String(start+1).slice(-2)}/`;
  const last = Math.max(0,...records.filter(row => row.formNo.startsWith(prefix)).map(row => Number(row.formNo.slice(prefix.length))||0));
  return prefix+String(last+offset+1).padStart(3,'0');
}
export function licenceDate(value: string) {
  if (!value) return '';
  const parts = value.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  const iso = parts ? `${parts[3].length===2?'20':''}${parts[3]}-${parts[2].padStart(2,'0')}-${parts[1].padStart(2,'0')}` : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const parsed = new Date(iso);
  return Number.isFinite(+parsed)&&parsed.toISOString().slice(0,10)===iso ? iso : '';
}
/** The Directors' decision (cleared to join, or rejected) is final: the form is closed for good (owner, 21 Nov 2026). */
export const directorDecided = (row: Pick<Trial,'history'>) => row.history.some(h => h.role === 'director' && (h.action === 'Approved' || h.action === 'Rejected'));
export function candidateProblem(candidate: Candidate, records: Trial[]) {
  if (!candidate.name) return 'Enter the candidate name.';
  if (!/^\d{10}$/.test(candidate.mobile)) return 'Mobile number must be 10 digits.';
  if (!/^\d{12}$/.test(candidate.aadhaar)) return 'Enter the 12-digit Aadhaar number.';
  /* Owner, 30 Dec 2026: a rejected or failed candidate waits 3 months, then needs the Directors' OTP. The server decides it
     (candidate-block-rules.mjs) and the gate under the Aadhaar box says it; a Directors' rejection is no longer for ever. */
  if (candidate.aadhaar && records.some(row => row.aadhaar === candidate.aadhaar && row.stage !== 'rejected' && row.result !== 'FAIL'))
    return 'This Aadhaar already has a pending or passed trial.';
  if (!candidate.vehicles.length || candidate.vehicles.includes('Other') && !candidate.otherVehicle) return 'Choose the vehicle or enter the other equipment.';
  if (!candidate.trialDate) return 'Set the trial date and time.';
  if (candidate.docs.dl.seen !== 'Yes' || candidate.docs.medical.seen !== 'Yes') return 'Mark the driving licence and medical fitness certificate as seen.';
  return '';
}
export function resultMessage(row: Trial) {
  const cleared = row.stage === 'done' && row.result === 'PASS';
  return [
    cleared ? '🎉 CLEARED TO JOIN' : '🚛 VEHICLE TRIAL RESULT','', 'Result: ✅ PASS',
    'Name: '+row.name, 'Post: '+(row.outcome?.post || row.post),
    'Vehicle: '+(row.outcome?.machine || equipment(row)),
    'Experience: '+(row.experience ? row.experience+' years':'–'), 'Referred by: '+(row.referredBy||'–'),
    'Trial date: '+date(row.trialDate), 'Form No: '+row.formNo, 'Trial by: '+(row.outcome?.trainer||'–'),
    cleared ? 'Approved by: PM, Office HR, Regional HR, Directors' : 'Status: '+(row.stage === 'pm' ? 'Sent to PM for approval' : status(row)), 'Site: '+row.site,
  ].join('\n');
}
