import {saveExcel} from './excelFiles';
import {BULK_MAX,type LetterType} from '../server/letter-rules.mjs';
import {typeName} from './letters';

/* The Excel of bulk letters: one format a letter type. `box` is the box of the letter form the column fills ('charge.x' = the charge). */
export type Column={key:string;label:string;also?:string[];kind:'date'|'time'|'list'|'text'|'long';must?:boolean;options?:[string,string][]};
const list=(...values:string[]):[string,string][]=>values.map(v=>[v,v]);
const MISCONDUCT=list('Unauthorised absence','Habitual late coming','Negligence of duty','Violation of safety rules','Accident due to negligence','Insubordination / refusal to follow instructions',
 'Misbehaviour / fighting at the workplace','Under the influence of alcohol or drugs at work','Damage to company property','Theft / fraud / dishonesty','Other');
const WITHIN:[string,string][]=[['1','24 hours'],['2','48 hours'],['3','3 days'],['7','7 days']];
const charge=(must=true):Column[]=>[{key:'charge.misconduct',label:'Misconduct',kind:'list',must,options:MISCONDUCT},{key:'charge.date',label:'Incident date',also:['Date of incident'],kind:'date',must},
 {key:'charge.place',label:'Place',kind:'text'},{key:'charge.details',label:'What happened',also:['Details'],kind:'long',must}];
const reply=(key='replyWithin',label='Reply within',options=WITHIN):Column=>({key,label,kind:'list',must:true,options});
const report:Column={key:'enquiryReportDate',label:'Enquiry report date',kind:'date'};
export const COLUMNS:Record<LetterType,Column[]>={
 ABS:[{key:'absentSince',label:'Absent since',also:['Absent from'],kind:'date',must:true},reply('reportWithin','Report within',WITHIN.slice(1)),{key:'reportTo',label:'Report to',kind:'text'},{key:'contactAttempts',label:'Attempts to contact',kind:'text'}],
 WRN:[{key:'warningLevel',label:'Warning level',kind:'list',must:true,options:[['FIRST','Warning'],['FINAL','Final warning']]},...charge()],
 SCN:[...charge(),reply()],
 CHS:[...charge(false),reply(),{key:'replyStatus',label:'Employee’s reply',also:["Employee's reply",'Employee reply'],kind:'list',options:list('Reply received – not satisfactory','No reply received')},{key:'replyDate',label:'Reply date',kind:'date'}],
 ENQ:[{key:'enquiryOn',label:'Enquiry date',kind:'date',must:true},{key:'enquiryTime',label:'Enquiry time',also:['Time'],kind:'time',must:true},{key:'enquiryVenue',label:'Venue',kind:'text',must:true},{key:'enquiryOfficer',label:'Enquiry officer',kind:'text',must:true},{key:'presentingOfficer',label:'Presenting officer',kind:'text'}],
 SSC:[{...report,must:true},{key:'enquiryBy',label:'Enquiry officer',kind:'text'},{key:'findings',label:'Findings',kind:'list',must:true,options:[['ALL','All charges proved'],['SOME','Some charges proved']]},{key:'chargesProved',label:'Charges proved',kind:'text'},
  {key:'punishment',label:'Proposed punishment',kind:'list',must:true,options:[['WARN','Warning'],['INCR','Stoppage of one increment'],['SUSP','Suspension'],['DSC','Discharge from service'],['DIS','Dismissal from service']]},
  {key:'punishDays',label:'Suspension days',kind:'list',options:list('3','4','7')},reply()],
 SUS:[{key:'suspensionType',label:'Suspension type',kind:'list',must:true,options:[['PENDING','Pending enquiry'],['PENALTY','As a penalty']]},{key:'suspendFrom',label:'Suspended from',kind:'date',must:true},
  {key:'suspendDays',label:'Period',also:['Suspension period'],kind:'list',must:true,options:[['UFO','Until further orders'],['3','3 days'],['4','4 days'],['7','7 days'],['15','15 days'],['30','30 days']]},...charge(false),report],
 REV:[{key:'revokeFrom',label:'Revoked from',kind:'date',must:true},{key:'revokeOutcome',label:'Reason',kind:'list',must:true,options:[['CONTINUES','Revoked – enquiry still going on'],['CLEARED','Enquiry completed – charges not proved'],['PENALTY','Enquiry completed – penalty imposed']]},
  {key:'revPenalty',label:'Penalty imposed',kind:'text'},{key:'revTreatment',label:'Suspension period',kind:'list',options:[['DUTY','Treated as on duty – full wages'],['LEAVE','Adjusted against leave due'],['SUSP','Treated as suspension – subsistence only']]},{key:'revReportTo',label:'Report to',kind:'text'}],
 CLO:[{key:'closureOutcome',label:'Outcome',kind:'list',must:true,options:[['ACCEPTED','Reply accepted – no action'],['CAUTION','Closed with a caution'],['NOTPROVED','Charges not proved in enquiry']]},{key:'closeReplyDate',label:'Employee’s reply date',also:["Employee's reply date",'Reply date'],kind:'date'},report],
 TER:[{key:'terminationType',label:'Termination type',kind:'list',must:true,options:[['DIS','Dismissal – misconduct proved'],['DSC','Discharge – misconduct proved'],['PROB','During probation'],['PERF','Unsatisfactory performance']]},{key:'lastWorkingDate',label:'Last working date',kind:'date',must:true},
  {key:'noticeOption',label:'Notice',kind:'list',must:true,options:[['PAY','Wages in lieu of notice'],['SERVE','Notice period to be served'],['NONE','No notice']]},{key:'noticePeriod',label:'Notice period',kind:'list',options:list('1 month','15 days','7 days','1 day')},report,{key:'performanceDetails',label:'Performance issues',kind:'long'}],
 CNF:[{key:'probationDue',label:'Probation due date',kind:'date',must:true},{key:'confirmFrom',label:'Confirmed from',kind:'date'}],
 EXT:[{key:'probationDue',label:'Probation due date',kind:'date',must:true},{key:'extendMonths',label:'Extended by',kind:'list',must:true,options:[['3','3 months'],['6','6 months']]},
  {key:'extendReason',label:'Extension reason',also:['Reason'],kind:'list',must:true,options:list('Performance below standard','Attendance / punctuality','Conduct / discipline','Training not completed','Needs more time to assess')},{key:'improveAreas',label:'Areas to improve',kind:'text'}]};
