import {downloadBlob} from './api';
import {headCode,type SalaryHead} from '../server/salary-head-rules.mjs';

/* Salary Head Master › Site-wise HPC values › Import Excel and Download Import Sample (owner, 2 Dec 2026, the old ERP's
   Import / Download Import Sample buttons). One line per site, skill category and effective date; one column per head,
   headed by its Word for Formula (BASIC) or its name (Basic). A cell is a rupee amount or a formula. The server checks
   every line again (server/salary-heads.mjs importCheck / importApply). */
export const FIXED_HEADINGS=['Site','Category','Effective From','Arrear From','Remark'] as const;
export type SheetLine={row:number;site:string;category:string;effectiveFrom:string;arrearFrom:string;remark:string;heads:Record<string,string>};
const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const key=(value:unknown)=>String(value??'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const pad=(n:number)=>String(n).padStart(2,'0');

/** A date cell or 2026-10-01, 01-10-2026, 01/10/2026, 1 Oct 2026 → 2026-10-01; '' when blank, the text itself when unreadable. */
export function sheetDate(value:unknown):string{
 if(value instanceof Date&&!Number.isNaN(value.getTime())){const d=new Date(value.getTime()+12*3_600_000);return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;}
 const text=String(value??'').trim();
 if(!text)return '';
 let m=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
 if(m)return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
 m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
 if(m)return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
 m=/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-,]+(\d{4})$/.exec(text);
 if(m&&MONTHS.includes(m[2].toLowerCase()))return `${m[3]}-${pad(MONTHS.indexOf(m[2].toLowerCase())+1)}-${pad(+m[1])}`;
 return text;
}

/** C, "C – Skilled" or "Skilled" → C; the text itself when it is none of them (the server names it). */
export function sheetCategory(value:unknown):string{
 const text=String(value??'').trim(),letter=/^([A-D])(\b|$)/i.exec(text);
 if(letter)return letter[1].toUpperCase();
 return ({SKILLED:'C',SEMISKILLED:'B',UNSKILLED:'A',HIGHLYSKILLED:'D',HIGHSKILLED:'D'} as Record<string,string>)[text.toUpperCase().replace(/[^A-Z]/g,'')]||text;
}

export async function sampleWorkbook(heads:SalaryHead[],siteName='Dudhichua East OB'):Promise<ArrayBuffer>{
 const {utils,write}=await import('xlsx');
 const active=heads.filter(h=>h.active);
 const sample=(code:string)=>code==='BASIC'?1409:code==='GOVBASIC'?'BASIC':code==='FOODALLOWANCE'?150:'';
 const rows=[[...FIXED_HEADINGS,...active.map(h=>h.code)],
  [siteName,'C','01-10-2026','01-10-2026','VDA revision Oct 2026',...active.map(h=>sample(h.code))]];
 const sheet=utils.aoa_to_sheet(rows);
 sheet['!cols']=rows[0].map(h=>({wch:Math.max(14,String(h).length+4)}));
 const notes=utils.aoa_to_sheet([['How to fill the Salary Head Master import'],
  ['One line per site, skill category (A Unskilled, B Semi-Skilled, C Skilled, D Highly Skilled) and effective date.'],
  ['Dates as 01-10-2026, 2026-10-01 or 1 Oct 2026. Arrear From may be blank.'],
  ['One column per head, headed by its Word for Formula. A cell is an amount (1409) or a formula of other heads (BASIC, BASIC * 5 / 100, ROUND(BASIC / 10)).'],
  ['A blank cell leaves that head out of the line.'],
  ['Heads of the master:'],...active.map(h=>[`${h.code} = ${h.name} (${h.type}, per ${h.per})`])]);
 notes['!cols']=[{wch:110}];
 const book=utils.book_new();utils.book_append_sheet(book,sheet,'Site HPC values');utils.book_append_sheet(book,notes,'How to fill');
 return write(book,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
}
export async function downloadSample(heads:SalaryHead[],siteName?:string){
 downloadBlob('Salary-Head-Master-Import-Sample.xlsx',new Blob([await sampleWorkbook(heads,siteName)],{type:XLSX}));
}

/** The lines of the file. Columns are found by heading; a heading that is not a head of the master is listed in `unused`. */
export async function readSalaryHeadSheet(data:ArrayBuffer,heads:SalaryHead[]):Promise<{lines:SheetLine[];unused:string[]}>{
 const {read,utils}=await import('xlsx');
 const book=read(new Uint8Array(data),{type:'array',cellDates:true});
 const sheet=book.Sheets[book.SheetNames[0]];
 if(!sheet)throw new Error('The Excel file has no worksheet.');
 const grid=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:''});
 const at=grid.findIndex(row=>row.some(c=>key(c)==='site')&&row.some(c=>key(c)==='category'));
 if(at<0)throw new Error('The file has no heading row with Site and Category. Use Download Import Sample.');
 const heading=grid[at].map(c=>String(c??'').trim());
 const col=(name:string)=>heading.findIndex(h=>key(h)===key(name));
 const fixed=Object.fromEntries(FIXED_HEADINGS.map(h=>[h,col(h)]));
 const byKey=new Map<string,string>();
 for(const h of heads){byKey.set(key(h.code),h.code);byKey.set(key(h.name),h.code);}
 const headCols:[number,string][]=[],unused:string[]=[],taken=new Set<string>();
 heading.forEach((h,i)=>{
  if(!h||Object.values(fixed).includes(i))return;
  const code=byKey.get(key(h))||(heads.some(x=>x.code===headCode(h))?headCode(h):'');
  if(!code){unused.push(h);return;}
  if(taken.has(code))throw new Error(`Two columns are the head ${code}. Keep one.`);
  taken.add(code);headCols.push([i,code]);
 });
 if(!headCols.length)throw new Error('No column of the file is a head of the Salary Head Master. Head the columns with the Word for Formula (BASIC, GOVBASIC…).');
 const cell=(row:unknown[],i:number)=>i<0?'':row[i];
 const lines:SheetLine[]=[];
 grid.slice(at+1).forEach((row,offset)=>{
  if(!row.some(c=>String(c??'').trim()))return;
  const values:Record<string,string>={};
  for(const [i,code] of headCols){const v=row[i];const text=typeof v==='number'?String(Math.round(v*100)/100):String(v??'').trim();if(text)values[code]=text;}
  lines.push({row:at+offset+2,site:String(cell(row,fixed.Site)??'').trim(),category:sheetCategory(cell(row,fixed.Category)),
   effectiveFrom:sheetDate(cell(row,fixed['Effective From'])),arrearFrom:sheetDate(cell(row,fixed['Arrear From'])),remark:String(cell(row,fixed.Remark)??'').trim(),heads:values});
 });
 if(!lines.length)throw new Error('The file has no lines under the headings.');
 return {lines,unused};
}
