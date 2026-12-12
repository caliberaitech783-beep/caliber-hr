// Copies Pulse-II's Salary Processing screen (caliber-mis) into HR Pulse: src/pulse-salary/mis/.
//
//   node scripts/sync-pulse-salary.mjs <path to a caliber-mis checkout>
//
// Owner, 12 Dec 2026: Salary Processing is HR Pulse's own page, not Pulse-II's page in a frame. The salary itself is
// still Pulse-II's (its routes, its tables), so the screen must stay the very screen Pulse-II has: it is copied, not
// rewritten. Everything under src/pulse-salary/mis/ is that copy: never edit it by hand; change it in caliber-mis and
// run this again. What differs in HR Pulse is in the few PATCHES below and in the files beside the copy
// (bridge.ts, PulseReportSection.tsx, pulse-salary.css).
import {readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {dirname,join,posix,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const from=resolve(process.argv[2]||'');
if(!process.argv[2]||!existsSync(join(from,'src/salary-processing.jsx')))throw new Error('Give the path of a caliber-mis checkout.');
const to=join(dirname(fileURLToPath(import.meta.url)),'../src/pulse-salary/mis');
const ENTRY='src/salary-processing.jsx';
// What HR Pulse does differently: [file, text in Pulse-II, text here]. Each must be found, or the copy stops.
const BRIDGE="import {pulseFetch,readXlsxFile} from '../../bridge';\n";
const PATCHES=[
 // The requests go to HR Pulse's own server (which passes them to Pulse-II), not to the page's own address.
 [ENTRY,"const response=await fetch(url,{headers,...options})","const response=await pulseFetch(url,{headers,...options})"],
 // HR Pulse reads Excel with the library it already has.
 [ENTRY,"const {default:readXlsxFile}=await import('read-excel-file');",""],
 [ENTRY,"import React,{useEffect,useMemo,useRef,useState} from 'react';","import React,{useEffect,useMemo,useRef,useState} from 'react';\n"+BRIDGE.trim()],
 // The browser never makes or checks an OTP (Pulse-II does): only the constants of this file are used here.
 ['shared/otp-approval.mjs',"import {createHash,randomInt,timingSafeEqual} from 'node:crypto';","const createHash=undefined,randomInt=undefined,timingSafeEqual=undefined;"],
];
const seen=new Map();
function walk(file){
 if(seen.has(file))return;
 const source=readFileSync(join(from,file),'utf8').replace(/\r\n/g,'\n');
 seen.set(file,source);
 if(file.endsWith('.css'))return;
 for(const match of source.matchAll(/(?:import|export)\s[^;]*?from\s*["'](\.[^"']+)["']|import\s*["'](\.[^"']+)["']/g))walk(posix.join(posix.dirname(file),match[1]||match[2]));
}
walk(ENTRY);
for(const [file,was,now] of PATCHES){
 const source=seen.get(file);
 if(!source?.includes(was))throw new Error(`Pulse-II's ${file} has changed: "${was.slice(0,60)}" was not found. Update PATCHES.`);
 seen.set(file,source.replaceAll(was,now));
}
const outside=[...[...seen.values()].join('\n').matchAll(/^\s*(?:import|export)\s[^\n]*?from\s*["']([^."'][^"']*)["']|\bimport\(["']([^"']+)["']\)/gm)].map(m=>m[1]||m[2]).filter(name=>/^[@a-z][\w@/.:-]*$/.test(name)&&name!=='react');
if(outside.length)throw new Error('The copy asks for a package HR Pulse may not have: '+[...new Set(outside)].join(', '));
let commit='';try{commit=execFileSync('git',['-C',from,'rev-parse','--short=8','HEAD'],{encoding:'utf8'}).trim();}catch{commit='unknown';}
rmSync(to,{recursive:true,force:true});
for(const [file,source] of seen){mkdirSync(dirname(join(to,file)),{recursive:true});writeFileSync(join(to,file),source);}
writeFileSync(join(to,'src/salary-processing.d.ts'),"import type {ComponentType,ReactNode} from 'react';\nexport type PulseColumn<T=any>={key:string;label:string;value:(row:T)=>unknown;render?:(row:T)=>ReactNode};\nexport type PulseReportProps<T=any>={title:string;description?:string;rows?:T[];columns?:PulseColumn<T>[];rowKey?:(row:T)=>string;rowClassName?:(row:T)=>string;onRowClick?:((row:T)=>void)|null;isTotalRow?:(row:T)=>boolean;emptyMessage?:string;dataReady?:boolean;reportKey?:string;category?:string;recordDateFilter?:unknown;children?:ReactNode};\ndeclare const SalaryProcessing:ComponentType<{session:{token:string};ReportSection:ComponentType<PulseReportProps>}>;\nexport default SalaryProcessing;\n");
writeFileSync(join(to,'README.md'),`# Copy of Pulse-II's Salary Processing screen\n\nCopied from caliber-mis at commit ${commit} by \`scripts/sync-pulse-salary.mjs\` (${seen.size} files).\nDo not edit these files here: change them in caliber-mis and run the script again.\nThe salary routes and tables stay in Pulse-II; HR Pulse's server passes the requests on (server/pulse-salary.mjs).\n`);
console.log(`Copied ${seen.size} files of caliber-mis ${commit} to src/pulse-salary/mis/.`);
