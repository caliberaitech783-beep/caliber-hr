import {api} from './api';
import {siteDisplayName} from './siteNames';
import type {LetterEmployee} from './OfficialCorrespondence';
import {LETTER_TYPES,type LetterType} from '../server/letter-rules.mjs';

/* Official Correspondence: what the pages share (owner, 2 Jan 2027: bulk letters, employee history, register). */
export type Letter={id:string;ref:string;batch:string;employeeId:string;employeeName:string;site:string;designation:string;department:string;type:string;date:string;
 status:string;withdrawn:boolean;withdrawnOn:string;withdrawnBy:string;withdrawReason:string;replyStatus:string;replyDate:string;replyWithin:number|null;emails:{to:string;on:string}[];
 imported:boolean;issuedBy:string;issuedAt:string;charges:{misconduct:string;date:string}[];months:number|null;extTo:string|null;confirmFrom:string|null;absentSince:string|null;
 suspendFrom:string|null;revokeFrom:string|null;closureOutcome:string|null;final:boolean;letterLang:string;officeLang:string;prevRef:string};
export type Html={employee:string;office:string};
export type FullLetter=Letter&{html:Html;details:Record<string,unknown>};
export type PersonRow={employeeId:string;name:string;region?:string;site:string;department:string;designation:string;status:string;left:boolean;contact?:string;email?:string;salutation?:string;sourceValues:Record<string,string>};
export type PersonView={today:string;problem:string;person:PersonRow|null;letters:Letter[];taken:string[]};
export type RegisterLetter=Letter&{number:string;person:{employeeId:string;name:string;site:string;designation:string;left:boolean}};
export type Register={today:string;letters:RegisterLetter[];drafts:RegisterLetter[];sites:{id:string;code:string;name:string}[]};
export type Checked={today:string;people:Record<string,{person:PersonRow|null;problem:string;letters:Letter[];taken:string[]}>};

export type Made={errors:string[];record:Record<string,unknown>&{ref:string;html:Html;letterLang:string;officeLang:string};unknownRef:string;earlier:{ref:string;type:string;date:string}|null;replyBy:string};
type Printable={ref:string;html:Html;letterLang:string;officeLang:string};
export type Copy='employee'|'office';
/** What the letter form (public/official-correspondence.html) offers: the one place a letter is worded. */
export type LetterForm={makeLetter(input:{type:string;fields:Record<string,string|boolean>;charges:(Record<string,string>|null)[];history:Letter[];taken:string[];draft:boolean}):Made;
 lettersDocument(list:Printable[],copies:Copy[],title?:string):string;lettersPdf(list:Printable[],copies:Copy[],each:(blob:Blob,letter:Printable,index:number)=>void|Promise<void>):Promise<void>;
 openPrepared(draft:FullLetter):Promise<void>;openEmployee(id:string):Promise<void>;localLetters():{key:string}[];markSent(keys:string[]):void};
export type GetForm=()=>Promise<LetterForm>;

export const numberOf=(id:string)=>String(id||'').replace(/\D/g,'').replace(/^0+/,'');
export const typeName=(type:string)=>LETTER_TYPES[type as LetterType]||type;
export const TYPES=Object.entries(LETTER_TYPES) as [LetterType,string][];
export const siteShown=(name:string)=>name?siteDisplayName(name):'';
export const asFormEmployee=(person:PersonRow,read:(row:never)=>LetterEmployee)=>read(person as never);
export const readPerson=(grant:string,id:string)=>api<PersonView>(grant,'hr-letters?view=person&employee='+encodeURIComponent(id));
export const readLetter=(grant:string,id:string)=>api<FullLetter>(grant,'hr-letters?view=letter&id='+encodeURIComponent(id));
export const act=<T,>(grant:string,body:Record<string,unknown>,timeout=60000)=>api<T>(grant,'hr-letters','POST',body,timeout);

const dmy=(day:string|null)=>day?day.split('-').reverse().join('-'):'';
/** One line saying what a letter was about. */
export function about(l:Letter){
 if(l.type==='EXT')return `Extended ${l.months||''} months, up to ${dmy(l.extTo)}`;
 if(l.type==='CNF')return `Confirmed from ${dmy(l.confirmFrom)}`;
 if(l.type==='ABS')return `Absent since ${dmy(l.absentSince)}`;
 if(l.type==='REV')return `Suspension revoked from ${dmy(l.revokeFrom)}`;
 if(l.type==='CLO')return `Case closed: ${({ACCEPTED:'no action',CAUTION:'with a caution',NOTPROVED:'charges not proved'} as Record<string,string>)[l.closureOutcome||'']||''}`;
 return `${l.final?'Final warning: ':''}${(l.charges||[]).map(c=>c.misconduct).filter(Boolean).join('; ')||'—'}`;
}

/** Prints letters through a frame in which no script can run: a letter kept by another login is only paper here. */
export function printLetters(html:string){
 document.getElementById('hr-letter-print')?.remove();
 const frame=document.createElement('iframe');
 frame.id='hr-letter-print';frame.title='Letters to print';frame.setAttribute('sandbox','allow-same-origin allow-modals');
 frame.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
 frame.onload=()=>{frame.contentWindow?.focus();frame.contentWindow?.print();};
 frame.srcdoc=html;document.body.appendChild(frame);
}
export const pdfName=(l:{ref:string;employeeId?:string})=>`${l.employeeId||''}_${l.ref.replace(/[^A-Za-z0-9-]+/g,'_')}.pdf`;

/* A ZIP of files stored as they are (PDFs are compressed already). */
const CRC=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export async function zipBlob(files:{name:string;blob:Blob}[]){
 const parts:BlobPart[]=[],central:Uint8Array<ArrayBuffer>[]=[];let offset=0;
 for(const file of files){
  const name=new TextEncoder().encode(file.name),data=new Uint8Array(await file.blob.arrayBuffer());
  let crc=0xffffffff;for(const byte of data)crc=CRC[(crc^byte)&255]^(crc>>>8);crc=(crc^0xffffffff)>>>0;
  const head=new Uint8Array(30+name.length),h=new DataView(head.buffer),dir=new Uint8Array(46+name.length),d=new DataView(dir.buffer);
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(12,0x21,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);head.set(name,30);
  d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x0800,true);d.setUint16(14,0x21,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);dir.set(name,46);
  parts.push(head,data);central.push(dir);offset+=head.length+data.length;
 }
 const size=central.reduce((sum,x)=>sum+x.length,0),end=new Uint8Array(22),e=new DataView(end.buffer);
 e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,size,true);e.setUint32(16,offset,true);
 return new Blob([...parts,...central,end],{type:'application/zip'});
}
