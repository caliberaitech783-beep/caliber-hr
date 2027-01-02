import {listReport,printReport} from '../smartPrint/smartPrintModel';
import {smartPrintAccount} from '../smartPrint/smartPrintStore';
import {ArrowUpDown,Printer} from 'lucide-react';
import {useState,type ReactNode} from 'react';
import {downloadExcel} from '../excelFiles';
import type {PulseReportProps} from './mis/src/salary-processing';

/* A report table of the Salary Processing screen, as Pulse-II's report sections are: a titled step with Sort and Smart
   Print, a coloured Sr. No. (1 to 5 red, 6 to 10 orange, then green, by the line's place as sorted) and the total line
   kept last. The screen copied from Pulse-II (./mis) is given this in place of Pulse-II's own ReportSection. */
type Row=Record<string,unknown>;
// A figure or link inside a line that opens something of its own does not press the line too (as in Pulse-II).
const plainClick=(target:EventTarget)=>!(target as Element).closest?.('button,a,input,select,textarea,label');
const tone=(n:number)=>n<=5?'red':n<=10?'orange':'green';
const plain=(value:unknown)=>value===null||value===undefined?'':typeof value==='number'?value:String(value);
const compare=(a:unknown,b:unknown)=>typeof a==='number'&&typeof b==='number'?a-b:String(a??'').localeCompare(String(b??''),'en',{numeric:true});

export default function PulseReportSection({title,category,description,rows=[],columns=[],rowKey,rowClassName,onRowClick,isTotalRow,emptyMessage='No records available',dataReady=true,children}:PulseReportProps<Row>){
 const [sort,setSort]=useState<{key:string;down:boolean}|null>(null),[menu,setMenu]=useState<''|'sort'|'print'>('');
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
 // Printed on the same page as every Smart Print (A3, text fitted to the width).
 function print(){
  setMenu('');
  printReport(listReport({title:heading,subtitle:description,labels:['Sr. No.',...columns.map(column=>column.label)],totals:totals.length,printedBy:smartPrintAccount().name,
   rows:[...shown,...totals].map((row,i)=>[i<shown.length?i+1:'',...columns.map(column=>plain(column.value(row)))])}));
 }

 return <section className="pps-step" data-report={category}>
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
   <table>
    <thead><tr><th className="pps-sr">Sr.<br/>No.</th>{columns.map(column=><th key={column.key} className={right.has(column.key)?'is-num':''} onClick={()=>order(column.key)}>{column.label}</th>)}</tr></thead>
    <tbody>
     {shown.map((row,i)=><tr key={rowKey?rowKey(row):i} className={(rowClassName?.(row)||'')+(onRowClick?' is-click':'')} tabIndex={onRowClick?0:undefined} onClick={onRowClick?event=>{if(plainClick(event.target))onRowClick(row);}:undefined} onKeyDown={onRowClick?event=>{if(event.key==='Enter'&&event.target===event.currentTarget)onRowClick(row);}:undefined}>
      <td className="pps-sr"><span className={'pps-serial pps-'+tone(i+1)}>{i+1}</span></td>
      {columns.map(column=><td key={column.key} data-label={column.label} className={right.has(column.key)?'is-num':''}>{cell(column,row)}</td>)}</tr>)}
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
