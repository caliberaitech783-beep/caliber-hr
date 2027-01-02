import {saveExcel} from './excelFiles';
import {BULK_MAX,NEEDS_APPROVAL,type LetterType} from '../server/letter-rules.mjs';
import {TYPES,typeName} from './letters';

/* The Excel of bulk letters (owner, 2 Jan 2027: "I want all the columns and the details and the option which are there in a single
   individual form in an Excel … the exact letter as after filling the individual form"): one format a letter type, with a column for
   every box of the letter form (public/official-correspondence.html). `key` is the box: its name, "name:value" for a tick box
   (`tick`), "c2.date" for a box of the second charge. Letters.test.tsx fails when the form has a box without a column. */
export type Section='emp'|'let'|'charge'|'lang'|'sign'|'del'|'app';
export const SECTIONS:[Section,string][]=[['emp','Employee details'],['let','Letter details'],['charge','Charges'],['lang','Languages'],['sign','Signature and copies'],['del','Delivery and print'],['app','Approval (kept in the draft)']];
type Option=[string,string];
export type Column={key:string;label:string;also?:string[];kind:'date'|'time'|'list'|'text'|'long'|'number';section:Section;hint?:string;must?:boolean;tick?:boolean;options?:Option[]};
const list=(...values:string[]):Option[]=>values.map(v=>[v,v]),YESNO:Option[]=[['yes','Yes'],['no','No']];
const MISCONDUCT=list('Unauthorised absence','Habitual late coming','Negligence of duty','Violation of safety rules','Accident due to negligence','Insubordination / refusal to follow instructions',
 'Misbehaviour / fighting at the workplace','Under the influence of alcohol or drugs at work','Damage to company property','Theft / fraud / dishonesty','Other');
const WITHIN:Option[]=[['1','24 hours'],['2','48 hours'],['3','3 days'],['7','7 days']];
export const LANGUAGES:Option[]=[['en','English'],['hi','Hindi'],['mr','Marathi'],['or','Odia'],['ta','Tamil'],['te','Telugu'],['bn','Bengali']];
const MASTER='Blank = taken from Employee Master',STEP2='Blank = the value of step 2 on the screen',HISTORY='Blank = taken from the employee’s history',DRAFT='Goes into the draft';

const box=(section:Section)=>(key:string,label:string,kind:Column['kind'],more:Partial<Column>={}):Column=>({key,label,kind,section,...more});
const emp=box('emp'),det=box('let'),sign=box('sign'),del=box('del'),app=box('app');
const pick=(key:string,label:string,options:Option[],more:Partial<Column>={})=>det(key,label,'list',{options,...more});
const need={must:true},tick=(section:Section,key:string,label:string,yes=false):Column=>({key,label,kind:'list',section,tick:true,options:YESNO,hint:`Blank = ${yes?'Yes':'No'}, as in the single form`});

const EMPLOYEE:Column[]=[emp('salutation','Mr. / Ms.','list',{also:['Salutation'],options:list('Mr.','Ms.'),hint:MASTER}),emp('employeeName','Employee name','text',{hint:MASTER}),emp('designation','Designation','text',{hint:MASTER}),
 emp('department','Department','text',{hint:MASTER}),emp('location','Location','list',{hint:MASTER,options:[['HO','Head Office'],['CO','Corporate Office'],['WCL','WCL site'],['NCL','NCL site']]}),emp('siteName','Site / project name','text',{hint:MASTER}),
 emp('siteAddress','Site office address','text',{hint:'Printed in the footer'}),emp('dateOfJoining','Date of joining','date',{hint:MASTER}),emp('email','Email','text',{hint:MASTER}),emp('mobile','Mobile','text',{hint:MASTER}),emp('address','Address','text',{hint:MASTER}),
 emp('language','Summary in employee’s language','list',{hint:'Blank = no summary',options:[['en','None'],...LANGUAGES.slice(1)]})];
