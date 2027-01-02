// Copies Pulse-II's Payroll Dashboard screen (caliber-mis) into HR Pulse: src/pulse-payroll/mis/.
//
//   node scripts/sync-pulse-payroll-dashboard.mjs <path to a caliber-mis checkout>
//
// Owner, 2 Jan 2027: "bring this payroll dashboard into HR Pulse as you have done for final attendence roster, salary
// processing". As Salary Processing (sync-pulse-salary.mjs): the screen is copied, not rewritten, and its figures are
// still Pulse-II's. Never edit src/pulse-payroll/mis/ by hand; change it in caliber-mis and run this again. What
// differs in HR Pulse is in PATCHES below and in the files beside the copy (bridge.ts, PayrollDashboardPage.tsx,
// pulse-payroll.css). It is a copy of its own, apart from Salary Processing's, so refreshing one never moves the other.
import {readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {dirname,join,posix,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const ENTRY='src/payroll-dashboard.jsx';
const from=resolve(process.argv[2]||'');
if(!process.argv[2]||!existsSync(join(from,ENTRY)))throw new Error('Give the path of a caliber-mis checkout.');
const to=join(dirname(fileURLToPath(import.meta.url)),'../src/pulse-payroll/mis');
// Packages of Pulse-II that HR Pulse has too.
const HAS=new Set(['react','lucide-react']);
// What HR Pulse does differently: [file, text in Pulse-II, text here]. Each must be found, or the copy stops.
const PATCHES=[
 // HR Pulse's theme paints a <nav> as its side menu.
 [ENTRY,'<nav className="pd-sr-tabs"','<div className="pd-sr-tabs"'],
 [ENTRY,'</nav>','</div>'],
 // The tracker's "Open": a page of Pulse-II, at Pulse-II's own address (the page itself opens HR Pulse's where it has one).
 ['src/salary-tracker.jsx',"import './salary-tracker.css';","import './salary-tracker.css';\nimport {pulsePage} from '../../bridge';"],
 ['src/salary-tracker.jsx',"value:r=>'/?page='+r.page,","value:r=>pulsePage(r.page),"],
 ['src/salary-tracker.jsx',"<a className=\"st-open\" href={'/?page='+r.page}","<a className=\"st-open\" href={pulsePage(r.page)} data-pulse-page={r.page} target=\"_blank\" rel=\"noopener noreferrer\""],
 // Sr 4 reads through this helper, which does not take the page's own reader.
 ['src/attendance-sheet-run.mjs','const response=await fetch(url,','const response=await pulseFetch(url,'],
];
// Only the first part of this file (the reader and the months) is used here; the rest reads uploaded workbooks.
const CUT={'src/attendance-sheet-run.mjs':source=>{
 const end=source.indexOf('// The first worksheet of the file');
 if(end<0)throw new Error("Pulse-II's src/attendance-sheet-run.mjs has changed. Update CUT.");
 return "import {pulseFetch} from '../../bridge';\n"+source.slice(0,end).replace(/^import (?!.*operational-start).*;\n/gm,'').trimEnd()+'\n';
}};
const seen=new Map();
function walk(file){
 if(seen.has(file))return;
 let source=readFileSync(join(from,file),'utf8').replace(/\r\n/g,'\n');
 for(const [name,was,now] of PATCHES)if(name===file){
  if(!source.includes(was))throw new Error(`Pulse-II's ${file} has changed: "${was.slice(0,60)}" was not found. Update PATCHES.`);
  source=source.replaceAll(was,now);
 }
 if(CUT[file])source=CUT[file](source);
 seen.set(file,source);
 if(file.endsWith('.css'))return;
 for(const match of source.matchAll(/(?:import|export)\s[^;]*?from\s*["'](\.[^"']+)["']|import\s*["'](\.[^"']+)["']/g)){
  const next=posix.join(posix.dirname(file),match[1]||match[2]);
  if(next!=='../bridge'&&next!=='bridge')walk(next);
 }
}
walk(ENTRY);
const unused=PATCHES.filter(([file])=>!seen.has(file));
if(unused.length)throw new Error('No longer part of the screen: '+unused.map(one=>one[0]).join(', ')+'. Update PATCHES.');
const outside=[...[...seen.values()].join('\n').matchAll(/^\s*(?:import|export)\s[^\n]*?from\s*["']([^."'][^"']*)["']|\bimport\(["']([^"']+)["']\)/gm)].map(m=>m[1]||m[2]).filter(name=>/^[@a-z][\w@/.:-]*$/.test(name)&&!HAS.has(name));
if(outside.length)throw new Error('The copy asks for a package HR Pulse may not have: '+[...new Set(outside)].join(', '));
let commit='';try{commit=execFileSync('git',['-C',from,'rev-parse','--short=8','HEAD'],{encoding:'utf8'}).trim();}catch{commit='unknown';}
rmSync(to,{recursive:true,force:true});
for(const [file,source] of seen){mkdirSync(dirname(join(to,file)),{recursive:true});writeFileSync(join(to,file),source);}
writeFileSync(join(to,'src/payroll-dashboard.d.ts'),"import type {ComponentType} from 'react';\nimport type {PulseReportProps} from '../../../pulse-salary/mis/src/salary-processing';\ndeclare const PayrollDashboard:ComponentType<{session:{token:string};fetcher?:(url:string,options?:RequestInit)=>Promise<Response>;ReportSection:ComponentType<PulseReportProps>;initialSr?:number;today?:string}>;\nexport default PayrollDashboard;\n");
writeFileSync(join(to,'README.md'),`# Copy of Pulse-II's Payroll Dashboard screen\n\nCopied from caliber-mis at commit ${commit} by \`scripts/sync-pulse-payroll-dashboard.mjs\` (${seen.size} files).\nDo not edit these files here: change them in caliber-mis and run the script again.\nThe figures stay in Pulse-II; HR Pulse's server passes the reads on (server/pulse-payroll.mjs).\n`);
console.log(`Copied ${seen.size} files of caliber-mis ${commit} to src/pulse-payroll/mis/.`);
