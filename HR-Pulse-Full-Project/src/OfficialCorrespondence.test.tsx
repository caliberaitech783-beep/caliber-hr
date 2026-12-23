// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
// @ts-expect-error jsdom, the test environment's own package, ships no types
import {JSDOM} from 'jsdom';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {findLetterEmployee,letterEmployee} from './OfficialCorrespondence';

/* The form itself (public/official-correspondence.html) is opened as a page and filled in, and the letter it prints is read:
   the wording the owner approved on 23 Dec 2026 (docs/Official-Correspondence-Letter-Drafts.html). */
const html=readFileSync('public/official-correspondence.html','utf8');
type Charge={misconduct:string;date:string;place:string;details:string};
type Page={window:Window&typeof globalThis&{setCharges(list:Charge[]):void;refresh():void;generatedContent(copy:string):string}};

const SAFETY:Charge={misconduct:'Violation of safety rules',date:'2026-11-18',place:'the haul road of the WCL Site, Umrer OCM',details:'you operated the dumper assigned to you without wearing a seat belt'};
const SPEED:Charge={misconduct:'Negligence of duty',date:'2026-11-18',place:'the haul road of the WCL Site, Umrer OCM',details:'you drove the dumper in excess of the prescribed speed limit'};
const EMPLOYEE={employeeId:'CMLL1001',salutation:'Mr.',employeeName:'Ramesh Kumar',designation:'Dumper Operator',department:'Operations',location:'WCL',siteName:'Umrer OCM',
 dateOfJoining:'2026-06-25',issuerName:'K. Mohanty',issuerDesignation:'Head – Human Resources',deliveryMode:'By hand'};