const FIRST:Column[]=[det('refNo','Letter ref. no.','text',{hint:'Blank = the next number, by itself'}),det('letterDate','Letter date','date',{hint:STEP2}),det('backdateReason','Reason for backdating','text',{hint:'Needed when the letter date is earlier than today'})];
const LANG:Column[]=[{key:'letterLang',label:'Employee copy language',also:['Language'],kind:'list',section:'lang',options:LANGUAGES,hint:STEP2},{key:'officeLang',label:'Office copy language',kind:'list',section:'lang',options:LANGUAGES.slice(0,2),hint:STEP2}];
const SIGN:Column[]=[sign('issuerId','Signed by emp. ID','text',{hint:'Name and designation are filled from this ID'}),sign('issuerName','Signed by: name','text',{hint:STEP2}),sign('issuerDesignation','Signed by: designation','text',{hint:STEP2}),
 {...tick('sign','addSeal:on','Print the company seal'),hint:'Blank = Yes when the seal picture is uploaded in step 2'}];
const COPY=[tick('sign','cc:HOD','Copy to: HOD',true),tick('sign','cc:Site in-charge','Copy to: Site in-charge',true),tick('sign','cc:Payroll / Accounts','Copy to: Payroll / Accounts'),tick('sign','cc:Security','Copy to: Security'),tick('sign','cc:Personal file','Copy to: Personal file',true)];
export const MODES=['By hand','Registered post','Speed post','Email','Displayed on notice board'];
const DELIVERY:Column[]=[del('deliveryMode','Mode of delivery','list',{options:list(...MODES),hint:STEP2}),del('dispatchNo','Postal / dispatch no.','text',{hint:'For post or courier'}),tick('del','refused:on','Refused to accept'),
 del('witness1','Witness 1','text',{hint:'Needed for “refused” or notice board'}),del('witness2','Witness 2','text',{hint:'Needed for “refused” or notice board'}),tick('del','copyEmployee:on','Print employee copy',true),tick('del','copyOffice:on','Print office copy',true)];
const APPROVAL=[app('approverId','Approver emp. ID','text',{hint:DRAFT}),app('approverName','Approver name','text',{hint:DRAFT}),app('approverDesignation','Approver designation','text',{hint:DRAFT}),app('approvalRemarks','Approval remarks','text',{hint:DRAFT})];
const PROPERTY=[tick('let','property:ID card','To return: ID card',true),tick('let','property:PPE / uniform','To return: PPE & uniform',true),tick('let','property:vehicle / equipment keys','To return: Vehicle / equipment keys'),tick('let','property:tools','To return: Tools'),
 tick('let','property:company SIM / phone','To return: SIM / phone'),tick('let','property:documents and logbooks','To return: Documents & logbooks')];
const EVIDENCE=[tick('let','evidence:the supervisor’s report','Based on: Supervisor’s report'),tick('let','evidence:CCTV footage','Based on: CCTV footage'),tick('let','evidence:the GPS / speed log','Based on: GPS / speed log'),tick('let','evidence:the accident report','Based on: Accident report'),
 tick('let','evidence:attendance records','Based on: Attendance records'),tick('let','evidence:witness statements','Based on: Witness statements'),det('evidenceOther','Based on: other','text'),tick('let','encloseEvidence:on','Based on: copies enclosed')];