export const LANGUAGES:[string,string][]=[['en','English'],['hi','Hindi'],['mr','Marathi'],['or','Odia'],['ta','Tamil'],['te','Telugu'],['bn','Bengali']];
/** The columns every format has after its own. */
export const EVERY:Column[]=[{key:'letterLang',label:'Language',kind:'list',options:LANGUAGES},{key:'salutation',label:'Mr. / Ms.',also:['Salutation'],kind:'list',options:list('Mr.','Ms.')}];
export const columnsOf=(type:LetterType)=>[...COLUMNS[type],...EVERY];
/** Said under the columns: where the earlier letter comes from, or that only drafts are made. */
export const RULE:Partial<Record<LetterType,string>>={
 CHS:'The show cause notice, its charges and the reply are taken from each employee’s history. Fill the charge columns only to change them.',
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
 if(column.kind!=='list'||!text)return text;
 const wanted=key(text),found=column.options!.find(([v,label])=>key(label)===wanted||key(v)===wanted);
 return found?found[0]:null;
}
export const shownValue=(column:Column,value:string)=>column.kind==='list'?column.options!.find(([v])=>v===value)?.[1]||value:column.kind==='date'?value.split('-').reverse().join('-'):value;

export type FileRow={line:number;id:string;values:Record<string,string>;bad:Record<string,string>};
/** The lines of a file given as rows of cells. The heading line is the first that names the Employee ID. */
export function readRows(rows:unknown[][],type:LetterType){
 const columns=columnsOf(type),isId=(cell:unknown)=>['employeeid','empid','employeecode','empcode','employeeno'].includes(key(cell));
 const at=rows.slice(0,20).findIndex(row=>row.some(isId));
 if(at<0)throw new Error('No “Employee ID” heading was found. Use the blank Excel of this letter.');
 const places=rows[at].map(cell=>isId(cell)?'id':columns.find(c=>[c.label,...(c.also||[])].some(label=>key(label)===key(cell)))),missing=columns.filter(c=>c.must&&!places.includes(c)).map(c=>c.label);
 const out:FileRow[]=[];
 rows.slice(at+1).forEach((row,index)=>{
  if(!row.some(cell=>String(cell??'').trim()))return;
  const one:FileRow={line:at+index+2,id:'',values:{},bad:{}};
  places.forEach((place,i)=>{
   if(place==='id')one.id=String(row[i]??'').trim();
   else if(place){const value=readCell(place,row[i]);if(value===null)one.bad[place.key]=String(row[i]);else if(value)one.values[place.key]=value;}
  });
  out.push(one);
 });
 if(!out.length)throw new Error('The file has no employee line under the headings.');
 if(out.length>BULK_MAX)throw new Error(`The file has ${out.length} employees. Import up to ${BULK_MAX} at a time.`);
 return {rows:out,missing};
}
export async function readLetterFile(file:File,type:LetterType){
 if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
 if(file.size>3_000_000)throw new Error('Choose an Excel file smaller than 3 MB.');
 const {read,utils}=await import('xlsx'),book=read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:false}),sheet=book.Sheets[book.SheetNames[0]];
 if(!sheet)throw new Error('The Excel file has no worksheet.');
 return readRows(utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:''}),type);
}
/** The blank Excel of a letter type with its drop-down lists, or the lines given (those left out, with why). */
export async function letterTemplate(type:LetterType,lines:{id:string;values:Record<string,string>;reason:string}[]=[]){
 const ExcelJS=(await import('exceljs')).default,book=new ExcelJS.Workbook(),columns=columnsOf(type),sheet=book.addWorksheet(typeName(type).slice(0,31)),lists=book.addWorksheet('Lists');
 const heads=['Employee ID',...columns.map(c=>c.label),...(lines.length?['Why it was left out']:[])];
 sheet.addRow(heads);
 lines.forEach(line=>sheet.addRow([line.id,...columns.map(c=>{const v=line.values[c.key]||'';return c.kind==='date'&&v?new Date(v+'T00:00:00Z'):shownValue(c,v);}),line.reason]));
 sheet.getRow(1).eachCell((cell,i)=>{const must=i===1||columns[i-2]?.must;cell.font={bold:true,color:{argb:must?'FFFFFFFF':'FF2B1B45'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:must?'FF6A2DB8':'FFE9DFF7'}};cell.alignment={wrapText:true,vertical:'middle'};});
 sheet.getRow(1).height=32;sheet.views=[{state:'frozen',ySplit:1,xSplit:1}];
 sheet.getColumn(1).width=16;
 columns.forEach((c,i)=>{
  const column=sheet.getColumn(i+2);column.width=c.kind==='long'?60:c.kind==='text'||c.kind==='list'?28:16;if(c.kind==='date')column.numFmt='dd-mm-yyyy';
  if(c.kind!=='list')return;
  const letter=lists.getColumn(i+1).letter;lists.getCell(`${letter}1`).value=c.label;c.options!.forEach(([,label],n)=>{lists.getCell(`${letter}${n+2}`).value=label;});lists.getColumn(i+1).width=34;
  for(let row=2;row<=BULK_MAX+1;row++)sheet.getCell(row,i+2).dataValidation={type:'list',allowBlank:true,formulae:[`Lists!$${letter}$2:$${letter}$${c.options!.length+1}`]};
 });
 if(lines.length)sheet.getColumn(heads.length).width=60;
 return await book.xlsx.writeBuffer() as ArrayBuffer;
}
export const downloadTemplate=async(type:LetterType)=>saveExcel(`${typeName(type).replace(/ /g,'-')}-blank`,await letterTemplate(type));
export const downloadLeftOut=async(type:LetterType,lines:{id:string;values:Record<string,string>;reason:string}[])=>saveExcel(`${typeName(type).replace(/ /g,'-')}-left-out`,await letterTemplate(type,lines));
