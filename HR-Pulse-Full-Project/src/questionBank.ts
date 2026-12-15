/* Recruitment Management › Question Library (owner, 15 Dec 2026, "yes as recommended, build it in HR Pulse"): the
   shapes the page reads from server/question-library.mjs, and the small rules the page needs before it asks the server. */
export type SetKey='W'|'T'|'H';
export type Lang=[string,string?];
export type Question={set:SetKey;type:string;lv:'E'|'M'|'H';marks:number;en:string;hi?:string;opts?:Lang[];ans?:number;look?:Lang;check?:string;for?:string};
export type Profile={minYears:number;qualification:string;licence:string;work:string[];judged:string[]};
export type LibraryRow={key:string;department:string;designation:string;level:string;track:string;hindi:boolean;profile:Profile;pass:Record<SetKey,number>;
 status:'DRAFT'|'CHECKED';checkedBy:string;checkedAt:string|null;version:number;counts:Record<SetKey,number>;toConfirm:number};
export type LibraryList={library:LibraryRow[];heads:{department:string;login:string}[];canEditAll:boolean;myDepartments:string[];
 sets:Record<SetKey,string>;passMarks:Record<SetKey,number>;types:Record<SetKey,Record<string,number>>;levels:Record<string,string>;roundSets:Record<string,SetKey>};
export type Entry=LibraryRow&{questions:Question[];commonHr:Question[];history:{at:string;by:string;action:string;note?:string}[]};
export type Paper={set:SetKey;title:string;round:string;department:string;designation:string;hindi:boolean;passMark:number;max:number;questions:Question[];
 status:string;fixedBy:string;fixedAt:string};
export type Score={marks:number[];total:number;max:number;percent:number;passMark:number;pass:boolean;by:string;at:string;note?:string};

export const SET_NAMES:Record<SetKey,string>={W:'Written test',T:'Technical round',H:'HR round'};
export const COMMON_DEPARTMENT='*';
/** The rounds held with a question paper and their set (the same list as server/question-library.mjs ROUND_SET). */
export const ROUND_SET:Record<string,SetKey>={'Written test':'W','Oral / written test':'W','Trade test':'T','Technical round (HOD)':'T','Project Manager round':'T','HR round':'H'};
export const LEVEL_NAMES:Record<string,string>={worker:'Worker',supervisor:'Supervisor',executive:'Executive',manager:'Manager',all:'Every level'};
export const libraryKey=(department:string,designation:string)=>`${department.trim()}|${designation.trim()}`.toLowerCase().replace(/\s+/g,' ');
export const years=(n:number)=>n<=0?'Fresher':n===1?'1 year':`${n} years`;
/** The opening's Experience from the profile's minimum years (the opening's list of experiences). */
export function experienceOf(minYears:number){
 if(!Number.isFinite(minYears)||minYears<=0)return 'Fresher';
 if(minYears===1)return '1 year';
 if(minYears<=5)return `${minYears} years`;
 if(minYears<8)return '6 – 8 years';
 if(minYears<10)return '8 – 10 years';
 if(minYears<15)return '10 – 15 years';
 return '15 years and more';
}
/** The rounds an opening of the designation starts with: 10 years and more also meets a Director. */
export const roundsOfProfile=(minYears:number)=>minYears>=10?['HR round','Written test','Technical round (HOD)','Director round']:['HR round','Written test','Technical round (HOD)'];
/** The total and percent of the marks written so far. */
export function tally(paper:Paper,marks:(number|null)[]){
 const total=marks.reduce<number>((s,m)=>s+(m??0),0),done=marks.filter(m=>m!==null).length,percent=Math.round(total*100/Math.max(1,paper.max));
 return {total,done,percent,pass:percent>=paper.passMark,complete:done===paper.questions.length};
}
const esc=(value:string)=>value.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
/** The printed paper (owner's point 7, "printed paper first"): the candidate's copy has no answers; the examiner's copy
    has the right option and "What to look for". Hindi beside the English where it is written. */
export function paperHtml(paper:Paper,{answers,candidate,opening}:{answers:boolean;candidate?:string;opening?:string}){
 const hi=(v?:string)=>v?`<div class="hi">${esc(v)}</div>`:'';
 const items=paper.questions.map((q,i)=>`<li><div class="qh"><b>${i+1}.</b> ${esc(q.en)} <span class="mk">[${q.marks} mark${q.marks>1?'s':''}]</span></div>${hi(q.hi)}
  ${q.opts?`<ol class="op" type="a">${q.opts.map((o,j)=>`<li class="${answers&&q.ans===j?'right':''}">${esc(o[0])}${o[1]?` <span class="hi">/ ${esc(o[1])}</span>`:''}${answers&&q.ans===j?' ✔':''}</li>`).join('')}</ol>`:answers?'':'<div class="space"></div>'}
  ${answers&&q.look?`<div class="look"><b>What to look for:</b> ${esc(q.look[0])}${q.look[1]?`<div class="hi">${esc(q.look[1])}</div>`:''}</div>`:''}
  ${answers&&q.check?`<div class="check"><b>To confirm before use:</b> ${esc(q.check)}</div>`:''}
  ${answers?'<div class="given">Marks given: ______</div>':''}</li>`).join('');
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(paper.round)} · ${esc(paper.designation)}</title><style>
  body{font:14px/1.45 "Segoe UI","Nirmala UI",Arial,sans-serif;color:#111;margin:24px}h1{font-size:19px;margin:0 0 4px}p.sub{margin:0 0 12px;color:#444}
  table.head{border-collapse:collapse;width:100%;margin:8px 0 16px}table.head td{border:1px solid #999;padding:6px 8px}
  ol.qs{padding-left:0;list-style:none}ol.qs>li{border-bottom:1px solid #ddd;padding:8px 0;break-inside:avoid}.mk{color:#555;font-size:12px}
  .hi{color:#333}.op{margin:4px 0 0 22px}.op li.right{font-weight:700}.space{height:70px;border:1px dashed #bbb;margin-top:6px;border-radius:4px}
  .look{margin-top:4px;background:#f3f3f3;padding:4px 8px}.check{margin-top:4px;color:#8a5a00}.given{margin-top:4px;text-align:right}
  .no-print{margin-bottom:12px}@media print{.no-print{display:none}body{margin:10mm}}</style></head><body>
  <button class="no-print" onclick="window.print()">Print</button>
  <h1>${esc(paper.round)} · ${esc(paper.designation)} (${esc(paper.department)})</h1>
  <p class="sub">${answers?'EXAMINER\'S COPY: answers and what to look for':'Question paper'} · ${paper.questions.length} questions · ${paper.max} marks · pass ${paper.passMark}%${opening?` · ${esc(opening)}`:''}</p>
  <table class="head"><tr><td>Candidate: ${esc(candidate||'')}</td><td>Date:</td><td>Marks: ______ / ${paper.max}</td></tr>
  <tr><td colspan="2">Examiner:</td><td>Signature:</td></tr></table>
  <ol class="qs">${items}</ol></body></html>`;
}
export function printPaper(html:string){
 const w=window.open('','_blank');
 if(!w)return false;
 w.document.write(html);w.document.close();return true;
}