const HEARING=tick('let','hearing:on','Personal hearing offered',true),REPLY=pick('replyWithin','Reply within',WITHIN,need);
const EARLIER=[det('prevRef','Earlier letter ref. no.','text',{hint:HISTORY}),det('prevDate','Earlier letter date','date',{hint:HISTORY})];
const ANSWER=[pick('replyStatus','Employee’s reply',list('Reply received – not satisfactory','No reply received'),{also:['Employee reply'],hint:HISTORY}),det('replyDate','Reply date','date',{hint:HISTORY})];
const REPORT=(hint='',by=hint)=>[det('enquiryReportDate','Enquiry report date','date',hint?{hint}:need),det('enquiryBy','Enquiry officer','text',by?{hint:by}:{})];
const RATE:Option[]=[['4','4 – Excellent'],['3','3 – Good'],['2','2 – Average'],['1','1 – Poor'],['0','0 – Not acceptable']];
const PROBATION=[det('evalRef','Probation evaluation no.','text'),det('evalDate','Evaluation date','date'),det('evalScore','Evaluation score','text',{hint:'Blank = added up from the six ratings'}),
 ...([['progressInWork','Progress in work'],['abilityToLearn','Ability to learn'],['initiativeDisplayed','Initiative displayed'],['communicationSkill','Communication skill'],['behaviourConduct','Behaviour & conduct in general'],['punctualityRegularity','Punctuality & regularity']]).map(([k,label])=>pick('r_'+k,'Rating: '+label,RATE)),
 det('daysAbsent','Days absent','number'),det('lateMarks','Late marks','number'),pick('disciplinary','Disciplinary record',list('None','Verbal warning','Written warning','Show cause notice','Accident / safety incident','Suspension')),
 pick('training','Induction & safety training',list('Completed','Partially completed','Not completed')),det('appraiserName','Appraiser','text'),pick('recommendation','Recommendation',[['Confirm','Confirm'],['Extend','Extend probation'],['Terminate','Terminate']]),
 det('strengths','Key strengths','long'),det('evalRemarks','Overall remarks','long',{hint:'Needed when a rating is Poor or Not acceptable'}),pick('probationMonths','Probation period',[['3','3 months'],['6','6 months']],{hint:'Blank = 6 months'}),det('probationDue','Probation due date','date',need)];
/** Each letter's own boxes, between the letter date and the charges. */
const OWN:Record<LetterType,Column[]>={
 ABS:[det('absentSince','Absent since','date',{also:['Absent from'],...need}),pick('reportWithin','Report within',WITHIN.slice(1),need),det('reportTo','Report to','text'),det('contactAttempts','Attempts to contact','text')],
 WRN:[pick('warningLevel','Warning level',[['FIRST','Warning'],['FINAL','Final warning']],need)],
 SCN:[...EVIDENCE,HEARING,REPLY],CHS:[...EARLIER,...ANSWER,...EVIDENCE,HEARING,REPLY],
 ENQ:[...EARLIER,...ANSWER,det('enquiryOn','Enquiry date','date',need),det('enquiryTime','Time','time',{also:['Enquiry time'],...need}),det('enquiryVenue','Venue','text',need),det('enquiryOfficer','Enquiry officer','text',need),det('presentingOfficer','Presenting officer','text')],
 SSC:[...EARLIER,...ANSWER,...REPORT(),pick('findings','Findings',[['ALL','All charges proved'],['SOME','Some charges proved']],need),det('chargesProved','Charges proved','text',{hint:'Needed when only some are proved'}),
  pick('punishment','Proposed punishment',[['WARN','Warning'],['INCR','Stoppage of one increment'],['SUSP','Suspension'],['DSC','Discharge from service'],['DIS','Dismissal from service']],need),pick('punishDays','Suspension days',list('3','4','7'),{hint:'Needed for a suspension'}),REPLY],
 SUS:[...EARLIER,...ANSWER,...REPORT('Needed in some cases'),pick('suspensionType','Suspension type',[['PENDING','Pending enquiry'],['PENALTY','As a penalty']],need),det('suspendFrom','Suspended from','date',need),
  pick('suspendDays','Period',[['UFO','Until further orders'],['3','3 days'],['4','4 days'],['7','7 days'],['15','15 days'],['30','30 days']],{also:['Suspension period'],...need}),...EVIDENCE,...PROPERTY],
 REV:[...EARLIER,det('revSuspendedFrom','Suspended from','date',{hint:HISTORY}),det('revokeFrom','Revoked from','date',need),pick('revokeOutcome','Reason',[['CONTINUES','Revoked – enquiry still going on'],['CLEARED','Enquiry completed – charges not proved'],['PENALTY','Enquiry completed – penalty imposed']],need),
  det('revPenalty','Penalty imposed','text',{hint:'Needed when a penalty is imposed'}),pick('revTreatment','Suspension period',[['DUTY','Treated as on duty – full wages'],['LEAVE','Adjusted against leave due'],['SUSP','Treated as suspension – subsistence only']]),det('revReportTo','Report to','text')],
 CLO:[...EARLIER,pick('closureOutcome','Outcome',[['ACCEPTED','Reply accepted – no action'],['CAUTION','Closed with a caution'],['NOTPROVED','Charges not proved in enquiry']],need),det('closeReplyDate','Employee’s reply date','date',{also:['Reply date'],hint:HISTORY}),...REPORT('Only for “charges not proved”')],
 TER:[pick('terminationType','Termination type',[['DIS','Dismissal – misconduct proved'],['DSC','Discharge – misconduct proved'],['PROB','During probation'],['PERF','Unsatisfactory performance']],need),det('lastWorkingDate','Last working date','date',need),...EARLIER,...ANSWER,...REPORT('Only for dismissal or discharge'),
  det('performanceDetails','Performance issues','long',{hint:'Needed for unsatisfactory performance'}),pick('noticeOption','Notice',[['PAY','Wages in lieu of notice'],['SERVE','Notice period to be served'],['NONE','No notice']],need),pick('noticePeriod','Notice period',list('1 month','15 days','7 days','1 day'),{hint:'Needed unless “No notice”'}),
  ...EVIDENCE.map(c=>({...c,hint:'Only for dismissal or discharge'})),...PROPERTY],
 CNF:[...PROBATION,det('confirmFrom','Confirmed from','date',{hint:'Blank = worked out by the form'})],
 EXT:[...PROBATION,...EARLIER,pick('wasExtended','Earlier extension',list('No','Yes')),tick('let','mentionScore:on','Mention the score in the letter'),tick('let','showRatings:on','Add the rating table to the letter',true),
  pick('extendMonths','Extended by',[['3','3 months'],['6','6 months']],need),pick('extendReason','Reason',list('Performance below standard','Attendance / punctuality','Conduct / discipline','Training not completed','Needs more time to assess'),{also:['Extension reason'],...need}),det('improveAreas','Areas to improve','long')]};
