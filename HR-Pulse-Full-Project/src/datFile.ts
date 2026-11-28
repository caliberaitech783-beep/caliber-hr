/* Reading a biometric machine's .DAT file in the browser (owner, 28 Nov 2026: Manual Biometric › Import .DAT).
   A ZKTeco / eSSL USB download ("attlog") has one punch per line, tab separated:
     machine user ID · YYYY-MM-DD HH:MM:SS (24 h) · verify mode · key · work code · reserved
   e.g. "1023\t2026-11-01 20:01:37\t0\t1\t0\t0". DAT final rules (28 Nov 2026): key 0 or 4 = In, 1 or 5 = Out; any other
   key, or a line that cannot be read, is skipped and listed on the check screen with its reason (Rule 1).
   The file does not name the machine; its file name usually does (3_attlog.dat is machine no. 3).
   Nothing is sent until HR has seen the check and pressed Import. */

export type DatPunch={biometricId:string;punchedAt:string;verify:string;punchType:string};
export type SkippedLine={line:number;text:string;reason:string};
export type DatFile={
 fileName:string;
 /** Machine no. read from the file name (3_attlog.dat → 3), '' when the name does not say. */
 machineNo:string;
 /** Lines with something on them, punches to save, and the lines skipped with their reason. */
 lines:number;punches:DatPunch[];skipped:SkippedLine[];
 /** The same line twice in the file (same ID, second and key): one punch, kept once. */
 repeats:number;
 ids:string[];from:string;to:string;
 keys:{in:number;out:number};
};

const LINE=/^\s*([A-Za-z0-9_.-]{1,24})[\t ]+(\d{4}-\d{2}-\d{2})[\t ]+(\d{2}:\d{2}:\d{2})(?:[\t ]+(\d{0,3}))?(?:[\t ]+(\S*))?/;
const realDay=(day:string)=>{const date=new Date(day+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;};
const realTime=(time:string)=>{const [h,m,s]=time.split(':').map(Number);return h<=23&&m<=59&&s<=59;};
export const isInKey=(key:string)=>key==='0'||key==='4';
export const isOutKey=(key:string)=>key==='1'||key==='5';

/** The machine no. a USB download carries in its name: 1_attlog.dat, 012_attlog (2).dat → 1, 12. */
export const machineNoInFileName=(fileName:string)=>/^0*([1-9]\d{0,2})_attlog/i.exec(fileName.trim().split(/[\\/]/).pop()||'')?.[1]||'';

export function readDatFile(fileName:string,source:string):DatFile{
 const text=source.replace(/^﻿/,'');
 const punches:DatPunch[]=[],skipped:SkippedLine[]=[],seen=new Set<string>();let lines=0,repeats=0;
 text.split(/\r?\n/).forEach((raw,index)=>{
  if(!raw.trim())return;
  lines++;
  const skip=(reason:string)=>skipped.push({line:index+1,text:raw.trim().slice(0,80),reason});
  const m=LINE.exec(raw);
  if(!m)return skip('Not a punch line: machine user ID, date, time expected');
  if(!realDay(m[2]))return skip(`No such date: ${m[2]}`);
  if(!realTime(m[3]))return skip(`No such time: ${m[3]}`);
  const key=m[5]??'';
  if(!isInKey(key)&&!isOutKey(key))return skip(key===''?'No In/Out key (4th column)':`Key ${key} is neither In (0, 4) nor Out (1, 5)`);
  const punch={biometricId:m[1],punchedAt:`${m[2]} ${m[3]}`,verify:m[4]||'',punchType:key};
  const same=punch.biometricId+'|'+punch.punchedAt;
  if(seen.has(same)){repeats++;return;}
  seen.add(same);punches.push(punch);
 });
 if(!punches.length)throw new Error(`${fileName}: no punch found. A .DAT line is the machine user ID, YYYY-MM-DD HH:MM:SS, verify, then the key 0/4 (In) or 1/5 (Out). Is this the machine's attlog file?`);
 const times=punches.map(p=>p.punchedAt).sort();
 return {fileName,machineNo:machineNoInFileName(fileName),lines,punches,skipped,repeats,ids:[...new Set(punches.map(p=>p.biometricId))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),
  from:times[0].slice(0,10),to:times[times.length-1].slice(0,10),keys:{in:punches.filter(p=>isInKey(p.punchType)).length,out:punches.filter(p=>isOutKey(p.punchType)).length}};
}

/** Rule 10: a date range that points to a wrong machine clock. Do not import such a file before the clock is checked. */
export function clockWarnings(from:string,to:string,today:string){
 const day=(d:string)=>Date.parse(d+'T00:00:00Z')/86_400_000,out:string[]=[];
 if(to>today)out.push(`Dates after today (up to ${to.split('-').reverse().join('-')}).`);
 if(day(today)-day(from)>92)out.push(`Dates from more than 3 months ago (from ${from.split('-').reverse().join('-')}).`);
 if(day(to)-day(from)+1>62)out.push(`The file covers ${day(to)-day(from)+1} days.`);
 return out;
}

/** The punches in batches the server takes in one request. */
export const batches=<T,>(list:T[],size:number)=>Array.from({length:Math.ceil(list.length/size)},(_,i)=>list.slice(i*size,(i+1)*size));
