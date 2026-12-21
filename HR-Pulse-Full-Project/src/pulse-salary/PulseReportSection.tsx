import {ArrowUpDown,Printer} from 'lucide-react';
import {useRef,useState,type ReactNode} from 'react';
import {downloadExcel} from '../excelFiles';
import type {PulseReportProps} from './mis/src/salary-processing';

/* A report table of the Salary Processing screen, as Pulse-II's report sections are: a titled step with Sort and Smart
   Print, a coloured Sr. No. (1 to 5 red, 6 to 10 orange, then green, by the line's place as sorted) and the total line
   kept last. The screen copied from Pulse-II (./mis) is given this in place of Pulse-II's own ReportSection. */
type Row=Record<string,unknown>;
const tone=(n:number)=>n<=5?'red':n<=10?'orange':'green';
const plain=(value:unknown)=>value===null||value===undefined?'':typeof value==='number'?value:String(value);
const compare=(a:unknown,b:unknown)=>typeof a==='number'&&typeof b==='number'?a-b:String(a??'').localeCompare(String(b??''),'en',{numeric:true});

export default function PulseReportSection({title,description,rows=[],columns=[],rowKey,rowClassName,onRowClick,isTotalRow,emptyMessage='No records available',dataReady=true,children}:PulseReportProps<Row>){
 const [sort,setSort]=useState<{key:string;down:boolean}|null>(null),[menu,setMenu]=useState<''|'sort'|'print'>('');
 const table=useRef<HTMLTableElement>(null);
 const step=title.match(/^Step (\d+) · (.*)$/s),heading=step?step[2]:title;
 const totals=rows.filter(row=>isTotalRow?.(row)),lines=rows.filter(row=>!isTotalRow?.(row));
 const by=sort&&columns.find(column=>column.key===sort.key);
 const shown=by?[...lines].sort((a,b)=>compare(by.value(a),by.value(b))*(sort.down?-1:1)):lines;
 const order=(key:string)=>{setSort(old=>old?.key===key?{key,down:!old.down}:{key,down:false});setMenu('');};
 const numeric=(key:string)=>lines.length>0&&lines.every(row=>{const value=columns.find(c=>c.key===key)?.value(row);return value===''||value===null||value===undefined||typeof value==='number';})&&lines.some(row=>typeof columns.find(c=>c.key===key)?.value(row)==='number');
 const right=new Set(columns.filter(column=>numeric(column.key)).map(column=>column.key));

 function excel(){
  setMenu('');
  const headings=['Sr. No.',...columns.map(column=>column.label)];
  const out=[...shown,...totals].map((row,i)=>Object.fromEntries([['Sr. No.',i<shown.length?i+1:''],...columns.map(column=>[column.label,plain(column.value(row))])]));
  void downloadExcel(heading.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80)||'report',headings,out,{title:heading,lines:description?[description]:[],totals:totals.length});
 }
 // Only this table is printed: it is copied, as drawn, into a window of its own.
 function print(){
  setMenu('');
  const page=window.open('','_blank');
  if(!page||!table.current)return;
  page.document.title=heading;
  const style=page.document.createElement('style');
  style.textContent='@page{size:A3 landscape;margin:8mm}body{font:13px system-ui}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:3px 5px;text-align:left}small,.cr-sub{display:block;color:#555}button{border:0;background:none;padding:0;font:inherit}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}';
  const top=page.document.createElement('h3');top.textContent=heading;
  page.document.head.append(style);
  page.document.body.append(top,page.document.importNode(table.current,true));
  page.focus();page.print();
 }

 return <section className="pps-step">
  <header>
   {step&&<span className={'pps-step-no pps-'+tone(Number(step[1])*4)}>{step[1]}</span>}
   <div><h3>{heading}</h3>{description&&<p>{description}</p>}</div>
   <div className="pps-step-actions">
    <div className="pps-menu">
     <button type="button" className="pps-pill" aria-expanded={menu==='sort'} onClick={()=>setMenu(menu==='sort'?'':'sort')}><ArrowUpDown/> Sort</button>
     {menu==='sort'&&<ul aria-label={'Sort '+heading}>{columns.map(column=><li key={column.key}><button type="button" onClick={()=>order(column.key)}>{column.label}{sort?.key===column.key?(sort.down?' ↓':' ↑'):''}</button></li>)}</ul>}
    </div>
    <div className="pps-menu">
     <button type="button" className="pps-pill" aria-expanded={menu==='print'} onClick={()=>setMenu(menu==='print'?'':'print')}><Printer/> Smart Print ▾</button>
     {menu==='print'&&<ul><li><button type="button" onClick={print}>Print / PDF</button></li><li><button type="button" onClick={excel}>Excel</button></li></ul>}
    </div>
   </div>
  </header>
  {children}
  <div className="pps-scroll" role="region" aria-label={heading} tabIndex={0}>
   <table ref={table}>
    <thead><tr><th className="pps-sr">Sr.<br/>No.</th>{columns.map(column=><th key={column.key} className={right.has(column.key)?'is-num':''} onClick={()=>order(column.key)}>{column.label}</th>)}</tr></thead>
    <tbody>
     {shown.map((row,i)=><tr key={rowKey?rowKey(row):i} className={(rowClassName?.(row)||'')+(onRowClick?' is-click':'')} onClick={onRowClick?()=>onRowClick(row):undefined}>
      <td className="pps-sr"><span className={'pps-serial pps-'+tone(i+1)}>{i+1}</span></td>
      {columns.map(column=><td key={column.key} className={right.has(column.key)?'is-num':''}>{cell(column,row)}</td>)}</tr>)}
     {shown.length>0&&totals.map((row,i)=><tr key={'total'+i} className={'is-total '+(rowClassName?.(row)||'')}><td className="pps-sr"/>{columns.map(column=><td key={column.key} className={right.has(column.key)?'is-num':''}>{cell(column,row)}</td>)}</tr>)}
     {!shown.length&&<tr><td colSpan={columns.length+1} className="pps-empty">{dataReady?emptyMessage:'Reading…'}</td></tr>}
    </tbody>
   </table>
  </div>
 </section>;
}

function cell(column:NonNullable<PulseReportProps<Row>['columns']>[number],row:Row):ReactNode{
 if(column.render)return column.render(row);
 const value=column.value(row);
 return typeof value==='number'?value.toLocaleString('en-IN'):plain(value);
}