/** Charges in the Excel; more are added under View / edit (the form itself takes any number). */
export const CHARGES=3,CHARGES_MAX=20;
const NO_CHARGE:LetterType[]=['ABS','CNF','EXT'],CHARGE_NEEDED:LetterType[]=['WRN','SCN'];
/** The letters to which the form itself lets HR add charges; the others take them from the earlier letter. */
export const ADD_CHARGE:LetterType[]=['WRN','SCN','CHS','SUS','TER'];
function chargeColumns(type:LetterType,many:number):Column[]{
 const own=CHARGE_NEEDED.includes(type);
 return Array.from({length:many},(_,i)=>i+1).flatMap(n=>{
  const must=own&&n===1,blank=n===1?(own?undefined:HISTORY):own?'Only for a second or third charge':'Blank = as in the earlier letter',old=(...words:string[])=>n===1?{also:words}:{};
  const one=(k:string,label:string,kind:Column['kind'],more:Partial<Column>):Column=>({key:`c${n}.${k}`,label:`Charge ${n}: ${label}`,kind,section:'charge',...more});
  return [one('misconduct','misconduct','list',{...old('Misconduct'),options:MISCONDUCT,must,hint:blank}),one('date','date','date',{...old('Incident date','Date of incident'),must,hint:blank}),
   one('place','place','text',{...old('Place'),hint:'Site, vehicle no., area'}),one('details','what happened','long',{...old('What happened','Details'),must,hint:'Start with “you…”'})];
 });
}
const made=new Map<string,Column[]>();
/** Every column of a letter's Excel after the Employee ID, in the order of the sections. */
export function columnsOf(type:LetterType,charges=CHARGES):Column[]{
 const at=type+charges;
 if(!made.has(at))made.set(at,[...EMPLOYEE,...FIRST,...OWN[type],...(NO_CHARGE.includes(type)?[]:chargeColumns(type,charges)),...LANG,...SIGN,...(type==='CNF'?[]:COPY),...DELIVERY,...(NEEDS_APPROVAL.includes(type)?APPROVAL:[])]);
 return made.get(at)!;
}
/** How many charges these values fill. */
export const chargesIn=(values:Record<string,string>)=>Math.max(0,...Object.keys(values).filter(k=>values[k]).map(k=>+(/^c(\d+)\./.exec(k)?.[1]||0)));
/** The boxes of the letter form that the columns fill, as LetterForm.makeLetter takes them. */
export function boxesOf(type:LetterType,value:(key:string)=>string){
 const fields:Record<string,string|boolean>={},charges:(Record<string,string>|null)[]=[];
 for(const {key,tick:isTick} of columnsOf(type,CHARGES_MAX)){
  const v=value(key),charge=/^c(\d+)\.(\w+)$/.exec(key);if(!v)continue;
  if(charge){const n=+charge[1]-1;while(charges.length<=n)charges.push(null);(charges[n]??={})[charge[2]]=v;}
  else fields[key]=isTick?v==='yes':v;
 }
 return {fields,charges};
}
/** Said under the columns: where the earlier letter comes from, or that only drafts are made. */
export const RULE:Partial<Record<LetterType,string>>={
 CHS:'The show cause notice, its charges and the reply are taken from each employee’s history. Fill a charge only to change it or to add one.',
 ENQ:'The charge sheet is taken from each employee’s history. An employee with no charge sheet is held.',SSC:'The charge sheet is taken from each employee’s history. An employee with no charge sheet is held.',
 REV:'The suspension order is taken from each employee’s history. An employee with no suspension order is held.',CLO:'The notice being closed is taken from each employee’s history. An employee with no open notice is held.',
 SUS:'Bulk prepares these as drafts. Each one is approved and issued from the single form (Letter register › Drafts to approve).',TER:'Bulk prepares these as drafts. Each one is approved and issued from the single form (Letter register › Drafts to approve). A dismissal or discharge needs the second show cause notice in the employee’s history.'};

