/* The site's manual attendance Excel (Rectification, owner 29 Nov 2026): one line per employee with EMPLOYEE ID, name and
   designation, one column per date with P / A … The headings are found in the first 25 rows of the first sheet that fits. */
export type ManualPerson={id:string;aForm:string;name:string;designation:string;marks:Record<string,string>};
export type ManualSheet={sheetName:string;people:ManualPerson[];dates:string[]};

const text=(value:unknown)=>value===null||value===undefined?'':String(value).trim();
const norm=(value:unknown)=>text(value).toLowerCase().replace(/'s\b/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const pad=(n:number)=>String(n).padStart(2,'0');
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const validDate=(y:number,m:number,d:number)=>{if(y<100)y+=2000;const dt=new Date(Date.UTC(y,m-1,d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?`${y}-${pad(m)}-${pad(d)}`:'';};
/** A date heading: an Excel date (serial number), or a written date (01-11-2026, 2026-11-01, 1-Nov-2026). */
export function headingDate(cell:unknown):string{
 if(typeof cell==='number')return Number.isInteger(cell)&&cell>36525&&cell<73051?new Date(Date.UTC(1899,11,30)+cell*86_400_000).toISOString().slice(0,10):'';
 const w=text(cell);let m=w.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
 if(m)return validDate(+m[1],+m[2],+m[3]);
 m=w.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
 if(m)return validDate(+m[3],+m[2],+m[1]);
 m=w.match(/^(\d{1,2})[- ]([a-z]{3,9})[- ,]+(\d{2}|\d{4})$/i);
 if(m){const month=MONTHS.indexOf(m[2].slice(0,3).toLowerCase());return month<0?'':validDate(+m[3],month+1,+m[1]);}
 return '';
}
const HEADINGS:Record<'id'|'aForm'|'name'|'designation',string[]>={
 id:['emp id','employee id','emp code','employee code','emp no','employee no','caliber id','caliber code','cmll id','cmpl id','id no','id'],
 aForm:['a form no','aform no','form a no','a form number','form a number'],
 name:['name','employee name','emp name','name of the employee','name of employee','employee'],
 designation:['designation','desig','desg','designation name'],
};
type Heading={at:Partial<Record<keyof typeof HEADINGS,number>>;dates:{index:number;date:string}[];dayNumbers:{index:number;day:number}[]};
function headingOf(row:unknown[]):Heading|null{
 const out:Heading={at:{},dates:[],dayNumbers:[]};
 row.forEach((cell,index)=>{
  const date=headingDate(cell);
  if(date){if(!out.dates.some(d=>d.date===date))out.dates.push({index,date});return;}
  const day=/^\d{1,2}$/.test(text(cell))?Number(text(cell)):0;
  if(day>=1&&day<=31){if(!out.dayNumbers.some(d=>d.day===day))out.dayNumbers.push({index,day});return;}
  const label=norm(cell);if(!label)return;
  for(const [field,names] of Object.entries(HEADINGS) as [keyof typeof HEADINGS,string[]][])if(out.at[field]===undefined&&names.includes(label))out.at[field]=index;
 });
 return (out.at.id!==undefined||out.at.aForm!==undefined)&&(out.dates.length||out.dayNumbers.length)?out:null;
}
/** rows: the cells of one worksheet. Headings that are only day numbers (1, 2, 3 …) are read in the month of from–to. */
export function parseManualRows(rows:unknown[][],from:string,to:string,sheetName=''):ManualSheet{
 let headerAt=-1,heading:Heading|null=null;
 for(let i=0;i<Math.min(rows.length,25)&&!heading;i++){heading=headingOf(rows[i]||[]);if(heading)headerAt=i;}
 if(!heading)throw new Error('This sheet has no EMPLOYEE ID column with date columns beside it.');
 let dates=heading.dates;
 if(!dates.length){
  if(from.slice(0,7)!==to.slice(0,7))throw new Error('The date headings of this sheet are only day numbers (1, 2, 3 …). Choose From and To in one month.');
  dates=heading.dayNumbers.map(d=>({index:d.index,date:validDate(+from.slice(0,4),+from.slice(5,7),d.day)})).filter(d=>d.date);
 }
 const {at}=heading,wanted=dates.filter(d=>d.date>=from&&d.date<=to),people:ManualPerson[]=[];
 if(!wanted.length)throw new Error(`This sheet has no date between ${from.split('-').reverse().join('-')} and ${to.split('-').reverse().join('-')}.`);
 const cell=(row:unknown[],index?:number)=>index===undefined?'':text(row[index]).replace(/\s+/g,' ');
 for(const row of rows.slice(headerAt+1)){
  if(!row)continue;
  const aForm=cell(row,at.aForm),id=cell(row,at.id)||aForm;if(!id)continue;
  const marks=Object.fromEntries(wanted.map(d=>[d.date,text(row[d.index]).toUpperCase()]).filter(([,mark])=>mark));
  if(Object.keys(marks).length)people.push({id,aForm,name:cell(row,at.name),designation:cell(row,at.designation),marks});
 }
 if(!people.length)throw new Error('No employee line with attendance was found under the headings of this sheet.');
 return {sheetName,people,dates:wanted.map(d=>d.date).sort()};
}
export async function readManualExcel(file:File,from:string,to:string):Promise<ManualSheet>{
 if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
 const {read,utils}=await import('xlsx');
 let book;try{book=read(new Uint8Array(await file.arrayBuffer()),{type:'array'});}catch{throw new Error('This file could not be opened as an Excel workbook. Save it as Excel Workbook (.xlsx) and upload again.');}
 const refused:string[]=[];
 for(const name of book.SheetNames){
  const rows=utils.sheet_to_json<unknown[]>(book.Sheets[name],{header:1,raw:true,defval:'',blankrows:true});
  try{return parseManualRows(rows,from,to,name);}catch(error){refused.push((error as Error).message);}
 }
 throw new Error(refused.find(message=>!/no EMPLOYEE ID column/.test(message))||refused[0]||'No worksheet of this file could be read.');
}