function letter(type:string,fields:Record<string,string|boolean>,charges:Charge[]=[],copy='employee'){
 const page=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://hr.test/official-correspondence.html'}) as unknown as Page;
 const {window}=page,form=window.document.getElementById('lf') as HTMLFormElement;
 const set=(name:string,value:string|boolean)=>{
  const field=form.elements.namedItem(name) as unknown;
  if(!field)throw new Error(`The form has no field ${name}`);
  if(typeof (field as RadioNodeList).length==='number'&&!(field as HTMLSelectElement).options){
   for(const input of Array.from(field as RadioNodeList) as HTMLInputElement[])input.checked=value===true?true:Array.isArray(value)?false:String(value).split('|').includes(input.value);
  }else if(typeof value==='boolean')(field as HTMLInputElement).checked=value;
  else{
   (field as HTMLInputElement).value=value;
   if((field as HTMLInputElement).value!==value)throw new Error(`${name} does not take ${value}`);
  }
 };
 set('letterType',type);
 form.querySelector<HTMLInputElement>('[name="letterType"]:checked')!.dispatchEvent(new window.Event('change',{bubbles:true}));
 for(const [name,value] of Object.entries({...EMPLOYEE,refNo:`CML/HR/${type}/2026-27/0001`,...fields}))set(name,value);
 if(charges.length)window.setCharges(charges);
 window.refresh();
 const box=window.document.createElement('div');box.innerHTML=window.generatedContent(copy);
 const text=(node:Element|null)=>(node?.textContent||'').replace(/\s+/g,' ').trim();
 return {box,all:text(box),paras:[...box.querySelectorAll('.np')].map(np=>`${text(np.querySelector('.pn'))} ${text(np.querySelector('.pt'))}`),subject:text(box.querySelector('.subj')),reference:text(box.querySelector('.refl')),
  blanks:[...box.querySelectorAll('.blank')].map(text)};
}
/** Nothing left blank, nothing broken, paragraphs numbered 1, 2, 3 … */
function sound(l:ReturnType<typeof letter>){
 expect(l.blanks).toEqual([]);
 expect(l.all).not.toMatch(/undefined|NaN|\[object|\$\{/);
 l.paras.forEach((para,i)=>expect(para.startsWith(`${i+1}. `)).toBe(true));
 expect(l.all).toContain('PRIVATE & CONFIDENTIAL');
 expect(l.all).toContain('Yours sincerely,For Caliber Mining and Logistics Limited');
 expect(l.all).toContain('Authorised Signatory');
}
const RULES='the Company’s Service Rules and Standing Orders';

describe('Official Correspondence: the letters as approved',()=>{
 it('prints the heading in the formal pattern',()=>{
  const l=letter('WRN',{letterDate:'2026-12-23',warningLevel:'FIRST'},[{...SAFETY,misconduct:'Habitual late coming'}]);
  sound(l);
  expect(l.all).toMatch(/Ref\. No\.: CML\/HR\/WRN\/2026-27\/.{1,14}Date: 23 December 2026/);
  expect(l.box.querySelector('.mode')?.textContent).toBe('By Hand');
  expect(l.box.querySelector('.to')?.textContent?.replace(/\s+/g,' ')).toContain('To,Mr. Ramesh KumarEmployee ID: CMLL1001 Dumper Operator, Operations DepartmentWCL Site, Umrer OCM');
  expect(l.all).toContain('Dear Mr. Ramesh Kumar,');
  expect(l.all).toContain('K. MohantyHead – Human Resources');
 });

 it('absence notice',()=>{
  const l=letter('ABS',{letterDate:'2026-12-23',absentSince:'2026-12-14',reportWithin:'3',reportTo:'the Site In-charge, Umrer OCM',
   contactAttempts:'The Company attempted to contact you on your registered mobile number on 16 December 2026; however, no response was received.'});
  sound(l);
  expect(l.subject).toBe('Subject: Unauthorised Absence from Duty – Notice to Report for Duty');
  expect(l.paras).toEqual([
   '1. It is observed from the attendance records that you have remained absent from duty with effect from 14 December 2026, without sanction of leave and without any intimation to the Company.',
   '2. The Company attempted to contact you on your registered mobile number on 16 December 2026; however, no response was received.',
   '3. You are hereby directed to report for duty to the Site In-charge, Umrer OCM, and to submit your written explanation for the absence, on or before 26 December 2026. If your absence is on account of illness, you are required to submit a medical certificate together with your explanation.',
   `4. Please note that, should you fail to report for duty by the above date, the Management will initiate disciplinary action against you for unauthorised absence, in accordance with ${RULES}, without any further notice to you.`]);
  expect(letter('ABS',{letterDate:'2026-12-23',absentSince:'2026-12-14',reportWithin:'3'}).paras).toHaveLength(3);
 });

 it('warning letter and final warning',()=>{
  const late={misconduct:'Habitual late coming',date:'2026-12-18',place:'the WCL Site, Umrer OCM',details:'you reported for duty 45 minutes after the commencement of your shift.'};
  const l=letter('WRN',{letterDate:'2026-12-23',warningLevel:'FIRST'},[late]);
  sound(l);
  expect(l.subject).toBe('Subject: Warning Letter – Habitual Late Coming');
  expect(l.paras).toEqual([
   '1. It has been reported that on 18 December 2026, at the WCL Site, Umrer OCM, you reported for duty 45 minutes after the commencement of your shift.',
   `2. The above conduct constitutes misconduct under ${RULES}, and is not acceptable.`,
   '3. You are hereby warned to exercise due care and to correct your conduct with immediate effect. Please note that any recurrence will render you liable to stricter disciplinary action.',
   '4. A copy of this letter is being placed in your personal file.']);
  const final=letter('WRN',{letterDate:'2026-12-23',warningLevel:'FINAL'},[late]);
  sound(final);
  expect(final.subject).toBe('Subject: Final Warning – Habitual Late Coming');
  expect(final.paras[2]).toBe('3. This letter is issued to you as a FINAL WARNING. Please note that any recurrence will render you liable to strict disciplinary action, which may include termination of your services.');
  const two=letter('WRN',{letterDate:'2026-12-23',warningLevel:'FIRST'},[SAFETY,SPEED]);
  sound(two);
  expect(two.paras[1]).toBe(`2. The above acts constitute misconduct under ${RULES}, and are not acceptable.`);
 });

 it('show cause notice: the reply date moves off a Sunday',()=>{
  const l=letter('SCN',{letterDate:'2026-11-20',replyWithin:'2',hearing:true,evidence:'CCTV footage',encloseEvidence:true},[SAFETY]);
  sound(l);
  expect(l.subject).toBe('Subject: Show Cause Notice – Violation of Safety Rules');
  expect(l.paras[0]).toBe('1. It has been reported that on 18 November 2026, at the haul road of the WCL Site, Umrer OCM, you operated the dumper assigned to you without wearing a seat belt.');
  expect(l.paras[1]).toBe(`2. The above act amounts to misconduct under ${RULES}.`);
  expect(l.paras[2]).toMatch(/^3\. This charge is based on .+\. Copies of the same are enclosed\.$/);
  expect(l.paras[3]).toMatch(/^4\. You are hereby called upon to show cause, in writing, why disciplinary action should not be taken against you\. Your written explanation must reach the undersigned within .+ of receipt of this Notice, that is, on or before 23 November 2026\. You may, if you so wish, also request to be heard in person before any decision is taken\.$/);
  expect(l.paras[4]).toBe('5. Should no explanation be received by the above date, it will be presumed that you have no explanation to offer, and the Management will take appropriate action without any further reference to you.');
  expect(l.all).toContain('Enclosure:');
 });

 it('charge sheet',()=>{
  const l=letter('CHS',{letterDate:'2026-11-25',prevRef:'CML/HR/SCN/2026-27/0015',prevDate:'2026-11-20',replyStatus:'Reply received – not satisfactory',replyDate:'2026-11-21',replyWithin:'7',hearing:false},[SAFETY,SPEED]);
  sound(l);
  expect(l.subject).toBe('Subject: Charge Sheet');
  expect(l.reference).toBe('Reference: Show Cause Notice No. CML/HR/SCN/2026-27/0015 dated 20 November 2026');
  expect(l.paras[0]).toBe('1. Your explanation dated 21 November 2026 in reply to the above Notice has been examined and has not been found satisfactory.');
  expect(l.paras[1]).toBe('2. Accordingly, the Management has decided to issue this Charge Sheet to you. You are hereby charged as follows:'
   +'Charge 1 – Violation of safety rules: On 18 November 2026, at the haul road of the WCL Site, Umrer OCM, you operated the dumper assigned to you without wearing a seat belt.'
   +'Charge 2 – Negligence of duty: On 18 November 2026, at the haul road of the WCL Site, Umrer OCM, you drove the dumper in excess of the prescribed speed limit.');
  expect(l.paras[2]).toBe(`3. The above acts, if proved, amount to misconduct under ${RULES}.`);
  expect(l.paras[3]).toMatch(/^4\. You are hereby directed to submit your written explanation to the above charges within .+ of receipt of this Charge Sheet, that is, on or before 2 December 2026\.$/);
  expect(l.paras[4]).toBe('5. Should you fail to submit your explanation within the above time, the Management will proceed to hold a domestic enquiry, or take such other action as it considers fit, without any further notice to you.');
  const silent=letter('CHS',{letterDate:'2026-11-25',prevRef:'CML/HR/SCN/2026-27/0015',prevDate:'2026-11-20',replyStatus:'No reply received',replyWithin:'7'},[SAFETY]);
  expect(silent.paras[0]).toBe('1. You did not submit any explanation in reply to the above Notice within the time allowed.');
 });

 it('enquiry notice',()=>{
  const l=letter('ENQ',{letterDate:'2026-12-04',prevRef:'CML/HR/CHS/2026-27/0009',prevDate:'2026-11-25',replyStatus:'Reply received – not satisfactory',replyDate:'2026-12-01',
   enquiryOn:'2026-12-10',enquiryTime:'11:00',enquiryVenue:'Conference Room, Site Office, Umrer OCM',enquiryOfficer:'Mr. A. Deshmukh',presentingOfficer:'Mr. M. Behera, HR Executive'},[SAFETY,SPEED]);
  sound(l);
  expect(l.subject).toBe('Subject: Notice of Domestic Enquiry');
  expect(l.reference).toBe('Reference: Charge Sheet No. CML/HR/CHS/2026-27/0009 dated 25 November 2026');
  expect(l.paras[0]).toBe('1. Your explanation dated 1 December 2026 in reply to the above Charge Sheet has been examined and has not been found satisfactory.');
  expect(l.paras[1]).toMatch(/^2\. The Management has therefore decided to hold a domestic enquiry into the charges against you, namely violation of safety rules and negligence of duty\. The enquiry will be held as under:\s*Date: 10 December 2026\s*Time: 11:00 a\.m\.\s*Venue: Conference Room, Site Office, Umrer OCM\s*Enquiry Officer: Mr\. A\. Deshmukh\s*Presenting Officer: Mr\. M\. Behera, HR Executive$/);
  expect(l.paras[2]).toBe('3. You are hereby directed to attend the enquiry on the above date, at the above time and venue. You may produce witnesses and documents in your defence, and you may be assisted by a co-worker of your choice from the Company.');
  expect(l.paras[3]).toBe('4. Please note that, should you fail to attend without a valid reason, the enquiry will proceed in your absence (ex parte), and a decision will be taken on the basis of the evidence available.');
 });

 it('second show cause notice',()=>{
  const l=letter('SSC',{letterDate:'2026-12-16',prevRef:'CML/HR/CHS/2026-27/0009',prevDate:'2026-11-25',enquiryReportDate:'2026-12-15',enquiryBy:'Mr. A. Deshmukh, Enquiry Officer',
   findings:'ALL',punishment:'DIS',replyWithin:'7'},[SAFETY,SPEED]);
  sound(l);
  expect(l.subject).toBe('Subject: Second Show Cause Notice – Proposed Punishment');
  expect(l.paras).toEqual([
   '1. A domestic enquiry into the charges against you, namely violation of safety rules and negligence of duty, was held by Mr. A. Deshmukh, Enquiry Officer. As per the Enquiry Report dated 15 December 2026, all the charges against you stand proved. A copy of the Enquiry Report is enclosed.',
   '2. Having considered the Enquiry Report and your past record, the Management proposes to impose upon you the punishment of dismissal from service.',
   expect.stringMatching(/^3\. Before a final decision is taken, you are hereby given an opportunity to show cause why the proposed punishment should not be imposed upon you\. Your written reply must reach the undersigned within .+ of receipt of this Notice, that is, on or before 23 December 2026\.$/),
   '4. Should no reply be received by the above date, the Management will pass final orders without any further notice to you.']);
 });

 it('suspension order, pending enquiry and as a penalty',()=>{
  const base={letterDate:'2026-11-25',prevRef:'CML/HR/SCN/2026-27/0015',prevDate:'2026-11-20',replyStatus:'Reply received – not satisfactory',replyDate:'2026-11-21',approval:'Approved'};
  const l=letter('SUS',{...base,suspensionType:'PENDING',suspendFrom:'2026-11-26',suspendDays:'UFO',property:'ID card'},[SAFETY,SPEED]);
  sound(l);
  expect(l.subject).toBe('Subject: Order of Suspension Pending Enquiry');
  expect(l.paras.slice(0,4)).toEqual([
   '1. You have been charged with violation of safety rules and negligence of duty. Your explanation dated 21 November 2026 has been examined and has not been found satisfactory.',
   '2. As the charges are serious, the Management has decided to hold a domestic enquiry. Pending the enquiry, you are hereby placed under suspension with effect from 26 November 2026, until further orders.',
   '3. During the period of suspension, you will be paid subsistence allowance at 50% of your wages for the first 90 days of suspension, and at 75% thereafter if the enquiry is delayed for reasons not attributable to you.',
   '4. During the period of suspension, you shall not enter the Company’s premises or work sites without written permission, shall keep the Human Resources Department informed of your current address, and shall attend the enquiry as and when called. The date, time and venue of the enquiry will be communicated to you separately.']);
  expect(l.paras[4]).toMatch(/^5\. You are required to hand over the following Company property to the Human Resources Department immediately: .+\.$/);
  const fixed=letter('SUS',{...base,suspensionType:'PENDING',suspendFrom:'2026-11-26',suspendDays:'15'},[SAFETY]);
  expect(fixed.paras[1]).toContain('with effect from 26 November 2026, for 15 days, up to 10 December 2026.');
  const penalty=letter('SUS',{...base,suspensionType:'PENALTY',suspendFrom:'2026-12-28',suspendDays:'4',enquiryReportDate:'2026-12-15'},[SAFETY,SPEED]);
  sound(penalty);
  expect(penalty.subject).toBe('Subject: Order of Suspension as a Disciplinary Penalty');
  expect(penalty.paras[1]).toBe('2. The charges against you stand proved in the domestic enquiry, as recorded in the Enquiry Report dated 15 December 2026. Having considered the Enquiry Report and your past record, the Management has decided to impose upon you the penalty of suspension for 4 days, from 28 December 2026 to 31 December 2026. No wages will be payable for this period.');
  expect(penalty.paras[2]).toBe('3. You are required to report for duty on 1 January 2027. Please note that any recurrence of such misconduct will render you liable to stricter disciplinary action.');
 });

 it('revocation of suspension, each reason and treatment',()=>{
  const base={letterDate:'2026-12-24',prevRef:'CML/HR/SUS/2026-27/0004',prevDate:'2026-11-25',revSuspendedFrom:'2026-11-26',revokeFrom:'2026-12-28',revReportTo:'the Site In-charge, Umrer OCM'};
  const l=letter('REV',{...base,revokeOutcome:'CONTINUES'},[SAFETY,SPEED]);
  sound(l);
  expect(l.subject).toBe('Subject: Revocation of Suspension');
  expect(l.reference).toBe('Reference: Suspension Order No. CML/HR/SUS/2026-27/0004 dated 25 November 2026');
  expect(l.paras).toEqual([
   '1. You were placed under suspension with effect from 26 November 2026, pending a domestic enquiry into the charges of violation of safety rules and negligence of duty.',
   '2. The Management has decided to revoke your suspension with effect from 28 December 2026. Please note that the domestic enquiry against you will continue, and you are required to attend the same as and when called.',
   '3. The treatment of the period of suspension will be decided upon completion of the enquiry.',
   '4. You are hereby directed to report for duty to the Site In-charge, Umrer OCM, on 28 December 2026. Your ID card and any other items handed over at the time of suspension will be returned to you when you report.']);
  const cleared=letter('REV',{...base,revokeOutcome:'CLEARED',revTreatment:'DUTY'},[SAFETY]);
  sound(cleared);
  expect(cleared.paras[1]).toBe('2. The domestic enquiry has been completed, and the charges against you have not been proved. The Management has therefore decided to revoke your suspension with effect from 28 December 2026.');
  expect(cleared.paras[2]).toBe('3. The period of suspension will be treated as on duty, and you will be paid full wages for the same, after adjustment of the subsistence allowance already paid.');
  const penalty=letter('REV',{...base,revokeOutcome:'PENALTY',revPenalty:'stoppage of one increment',revTreatment:'SUSP'},[SAFETY]);
  sound(penalty);
  expect(penalty.paras[1]).toBe('2. The domestic enquiry has been completed, and the Management has decided to impose upon you the penalty of stoppage of one increment. Your suspension stands revoked with effect from 28 December 2026.');
  expect(penalty.paras[2]).toBe('3. The period of suspension will be treated as suspension, and no wages other than the subsistence allowance already paid will be payable for the same.');
  expect(letter('REV',{...base,revokeOutcome:'CLEARED',revTreatment:'LEAVE'},[SAFETY]).paras[2])
   .toBe('3. The period of suspension will be adjusted against the leave due to you, and the balance, if any, will be treated as leave without pay.');
 });

 it('closure letter, each outcome',()=>{
  const base={letterDate:'2026-11-24',prevRef:'CML/HR/SCN/2026-27/0015',prevDate:'2026-11-20',closeReplyDate:'2026-11-21'};
  const l=letter('CLO',{...base,closureOutcome:'ACCEPTED'},[SAFETY]);
  sound(l);
  expect(l.subject).toBe('Subject: Closure of Disciplinary Case');
  expect(l.paras).toEqual([
   '1. By the above letter, you were called upon to explain the charge of violation of safety rules. Your explanation dated 21 November 2026 has been examined.',
   '2. The Management has found your explanation satisfactory and has decided to close the matter without any further action.',
   '3. A copy of this letter is being placed in your personal file.']);
  expect(letter('CLO',{...base,closureOutcome:'CAUTION'},[SAFETY]).paras[1])
   .toBe('2. The Management has accepted your explanation and has decided to close the matter. You are, however, cautioned to exercise due care in future and to ensure that such a lapse does not recur.');
  const clear=letter('CLO',{...base,closureOutcome:'NOTPROVED',enquiryReportDate:'2026-12-15'},[SAFETY]);
  sound(clear);
  expect(clear.paras.slice(0,2)).toEqual([
   '1. A domestic enquiry was held into the charge of violation of safety rules against you. As per the Enquiry Report dated 15 December 2026, the charges against you have not been proved.',
   '2. The Management has therefore decided to close the matter, and no action will be taken against you.']);
 });

 it('termination letter: dismissal, discharge, probation and performance',()=>{
  const enquiry={letterDate:'2026-12-24',prevRef:'CML/HR/SSC/2026-27/0003',prevDate:'2026-12-16',replyStatus:'Reply received – not satisfactory',replyDate:'2026-12-21',
   enquiryReportDate:'2026-12-15',enquiryBy:'Mr. A. Deshmukh, Enquiry Officer',lastWorkingDate:'2026-12-24',noticeOption:'NONE',approval:'Approved'};
  const l=letter('TER',{...enquiry,terminationType:'DIS'},[SAFETY,SPEED]);
  sound(l);
  expect(l.subject).toBe('Subject: Dismissal from Service');
  expect(l.reference).toBe('Reference: Second Show Cause Notice No. CML/HR/SSC/2026-27/0003 dated 16 December 2026');
  expect(l.paras).toEqual([
   '1. You were charged with violation of safety rules and negligence of duty. A domestic enquiry was held by Mr. A. Deshmukh, Enquiry Officer, in which you were given full opportunity to defend yourself. As per the Enquiry Report dated 15 December 2026, the charges against you stand proved.',
   '2. You were thereafter informed of the proposed punishment and were given an opportunity to reply. Your reply dated 21 December 2026 has been examined and has not been found satisfactory.',
   '3. Having considered the Enquiry Report, your submissions and your past record, the Management has decided to dismiss you from service with effect from the close of working hours on 24 December 2026.',
   expect.stringMatching(/^4\. You are required to hand over the following Company property to the Human Resources Department immediately: ID card and PPE \/ uniform\.$/),
   '5. Your full and final settlement will be paid within the time required by law, upon completion of the clearance formalities. You are requested to contact the Human Resources Department for the same.']);
  const discharge=letter('TER',{...enquiry,terminationType:'DSC',replyStatus:'No reply received',replyDate:''},[SAFETY]);
  sound(discharge);
  expect(discharge.subject).toBe('Subject: Discharge from Service');
  expect(discharge.paras[1]).toBe('2. You were thereafter informed of the proposed punishment and were given an opportunity to reply. You did not submit any reply within the time allowed.');
  expect(discharge.paras[2]).toContain('has decided to discharge you from service with effect from');
  const probation=letter('TER',{letterDate:'2026-12-24',terminationType:'PROB',lastWorkingDate:'2026-12-24',noticeOption:'PAY',noticePeriod:'1 month',approval:'Approved'});
  sound(probation);
  expect(probation.subject).toBe('Subject: Termination of Services during Probation');
  expect(probation.paras.slice(0,3)).toEqual([
   '1. You joined the services of the Company on 25 June 2026 and were placed on probation in terms of your appointment. Your performance and conduct during the period of probation have been reviewed and have not been found satisfactory.',
   '2. Accordingly, the Management has decided to terminate your services with effect from the close of working hours on 24 December 2026.',
   '3. You will be paid 1 month’s wages in lieu of notice.']);
  const performance=letter('TER',{letterDate:'2026-12-24',terminationType:'PERF',lastWorkingDate:'2027-01-23',noticeOption:'SERVE',noticePeriod:'1 month',approval:'Approved',
   performanceDetails:'You were counselled on 2 November 2026 and 1 December 2026.'});
  sound(performance);
  expect(performance.subject).toBe('Subject: Termination of Services');
  expect(performance.paras.slice(0,3)).toEqual([
   '1. Your performance has been reviewed and has been found to be below the required standard. You were counselled on 2 November 2026 and 1 December 2026.',
   '2. As there has been no satisfactory improvement despite these opportunities, the Management has decided to terminate your services with effect from the close of working hours on 23 January 2027.',
   '3. This letter shall be treated as 1 month’s notice, and you are required to work until your last working day.']);
 });

 it('extension letter',()=>{
  const l=letter('EXT',{letterDate:'2026-12-23',designation:'HMV Driver',department:'Logistics',probationMonths:'6',probationDue:'2026-12-24',evalDate:'2026-12-21',
   extendMonths:'3',extendReason:'Training not completed',improveAreas:'completion of the HMV safety training, and reporting on time for every shift'});
  sound(l);
  expect(l.subject).toBe('Subject: Extension of Probation Period');
  expect(l.paras).toEqual([
   '1. You joined the services of the Company on 25 June 2026 as HMV Driver in the Logistics Department, and were placed on probation for a period of 6 months. Your probation was due to end on 24 December 2026.',
   '2. Your performance and conduct during the period of probation have been reviewed in the probation evaluation dated 21 December 2026. You have not yet completed the required training.',
   '3. Accordingly, your period of probation is hereby extended by 3 months, from 25 December 2026 to 24 March 2027.',
   '4. During the extended period, you are expected to improve in the following areas: completion of the HMV safety training, and reporting on time for every shift.',
   '5. Your performance will be reviewed again at the end of the extended period. Should it not be found satisfactory, your services are liable to be terminated. All other terms and conditions of your appointment remain unchanged.']);
 });

 it('confirmation letter keeps the company’s own format',()=>{
  const l=letter('CNF',{letterDate:'2026-12-23',probationMonths:'6',probationDue:'2026-12-24',confirmFrom:'2026-12-25'});
  expect(l.blanks).toEqual([]);
  expect(l.all).not.toMatch(/undefined|NaN/);
  expect(l.all).toContain('25 December 2026');
 });

 it('the office copy has the acknowledgement of receipt',()=>{
  const l=letter('WRN',{letterDate:'2026-12-23',warningLevel:'FIRST'},[SAFETY],'office');
  expect(l.all).toContain('OFFICE COPY');
  expect(l.all).toContain('Received by the employee');
 });

 it('a Hindi letter is numbered and its reference stands above the salutation too',()=>{
  const l=letter('CHS',{letterLang:'hi',letterDate:'2026-11-25',prevRef:'CML/HR/SCN/2026-27/0015',prevDate:'2026-11-20',replyStatus:'Reply received – not satisfactory',replyDate:'2026-11-21',replyWithin:'7'},[SAFETY,SPEED]);
  expect(l.reference).toContain('CML/HR/SCN/2026-27/0015');
  expect(l.paras.length).toBeGreaterThan(3);
  l.paras.forEach((para,i)=>expect(para.startsWith(`${i+1}. `)).toBe(true));
  expect(l.box.querySelector('.np .refl')).toBeNull();
 });

 it('makes no call outside HR Pulse for fonts and holds no sample people',()=>{
  expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
  expect(html).not.toMatch(/Ramesh Kumar|Sunil Das|const SAMPLE/);
 });
});

describe('Official Correspondence: the employee from Employee Master',()=>{
 afterEach(()=>vi.unstubAllGlobals());
 const row={employeeId:'CMLL12752',name:'Bansh Kumar Patel',region:'NCL',site:'Dudhichua OB East',department:'DRIVER',designation:'Water tanker driver',
  contact:'9876543210',email:'',status:'ACTIVE',sourceValues:{JOININGDATE:'25-06-2026',PERMANENTADDRESS:'Village Example, Singrauli'}};
 const answer=(rows:unknown[])=>vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({rows}),{status:200,headers:{'Content-Type':'application/json'}})));

 it('fills the form’s details from the line',()=>{
  expect(letterEmployee(row)).toEqual({id:'CMLL12752',name:'Bansh Kumar Patel',designation:'Water tanker driver',department:'DRIVER',location:'NCL',
   siteName:'Dudhichua OB East',dateOfJoining:'2026-06-25',address:'Village Example, Singrauli',email:'',mobile:'9876543210'});
  expect(letterEmployee({...row,region:'',site:'Nagpur Corporate Office'})).toMatchObject({location:'CO',siteName:''});
  expect(letterEmployee({...row,sourceValues:{JOININGDATE:'5/1/19'}}).dateOfJoining).toBe('');
 });
 it('finds CMPL, CMLL and a bare number as one person, and prefers the line that has not left',async()=>{
  answer([{...row,employeeId:'CMLL99'},{...row,status:'LEFT',site:'Jayant OB'},row]);
  expect((await findLetterEmployee('grant','cmpl012752'))?.siteName).toBe('Dudhichua OB East');
 });
 it('never picks between two people on one number, a trial line or nobody',async()=>{
  answer([row,{...row,name:'Somebody Else'}]);
  expect(await findLetterEmployee('grant','12752')).toBeNull();
  answer([{...row,source:'trial'}]);
  expect(await findLetterEmployee('grant','12752')).toBeNull();
  expect(await findLetterEmployee('grant','no number')).toBeNull();
 });
});
