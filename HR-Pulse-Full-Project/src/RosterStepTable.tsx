import {ArrowUpDown,FileSpreadsheet,Printer} from 'lucide-react';
import {useRef,useState,type ReactNode} from 'react';
import {downloadExcel} from './excelFiles';

/* One step of the Final Attendance Roster, laid out as Pulse-II's report sections are: a titled panel with Sort and
   Smart Print, and a table with a coloured Sr. No. (1 to 5 red, 6 to 10 orange, then green; the colour follows the
   line's place as sorted, caliber-mis shared/serial-column.mjs). */

export type Column<T>={key:string;label:string;value:(row:T)=>string|number;render?:(row:T)=>ReactNode;num?:boolean};

const tone=(n:number)=>n<=5?'red':n<=10?'orange':'green';
const compare=(a:string|number,b:string|number)=>typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b),'en',{numeric:true});

export default function RosterStepTable<T>({title,about,label,columns,rows,rowKey,picked,onPick,total,fileName,children,empty}:{
 title:string;about:string;label:string;columns:Column<T>[];rows:T[];rowKey:(row:T)=>string;picked?:string;onPick?:(row:T)=>void;
 total?:T;fileName:string;children?:ReactNode;empty:string}){
 const [sort,setSort]=useState<{key:string;down:boolean}|null>(null),[menu,setMenu]=useState<''|'sort'|'print'>('');
 const table=useRef<HTMLTableElement>(null);
 const by=sort&&columns.find(c=>c.key===sort.key);
 const shown=by?[...rows].sort((a,b)=>compare(by.value(a),by.value(b))*(sort.down?-1:1)):rows;
 const order=(key:string)=>{setSort(old=>old?.key===key?{key,down:!old.down}:{key,down:false});setMenu('');};

 function excel(){
  setMenu('');
  const headings=['Sr. No.',...columns.map(c=>c.label)];
  const lines=[...shown,...(total?[total]:[])].map((row,i)=>Object.fromEntries([['Sr. No.',i<shown.length?i+1:''],...columns.map(c=>[c.label,c.value(row)])]));
  void downloadExcel(fileName,headings,lines,{title,totals:total?1:0});
 }
 // Only this table is printed: it is copied, as drawn, into a window of its own.
 function print(){
  setMenu('');
  const page=window.open('','_blank');
  if(!page||!table.current)return;
  page.document.title=title;
  const style=page.document.createElement('style');
  style.textContent='@page{size:A3 landscape;margin:8mm}body{font:13px system-ui}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:3px 5px;text-align:left}small{display:block;color:#555}button{border:0;background:none;padding:0;font:inherit}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}';
  const heading=page.document.createElement('h3');heading.textContent=title;
  page.document.head.append(style);
  page.document.body.append(heading,page.document.importNode(table.current,true));
  page.focus();page.print();
 }

 return <section className="hfr-step">
  <header>
   <span className="hfr-step-icon"><FileSpreadsheet/></span>
   <div><h3>{title}</h3><p>{about}</p></div>
   <div className="hfr-actions">
    <div className="hfr-menu">
     <button type="button" className="hfr-pill" aria-expanded={menu==='sort'} onClick={()=>setMenu(menu==='sort'?'':'sort')}><ArrowUpDown/> Sort</button>
     {menu==='sort'&&<ul aria-label={'Sort '+label}>{columns.map(c=><li key={c.key}><button type="button" onClick={()=>order(c.key)}>{c.label}{sort?.key===c.key?(sort.down?' ↓':' ↑'):''}</button></li>)}</ul>}
    </div>
    <div className="hfr-menu">
     <button type="button" className="hfr-pill is-print" aria-expanded={menu==='print'} onClick={()=>setMenu(menu==='print'?'':'print')}><Printer/> Smart Print ▾</button>
     {menu==='print'&&<ul><li><button type="button" onClick={print}>Print / PDF</button></li><li><button type="button" onClick={excel}>Excel</button></li></ul>}
    </div>
   </div>
  </header>
  {children}
  <div className="hfr-scroll" role="region" aria-label={label}>
   <table ref={table}>
    <thead><tr><th className="hfr-sr">Sr.<br/>No.</th>{columns.map(c=><th key={c.key} className={c.num?'is-num':''} onClick={()=>order(c.key)}>{c.label}</th>)}</tr></thead>
    <tbody>
     {shown.map((row,i)=><tr key={rowKey(row)} className={picked===rowKey(row)?'is-picked':''} onClick={onPick&&(()=>onPick(row))}>
      <td className="hfr-sr"><span className={'hfr-serial '+tone(i+1)}>{i+1}</span></td>
      {columns.map(c=><td key={c.key} className={c.num?'is-num':''}>{c.render?c.render(row):c.value(row)}</td>)}</tr>)}
     {total&&rows.length>0&&<tr className="is-total"><td className="hfr-sr"/>{columns.map(c=><td key={c.key} className={c.num?'is-num':''}>{c.value(total)}</td>)}</tr>}
     {!rows.length&&<tr><td colSpan={columns.length+1}>{empty}</td></tr>}
    </tbody>
   </table>
  </div>
 </section>;
}
