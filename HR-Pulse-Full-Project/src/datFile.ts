/* Reading a biometric machine's .DAT file in the browser (owner, 28 Nov 2026: Manual Biometric › Import .DAT).
   A ZKTeco / eSSL USB download ("attlog") has one punch per line, tab separated:
     machine user ID · YYYY-MM-DD HH:MM:SS · verify mode · In/Out key · work code · reserved
   e.g. "  1021\t2026-11-02 07:58:12\t1\t0\t0\t0". The file does not name the machine; its file name usually does
   (3_attlog.dat is machine no. 3). Nothing is sent until HR has seen the check and pressed Import. */

export type DatPunch={biometricId:string;punchedAt:string;verify:string;punchType:string};
export type DatFile={
 fileName:string;
 /** Machine no. read from the file name (3_attlog.dat → 3), '' when the name does not say. */
 machineNo:string;
 /** Lines with something on them, punches read, and the line numbers that are not a punch. */
 lines:number;punches:DatPunch[];skipped:number[];
 /** The same punch twice in the file (same ID and second): kept once. */
 repeats:number;
 ids:string[];from:string;to:string;
 /** How many punches carry each In/Out key: 0 In, 1 Out, 4 overtime In, 5 overtime Out, anything else. */
 keys:{in:number;out:number;other:number};
};

const LINE=/^\s*([A-Za-z0-9_.-]{1,24})[\t ]+(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:[\t ]+(\d{0,3}))?(?:[\t ]+(\d{0,3}))?/;
const realDay=(day:string)=>{const date=new Date(day+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;};
const realTime=(time:string)=>{const [h,m,s]=time.split(':').map(Number);return h<=23&&m<=59&&s<=59;};

/** The machine no. a USB download carries in its name: 1_attlog.dat, 012_attlog (2).dat → 1, 12. */
export const machineNoInFileName=(fileName:string)=>/^0*([1-9]\d{0,2})_attlog/i.exec(fileName.trim().split(/[\\/]/).pop()||'')?.[1]||'';

export function readDatFile(fileName:string,source:string):DatFile{
 const text=source.replace(/^﻿/,'');
 const punches:DatPunch[]=[],skipped:number[]=[],seen=new Set<string>();let lines=0,repeats=0;
 text.split(/\r?\n/).forEach((line,index)=>{
  if(!line.trim())return;
  lines++;
  const m=LINE.exec(line);
  if(!m||!realDay(m[2])||!realTime(m[3])){skipped.push(index+1);return;}
  const punch={biometricId:m[1],punchedAt:`${m[2]} ${m[3]}`,verify:m[4]||'',punchType:m[5]||''};
  const key=punch.biometricId+'|'+punch.punchedAt;
  if(seen.has(key)){repeats++;return;}
  seen.add(key);punches.push(punch);
 });
 if(!punches.length)throw new Error(`${fileName}: no punch found. A .DAT line is the machine user ID, then YYYY-MM-DD HH:MM:SS, tab separated. Is this the machine's attlog file?`);
 const times=punches.map(p=>p.punchedAt).sort();
 const keys={in:0,out:0,other:0};
 for(const p of punches){if(p.punchType==='0'||p.punchType==='4')keys.in++;else if(p.punchType==='1'||p.punchType==='5')keys.out++;else keys.other++;}
 return {fileName,machineNo:machineNoInFileName(fileName),lines,punches,skipped,repeats,ids:[...new Set(punches.map(p=>p.biometricId))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),
  from:times[0].slice(0,10),to:times[times.length-1].slice(0,10),keys};
}

/** The punches in batches the server takes in one request. */
export const batches=<T,>(list:T[],size:number)=>Array.from({length:Math.ceil(list.length/size)},(_,i)=>list.slice(i*size,(i+1)*size));