const key=(value:unknown)=>String(value??'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]/g,'');
const pad=(n:number)=>String(n).padStart(2,'0');
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
/** A day read without guessing: an Excel date, 2026-12-28, 28-12-2026 (day first) or 28 Dec 2026. null = cannot be read. */
export function readDay(value:unknown):string|null{
 if(typeof value==='number'&&value>20000&&value<80000)return new Date(Math.floor(value)*864e5-25569*864e5).toISOString().slice(0,10);
 const text=String(value??'').trim();if(!text)return '';
 let y=0,m=0,d=0,found=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
 if(found)[y,m,d]=[+found[1],+found[2],+found[3]];
 else if((found=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text)))[d,m,y]=[+found[1],+found[2],+found[3]];
 else if((found=/^(\d{1,2})[-\s]([a-z]{3,9})[-\s,]+(\d{4})$/i.exec(text)))[d,m,y]=[+found[1],MONTHS.indexOf(found[2].slice(0,3).toLowerCase())+1,+found[3]];
 const day=`${y}-${pad(m)}-${pad(d)}`;
 return m>=1&&m<=12&&d>=1&&new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10)===day?day:null;
}
function readTime(value:unknown):string|null{
 if(typeof value==='number'&&value>=0&&value<1){const minutes=Math.round(value*1440);return `${pad(Math.floor(minutes/60)%24)}:${pad(minutes%60)}`;}
 const text=String(value??'').trim();if(!text)return '';
 const found=/^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([ap])?\.?\s*m?\.?$/i.exec(text);if(!found)return null;
 let hour=+found[1];const minute=+(found[2]||0);if(!found[2]&&!found[3])return null;
 if(found[3]){if(hour<1||hour>12)return null;hour=hour%12+(/p/i.test(found[3])?12:0);}
 return hour<24&&minute<60?`${pad(hour)}:${pad(minute)}`:null;
}
export function readCell(column:Column,value:unknown):string|null{
 if(column.kind==='date')return readDay(value);
 if(column.kind==='time')return readTime(value);
 const text=String(value??'').replace(/\s+/g,' ').trim();
 if(column.kind==='number')return !text||/^\d{1,5}$/.test(text)?text:null;
 if(column.kind!=='list'||!text)return text;
 const wanted=key(text),found=column.options!.find(([v,label])=>key(label)===wanted||key(v)===wanted);
 return found?found[0]:null;
}
export const shownValue=(column:Column,value:string)=>column.kind==='list'?column.options!.find(([v])=>v===value)?.[1]||value:column.kind==='date'&&/^\d{4}-/.test(value)?value.split('-').reverse().join('-'):value;

export type FileRow={line:number;id:string;values:Record<string,string>;bad:Record<string,string>};
const ID_HINT='Needed, as in Employee Master',WHY='Why it was left out';
const isId=(cell:unknown)=>['employeeid','empid','employeecode','empcode','employeeno'].includes(key(cell));
/** The lines of a file given as rows of cells. The heading line is the first that names the Employee ID; a file of the first format (7 to 11 columns) is read too. */
export function readRows(rows:unknown[][],type:LetterType){
 const columns=columnsOf(type,CHARGES_MAX),names=new Map<string,Column>();
 for(const c of columns)for(const label of [...(c.also||[])])names.set(key(label),c);
 for(const c of columns)names.set(key(c.label),c);
 const at=rows.slice(0,20).findIndex(row=>row.some(isId));
 if(at<0)throw new Error('No “Employee ID” heading was found. Use the Excel of this letter.');
 const places=rows[at].map(cell=>isId(cell)?'id':names.get(key(cell))),unread=rows[at].map(cell=>String(cell??'').trim()).filter((cell,i)=>cell&&!places[i]&&cell!==WHY);
 const missing=columns.filter(c=>c.must&&!places.includes(c)).map(c=>c.label),twice=columns.filter(c=>places.filter(p=>p===c).length>1).map(c=>c.label);
 if(twice.length)throw new Error(`The file has the column “${twice[0]}” twice. Keep one.`);
 const out:FileRow[]=[];
 rows.slice(at+1).forEach((row,index)=>{
  if(!row.some(cell=>String(cell??'').trim())||places.some((p,i)=>p==='id'&&key(row[i])===key(ID_HINT)))return;
  const one:FileRow={line:at+index+2,id:'',values:{},bad:{}};
  places.forEach((place,i)=>{
   if(place==='id')one.id=String(row[i]??'').trim();
   else if(place){const value=readCell(place,row[i]);if(value===null)one.bad[place.key]=String(row[i]);else if(value)one.values[place.key]=value;}
  });
  out.push(one);
 });
 if(!out.length)throw new Error('The file has no employee line under the headings.');
 if(out.length>BULK_MAX)throw new Error(`The file has ${out.length} employees. Import up to ${BULK_MAX} at a time.`);
 return {rows:out,missing,unread};
}
export async function readLetterFile(file:File,type:LetterType){
 if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
 if(file.size>3_000_000)throw new Error('Choose an Excel file smaller than 3 MB.');
 const {read,utils}=await import('xlsx'),book=read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:false}),other=TYPES.find(([t,name])=>t!==type&&book.SheetNames.includes(name));
 if(!book.SheetNames.length)throw new Error('The Excel file has no worksheet.');
 if(other&&!book.SheetNames.includes(typeName(type)))throw new Error(`This Excel is for the ${other[1].toLowerCase()}. Choose that letter in step 1, or use the Excel of the ${typeName(type).toLowerCase()}.`);
 const sheet=book.Sheets[book.SheetNames.find(name=>name===typeName(type))||book.SheetNames[0]];
 return readRows(utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:''}),type);
}
export type FileLine={id:string;values:Record<string,string>;reason?:string};
/** The Excel of a letter type: blank, with employees filled in, or the lines left out with why. Line 1 the sections, line 2 the columns, line 3 what a blank cell means. */
export async function letterTemplate(type:LetterType,lines:FileLine[]=[]){
 const ExcelJS=(await import('exceljs')).default,book=new ExcelJS.Workbook(),why=lines.some(l=>l.reason),sheet=book.addWorksheet(typeName(type).slice(0,31)),lists=book.addWorksheet('Lists',{state:'hidden'});
 const columns:Column[]=[{key:'',label:'Employee ID',kind:'text',section:'emp',must:true,hint:ID_HINT},...columnsOf(type,Math.max(CHARGES,...lines.map(l=>chargesIn(l.values))))],names=Object.fromEntries(SECTIONS);
 const fill=(argb:string)=>({type:'pattern' as const,pattern:'solid' as const,fgColor:{argb}}),white={argb:'FFFFFFFF'},from=(c:Column,i:number)=>!i||columns[i-1].section!==c.section;
 sheet.addRow([...columns.map((c,i)=>from(c,i)?names[c.section]:''),...(why?['']:[])]);
 sheet.addRow([...columns.map(c=>c.label),...(why?[WHY]:[])]);
 sheet.addRow([...columns.map(c=>c.hint||(c.must?'Needed':'')),...(why?['']:[])]);
 lines.forEach(line=>sheet.addRow([...columns.map(c=>{const v=c.key?line.values[c.key]||'':line.id;return c.kind==='date'&&/^\d{4}-\d\d-\d\d$/.test(v)?new Date(v+'T00:00:00Z'):c.kind==='number'&&/^\d+$/.test(v)?+v:shownValue(c,v);}),...(why?[line.reason||'']:[])]));
 const wide=columns.length+(why?1:0),last=BULK_MAX+3;
 for(let i=1;i<=wide;i++){
  const c=columns[i-1],band=sheet.getCell(1,i),head=sheet.getCell(2,i),note=sheet.getCell(3,i),must=!!c?.must;
  band.fill=fill('FF3F2182');band.font={bold:true,color:white};if(c&&from(c,i-1)&&i>1)band.border={left:{style:'medium',color:white}};
  head.fill=fill(must?'FF6A2DB8':'FFE9DFF7');head.font={bold:true,color:must?white:{argb:'FF2B1B45'}};head.alignment={wrapText:true,vertical:'middle'};
  note.font={italic:true,size:9,color:{argb:'FF5F5875'}};note.alignment={wrapText:true,vertical:'top'};
 }
 sheet.getRow(2).height=34;sheet.getRow(3).height=40;sheet.views=[{state:'frozen',ySplit:3,xSplit:1}];
 const sources=new Map<Option[],string>(),rules=(sheet as unknown as {dataValidations:{add(range:string,rule:object):void}}).dataValidations;
 columns.forEach((c,i)=>{
  const column=sheet.getColumn(i+1);column.width=!i?16:c.kind==='long'?50:c.kind==='date'||c.kind==='time'||c.kind==='number'?15:24;
  // Words stay words: “12 / 24” must not become a date, nor a long dispatch no. a power of ten.
  for(let row=4;row<=Math.max(last,lines.length+3);row++)if(c.kind!=='list')sheet.getCell(row,i+1).numFmt=c.kind==='date'?'dd-mm-yyyy':c.kind==='time'?'hh:mm':c.kind==='number'?'0':'@';
  if(c.kind!=='list')return;
  if(!sources.has(c.options!)){const n=sources.size+1,letter=lists.getColumn(n).letter;c.options!.forEach(([,label],at)=>{lists.getCell(at+1,n).value=label;});sources.set(c.options!,`Lists!$${letter}$1:$${letter}$${c.options!.length}`);}
  rules.add(`${column.letter}4:${column.letter}${last}`,{type:'list',allowBlank:true,formulae:[sources.get(c.options!)!],showErrorMessage:true,errorTitle:c.label.slice(0,30),error:'Choose a value from the list, or leave the cell blank.'});
 });
 if(why)sheet.getColumn(wide).width=60;
 return await book.xlsx.writeBuffer() as ArrayBuffer;
}
export const downloadTemplate=async(type:LetterType,lines:FileLine[]=[],what=lines.length?'employees':'blank')=>saveExcel(`${typeName(type).replace(/ /g,'-')}-${what}`,await letterTemplate(type,lines));
