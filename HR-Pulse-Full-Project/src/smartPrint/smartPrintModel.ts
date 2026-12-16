/* Smart Print for every list (owner, 1 Dec 2026: "I need the Smart Print everywhere, in every form where it is
 * needed to print, export and import, with filter").
 * One dialog for any table: tick and order the columns, filter the rows (search, column filters, sort), save named
 * layouts, then Print (page size, orientation, copies), PDF, Excel (with Excel's own filter buttons) or CSV.
 * The same selection and filters are used for every output. This file holds the rules; TableSmartPrint.tsx the dialog. */

export type SpColumn = {key: string; label: string};
export type SpRow = Record<string, string>;
export type FilterOp = 'contains'|'notContains'|'is'|'isNot'|'empty'|'notEmpty'|'atLeast'|'atMost';
export type SpFilter = {key: string; op: FilterOp; text?: string; values?: string[]};
export type SpSort = {key: string; dir: 'asc'|'desc'};
export type SpSettings = {
  columns: string[];          // visible columns, in print order
  filters: SpFilter[];
  search: string;
  sort: SpSort|null;
  /** Custom sort (owner, 6 Dec 2026): the second and third column, for the lines the first leaves equal. */
  then?: SpSort[];
  serial: boolean;            // print a Serial No column first
  page: PageName;
  /** Text size of the print and the PDF: normal, big or extra big. The columns still fit the page width. */
  font?: FontName;
};
export const FONT_SIZES = [
  {name:'normal',label:'Normal',scale:1},
  {name:'big',label:'Big',scale:1.25},
  {name:'extra',label:'Extra big',scale:1.5},
] as const;
export type FontName = typeof FONT_SIZES[number]['name'];
export const fontScale = (name?: string) => FONT_SIZES.find(font=>font.name===name)?.scale ?? 1;
/** The columns of a sort in order: the first, then up to two more; a column once. */
export function sortList(settings: {sort?: SpSort|null; then?: SpSort[]}, keys?: ReadonlySet<string>): SpSort[] {
  if(!settings.sort)return [];
  const seen=new Set<string>(),out: SpSort[]=[];
  for(const level of [settings.sort,...(Array.isArray(settings.then)?settings.then:[])]){
    if(!level||!level.key||seen.has(level.key)||(keys&&!keys.has(level.key)))continue;
    seen.add(level.key);out.push({key:level.key,dir:level.dir==='desc'?'desc':'asc'});
    if(out.length===3)break;
  }
  return out;
}
export type SpLayout = {number: number; name: string; settings: SpSettings};

export const FILTER_OPS: readonly {value: FilterOp; label: string; needs: 'text'|'values'|'none'}[] = [
  {value:'contains',label:'contains',needs:'text'},
  {value:'notContains',label:'does not contain',needs:'text'},
  {value:'is',label:'is one of',needs:'values'},
  {value:'isNot',label:'is not one of',needs:'values'},
  {value:'empty',label:'is blank',needs:'none'},
  {value:'notEmpty',label:'is not blank',needs:'none'},
  {value:'atLeast',label:'is at least (number / date)',needs:'text'},
  {value:'atMost',label:'is at most (number / date)',needs:'text'},
];
export const filterNeeds = (op: FilterOp) => FILTER_OPS.find(item=>item.value===op)?.needs ?? 'text';

/* ---------- page sizes ---------- */
export const PAGE_SIZES = [
  {name:'A4 landscape',widthMm:297,heightMm:210},
  {name:'A4 portrait',widthMm:210,heightMm:297},
  {name:'A3 landscape',widthMm:420,heightMm:297},
  {name:'A3 portrait',widthMm:297,heightMm:420},
  {name:'Legal landscape',widthMm:356,heightMm:216},
] as const;
export type PageName = typeof PAGE_SIZES[number]['name'];
export const pageSize = (name: string) => PAGE_SIZES.find(page=>page.name===name) ?? PAGE_SIZES[0];
/** Wide lists go on landscape paper by themselves. */
export const defaultPage = (columns: number): PageName => columns > 7 ? 'A4 landscape' : 'A4 portrait';

export const defaultSettings = (columns: readonly SpColumn[]): SpSettings => ({
  columns:columns.map(column=>column.key),filters:[],search:'',sort:null,serial:true,page:defaultPage(columns.length),
});

/* ---------- reading values ---------- */
const clean = (value: unknown) => String(value ?? '').replace(/\s+/g,' ').trim();
/** "1,409", "16500", "₹ 1,409.50" → number; "01-12-26", "2026-12-01", "01/12/2026" → a sortable day number. */
export function comparable(value: string): number|null {
  const text=clean(value);
  if(!text)return null;
  const iso=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if(iso)return Date.UTC(+iso[1],+iso[2]-1,+iso[3])/864e5;
  const dmy=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(text);
  if(dmy){const year=dmy[3].length===2?2000+Number(dmy[3]):Number(dmy[3]);return Date.UTC(year,+dmy[2]-1,+dmy[1])/864e5;}
  const number=text.replace(/^(rs\.?|₹|inr)\s*/i,'').replace(/,/g,'');
  return /^-?\d+(\.\d+)?$/.test(number) ? Number(number) : null;
}
const collator = new Intl.Collator('en-IN',{numeric:true,sensitivity:'base'});
export function compareValues(a: string, b: string) {
  const x=comparable(a),y=comparable(b);
  if(x!==null&&y!==null)return x-y;
  if(!clean(a)!==!clean(b))return clean(a)?-1:1; // blanks last
  return collator.compare(clean(a),clean(b));
}

export function matchesFilter(row: SpRow, filter: SpFilter) {
  const value=clean(row[filter.key]),lower=value.toLowerCase(),text=clean(filter.text).toLowerCase();
  switch(filter.op){
    case 'contains':return !text||lower.includes(text);
    case 'notContains':return !text||!lower.includes(text);
    case 'is':return !filter.values?.length||filter.values.includes(value);
    case 'isNot':return !filter.values?.length||!filter.values.includes(value);
    case 'empty':return !value;
    case 'notEmpty':return Boolean(value);
    case 'atLeast':case 'atMost':{
      if(!text)return true;
      const limit=comparable(filter.text||''),own=comparable(value);
      if(limit===null||own===null)return false;
      return filter.op==='atLeast'?own>=limit:own<=limit;
    }
    default:return true;
  }
}
/** Rows that pass the search (every word, any visible column) and every column filter, sorted. */
export function applySettings(rows: readonly SpRow[], columns: readonly SpColumn[], settings: Pick<SpSettings,'filters'|'search'|'sort'|'columns'|'then'>) {
  const words=clean(settings.search).toLowerCase().split(' ').filter(Boolean);
  const searchKeys=columns.map(column=>column.key);
  const kept=rows.filter(row=>{
    if(words.length){
      const haystack=searchKeys.map(key=>clean(row[key])).join(' ').toLowerCase();
      if(!words.every(word=>haystack.includes(word)))return false;
    }
    return settings.filters.every(filter=>matchesFilter(row,filter));
  });
  const sort=settings.sort;
  if(sort&&columns.some(column=>column.key===sort.key)){
    const levels=sortList(settings,new Set(columns.map(column=>column.key)));
    return kept.map((row,index)=>({row,index})).sort((a,b)=>{
      for(const level of levels){
        const result=(level.dir==='desc'?-1:1)*compareValues(a.row[level.key]??'',b.row[level.key]??'');
        if(result)return result;
      }
      return a.index-b.index;
    }).map(item=>item.row);
  }
  return kept;
}
/** The distinct values of a column with how often each occurs (for "is one of"), most useful first. */
export function distinctValues(rows: readonly SpRow[], key: string, limit = 500) {
  const counts=new Map<string,number>();
  for(const row of rows){const value=clean(row[key]);counts.set(value,(counts.get(value)??0)+1);}
  return [...counts].sort((a,b)=>compareValues(a[0],b[0])).slice(0,limit).map(([value,count])=>({value,count}));
}
export function describeFilter(filter: SpFilter, columns: readonly SpColumn[]) {
  const label=columns.find(column=>column.key===filter.key)?.label||filter.key;
  const op=FILTER_OPS.find(item=>item.value===filter.op)?.label||filter.op;
  const needs=filterNeeds(filter.op);
  const value=needs==='values'?(filter.values||[]).map(item=>item||'(blank)').join(', '):needs==='text'?`“${clean(filter.text)}”`:'';
  return `${label} ${op}${value?` ${value}`:''}`;
}
/** Filters that do something (an empty "contains" or "is one of" with nothing ticked does not filter). */
export const activeFilters = (filters: readonly SpFilter[]) => filters.filter(filter=>{
  const needs=filterNeeds(filter.op);
  return needs==='none'||(needs==='values'?Boolean(filter.values?.length):Boolean(clean(filter.text)));
});
export function filterSummary(settings: Pick<SpSettings,'filters'|'search'|'sort'|'then'>, columns: readonly SpColumn[]) {
  const parts=[...(clean(settings.search)?[`Search “${clean(settings.search)}”`]:[]),...activeFilters(settings.filters).map(filter=>describeFilter(filter,columns))];
  const sort=settings.sort&&columns.find(column=>column.key===settings.sort!.key);
  if(sort)parts.push(sortList(settings,new Set(columns.map(column=>column.key))).map((level,index)=>`${index?'then':'Sorted by'} ${columns.find(column=>column.key===level.key)!.label} ${level.dir==='desc'?'(high to low / Z–A)':'(low to high / A–Z)'}`).join(', '));
  return parts.join(' · ');
}

/* ---------- settings and saved layouts (kept per login, per list, in this browser) ---------- */
export function normalizeSettings(value: unknown, columns: readonly SpColumn[]): SpSettings {
  const base=defaultSettings(columns),input=(value&&typeof value==='object'?value:{}) as Partial<SpSettings>;
  const keys=new Set(columns.map(column=>column.key));
  const chosen=Array.isArray(input.columns)?[...new Set(input.columns.filter(key=>keys.has(key)))]:base.columns;
  const filters=Array.isArray(input.filters)?input.filters.filter(filter=>filter&&keys.has(filter.key)&&FILTER_OPS.some(op=>op.value===filter.op))
    .map(filter=>({key:filter.key,op:filter.op,text:clean(filter.text).slice(0,200),values:Array.isArray(filter.values)?filter.values.map(clean).slice(0,500):[]})):[];
  const sort=input.sort&&keys.has(input.sort.key)?{key:input.sort.key,dir:input.sort.dir==='desc'?'desc' as const:'asc' as const}:null;
  const then=sort?sortList({sort,then:input.then},keys).slice(1):[];
  const font=FONT_SIZES.find(size=>size.name===input.font)?.name;
  return {
    columns:chosen.length||Array.isArray(input.columns)?chosen:base.columns,
    filters,search:clean(input.search).slice(0,200),sort,...(then.length?{then}:{}),serial:input.serial!==false,
    page:PAGE_SIZES.some(page=>page.name===input.page)?input.page as PageName:base.page,
    ...(font&&font!=='normal'?{font}:{}),
  };
}
export const layoutKey = (account: string, list: string) => `hr:table-smart-print:${account.toLowerCase()}:${list}`;
export function readLayouts(raw: string|null, columns: readonly SpColumn[]): SpLayout[] {
  try{
    const value=JSON.parse(raw||'[]');
    return Array.isArray(value)?value.filter(item=>Number.isInteger(item?.number)&&item.number>0)
      .map(item=>({number:item.number,name:clean(item.name)||`Layout ${item.number}`,settings:normalizeSettings(item.settings,columns)})):[];
  }catch{return [];}
}
export function addLayout(layouts: readonly SpLayout[], name: string, settings: SpSettings): SpLayout[] {
  const cleaned=clean(name).slice(0,80);
  if(!cleaned)throw new Error('Enter a name for the layout.');
  if(!settings.columns.length)throw new Error('Select at least one column before saving a layout.');
  if(layouts.some(layout=>layout.name.toLowerCase()===cleaned.toLowerCase()))throw new Error(`A layout named “${cleaned}” already exists. Choose another name.`);
  return [...layouts,{number:Math.max(0,...layouts.map(layout=>layout.number))+1,name:cleaned,settings}];
}
/** A short stable name for a list: its title and headings, so each list keeps its own layouts. */
export function listKey(title: string, columns: readonly SpColumn[]) {
  const text=`${title}|${columns.map(column=>column.label).join('|')}`;
  let hash=5381;for(let index=0;index<text.length;index++)hash=((hash*33)^text.charCodeAt(index))>>>0;
  return `${clean(title).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'list'}-${hash.toString(36)}`;
}

/* ---------- the report every output is made from ---------- */
export type Report = {
  title: string; subtitle: string; filters: string; printedBy: string; printedAt: string;
  columns: SpColumn[]; rows: string[][]; total: number; page: PageName; font?: FontName;
  /** A page's own colour (#RRGGBB) for the brand line, title, rule and headings; Pulse's violet when left out. */
  accent?: string;
};
const PULSE_VIOLET = '#6A2DB8';
const accentOf = (report: Report) => /^#[0-9a-f]{6}$/i.test(report.accent||'') ? report.accent!.toUpperCase() : PULSE_VIOLET;
export const printedStamp = (at = new Date()) => at.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-');
export function buildReport(input: {title: string; subtitle?: string; columns: readonly SpColumn[]; rows: readonly SpRow[]; settings: SpSettings; printedBy?: string; printedAt?: string; accent?: string}): Report {
  const chosen=input.settings.columns.map(key=>input.columns.find(column=>column.key===key)).filter((column): column is SpColumn=>Boolean(column));
  const kept=applySettings(input.rows,input.columns,input.settings);
  const columns=input.settings.serial?[{key:'__serial',label:'Serial No'},...chosen]:chosen;
  return {
    title:clean(input.title)||'Report',subtitle:clean(input.subtitle),filters:filterSummary(input.settings,input.columns),
    printedBy:clean(input.printedBy),printedAt:input.printedAt||printedStamp(),columns,total:input.rows.length,page:input.settings.page,...(input.settings.font&&input.settings.font!=='normal'?{font:input.settings.font}:{}),...(input.accent?{accent:input.accent}:{}),
    rows:kept.map((row,index)=>[...(input.settings.serial?[String(index+1)]:[]),...chosen.map(column=>clean(row[column.key]))]),
  };
}
const fileName = (report: Report, extension: string) => `${report.title.replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,'-').slice(0,60)||'report'}-${report.printedAt.slice(0,10)}.${extension}`;
export const reportFileName = fileName;
const countLine = (report: Report) => `${report.rows.length.toLocaleString('en-IN')} of ${report.total.toLocaleString('en-IN')} record${report.total===1?'':'s'}`;

/* ---------- print (the browser's print window) ---------- */
const esc = (value: unknown) => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
/** Smaller letters as the list gets wider, so it fits the page width. */
export const fontPx = (columns: number, page: PageName, font?: string) => {
  const wide=pageSize(page).widthMm/210;
  const per=columns/wide;
  // Big and Extra big (6 Dec 2026) enlarge the text; the table keeps the page width and the text wraps.
  return (per<=6?11:per<=9?10:per<=13?9:per<=18?8:7)*fontScale(font);
};
export function printHtml(report: Report, copies = 1) {
  const size=report.page.toLowerCase(),accent=accentOf(report);
  const head=`<thead><tr>${report.columns.map(column=>`<th>${esc(column.label)}</th>`).join('')}</tr></thead>`;
  const body=report.rows.length?report.rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${report.columns.length}">No records match the filters.</td></tr>`;
  const sheet=`<section class="sheet"><header><div><div class="co">CALIBER HR · HR Pulse</div><h1>${esc(report.title)}</h1>${report.subtitle?`<p>${esc(report.subtitle)}</p>`:''}</div><div class="meta">${esc(countLine(report))}<br>Printed ${esc(report.printedAt)}${report.printedBy?` by ${esc(report.printedBy)}`:''}</div></header>${report.filters?`<p class="filters">Filters: ${esc(report.filters)}</p>`:''}<table>${head}<tbody>${body}</tbody></table></section>`;
  const sheets=Array.from({length:Math.max(1,Math.min(99,Math.trunc(copies)||1))},()=>sheet).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(report.title)}</title><style>
@page{size:${size};margin:10mm}
*{box-sizing:border-box}body{margin:0;font-family:"DM Sans",Arial,sans-serif;font-size:${fontPx(report.columns.length,report.page,report.font)}px;color:#28143f}
.sheet+.sheet{break-before:page}
header{display:flex;justify-content:space-between;gap:12px;border-bottom:2px solid ${accent};padding-bottom:6px;margin-bottom:6px}
h1{margin:0;font-size:16px${report.accent?`;color:${accent}`:''}}header p{margin:2px 0 0;color:#6e6279}.co{font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:${accent};font-weight:700}
.meta{text-align:right;color:#6e6279;font-size:10px;white-space:nowrap}.filters{margin:0 0 6px;font-size:10px;color:#28143f;background:#efe7ff;padding:4px 7px;border-left:3px solid ${accent}}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
th{background:${accent};color:#fff;text-align:left;font-weight:600;padding:4px 5px;border:1px solid ${accent};-webkit-print-color-adjust:exact;print-color-adjust:exact}
td{padding:3px 5px;border:1px solid #cbbcdc;vertical-align:top;overflow-wrap:anywhere}tbody tr:nth-child(even) td{background:#faf7ff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
</style></head><body>${sheets}</body></html>`;
}
/** Prints from a hidden frame; the printer, pages and two-sided printing are chosen in the print window. */
export function printReport(report: Report, copies = 1) {
  const frame=document.createElement('iframe');
  frame.setAttribute('aria-hidden','true');frame.title='Smart Print';
  frame.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  document.body.append(frame);
  const doc=frame.contentDocument;
  if(!doc){frame.remove();throw new Error('The print window could not be opened in this browser.');}
  doc.open();doc.write(printHtml(report,copies));doc.close();
  setTimeout(()=>{try{frame.contentWindow?.focus();frame.contentWindow?.print();}finally{setTimeout(()=>frame.remove(),60_000);}},250);
}

/* ---------- Excel (with Excel's filter buttons on the headings) ---------- */
export async function reportWorkbook(report: Report) {
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();book.creator='HR Pulse';
  const page=pageSize(report.page);
  const sheet=book.addWorksheet(report.title.replace(/[\\/?*[\]:]/g,' ').slice(0,31)||'Report',{
    pageSetup:{paperSize:(report.page.startsWith('A3')?8:report.page.startsWith('Legal')?5:9) as never,orientation:page.widthMm>page.heightMm?'landscape':'portrait',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:.4,right:.4,top:.5,bottom:.5,header:.2,footer:.2}},
  });
  const width=Math.max(1,report.columns.length);
  const line=(text: string, font: Record<string,unknown>)=>{const row=sheet.addRow([text]);sheet.mergeCells(row.number,1,row.number,width);row.getCell(1).font=font as never;row.getCell(1).alignment={wrapText:true,vertical:'middle'};return row;};
  const accent='FF'+accentOf(report).slice(1);
  line(`CALIBER HR · ${report.title}`,{bold:true,size:14,color:{argb:accent}});
  if(report.subtitle)line(report.subtitle,{size:11});
  line(`${countLine(report)} · Printed ${report.printedAt}${report.printedBy?` by ${report.printedBy}`:''}`,{size:10,color:{argb:'FF6E6279'}});
  if(report.filters)line(`Filters: ${report.filters}`,{size:10,italic:true});
  sheet.addRow([]);
  const header=sheet.addRow(report.columns.map(column=>column.label));
  header.eachCell(cell=>{
    cell.font={bold:true,color:{argb:'FFFFFFFF'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:accent}};
    cell.alignment={vertical:'middle',wrapText:true};cell.border={bottom:{style:'thin',color:{argb:accent}}};
  });
  for(const values of report.rows){
    const row=sheet.addRow(values);
    row.eachCell(cell=>{cell.border={top:{style:'thin',color:{argb:'FFE3D8EF'}},bottom:{style:'thin',color:{argb:'FFE3D8EF'}},left:{style:'thin',color:{argb:'FFE3D8EF'}},right:{style:'thin',color:{argb:'FFE3D8EF'}}};cell.alignment={vertical:'top',wrapText:true};});
  }
  sheet.autoFilter={from:{row:header.number,column:1},to:{row:header.number+report.rows.length,column:width}};
  sheet.views=[{state:'frozen',ySplit:header.number,xSplit:report.columns[0]?.key==='__serial'?1:0}];
  sheet.pageSetup.printTitlesRow=`${header.number}:${header.number}`;
  report.columns.forEach((column,index)=>{
    const longest=Math.max(column.label.length,...report.rows.slice(0,2000).map(row=>(row[index]||'').length));
    sheet.getColumn(index+1).width=Math.min(50,Math.max(8,longest+2));
  });
  return new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function reportCsv(report: Report) {
  const cell=(value: string)=>/[",\n\r]/.test(value)||/^[=+\-@]/.test(value)?`"${(/^[=+\-@]/.test(value)?`'${value}`:value).replace(/"/g,'""')}"`:value;
  return new Blob(['﻿'+[report.columns.map(column=>column.label),...report.rows].map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
}

/* ---------- PDF (drawn as text, so a list of thousands of lines stays small; a line is never cut between pages) ---------- */
// Helvetica widths (1/1000 em) of the characters 32 to 126.
const HELVETICA=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const charWidth = (code: number, bold: boolean) => ((code>=32&&code<=126?HELVETICA[code-32]:556)*(bold?1.06:1))/1000;
export const textWidth = (text: string, size: number, bold = false) => {let total=0;for(const char of text)total+=charWidth(char.charCodeAt(0),bold);return total*size;};
/** The PDF's standard fonts know Latin-1 only: other letters are shown as "?". */
const latin = (text: string) => text.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/₹/g,'Rs.').replace(/…/g,'...').replace(/·/g,'·').replace(/[^\x20-\x7E -ÿ]/g,'?');
const pdfText = (text: string) => latin(text).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
/** Splits a cell into lines that fit `width`; a word longer than the line is broken. */
export function wrapText(text: string, width: number, size: number, bold = false, maxLines = 8) {
  const words=latin(clean(text)).split(' ').filter(Boolean),lines: string[]=[];
  let current='';
  const push=(line: string)=>{lines.push(line);};
  for(const word of words){
    const tryLine=current?`${current} ${word}`:word;
    if(textWidth(tryLine,size,bold)<=width){current=tryLine;continue;}
    if(current)push(current);
    current='';
    let rest=word;
    while(textWidth(rest,size,bold)>width&&rest.length>1){
      let cut=rest.length-1;while(cut>1&&textWidth(rest.slice(0,cut),size,bold)>width)cut--;
      push(rest.slice(0,cut));rest=rest.slice(cut);
    }
    current=rest;
  }
  if(current)push(current);
  if(lines.length>maxLines){lines.length=maxLines;lines[maxLines-1]=lines[maxLines-1].replace(/.{0,3}$/,'...');}
  return lines.length?lines:[''];
}
/** Column widths: each column's natural width, shrunk together to fit the page; no column under its heading's first word. */
export function columnWidths(report: Report, size: number, available: number) {
  const natural=report.columns.map((column,index)=>{
    const sample=report.rows.slice(0,800).map(row=>textWidth(latin(row[index]||''),size));
    sample.sort((a,b)=>a-b);
    const typical=sample.length?sample[Math.floor(sample.length*.9)]:0;
    const heading=Math.max(...latin(column.label).split(' ').map(word=>textWidth(word,size,true)));
    return Math.max(heading,Math.min(typical,available*.4),size*2)+8;
  });
  const total=natural.reduce((sum,width)=>sum+width,0);
  if(total<=available)return natural.map(width=>width*available/total);
  const floor=natural.map(width=>Math.min(width,size*4+8));
  const flexible=total-floor.reduce((sum,width)=>sum+width,0),room=available-floor.reduce((sum,width)=>sum+width,0);
  return natural.map((width,index)=>floor[index]+(flexible>0?(width-floor[index])*Math.max(0,room)/flexible:0));
}
export function reportPdf(report: Report) {
  const mm=72/25.4,page=pageSize(report.page),W=page.widthMm*mm,H=page.heightMm*mm,margin=10*mm;
  const size=Math.max(6,fontPx(report.columns.length,report.page,report.font)*.75),lineH=size*1.25,pad=3;
  const widths=columnWidths(report,size,W-2*margin);
  const headCells=report.columns.map((column,index)=>wrapText(column.label,widths[index]-2*pad,size,true,3));
  const headH=Math.max(...headCells.map(lines=>lines.length))*lineH+2*pad;
  const accent=accentOf(report);
  const rgb=(hex: string)=>[1,3,5].map(at=>(parseInt(hex.slice(at,at+2),16)/255).toFixed(3)).join(' ');
  type Op = string;
  const pages: Op[][]=[];let ops: Op[]=[],y=0;
  const text=(x: number, yy: number, value: string, font: 'F1'|'F2', fontSize: number, color='#28143F')=>ops.push(`BT ${rgb(color)} rg /${font} ${fontSize.toFixed(2)} Tf ${x.toFixed(2)} ${yy.toFixed(2)} Td (${pdfText(value)}) Tj ET`);
  const rect=(x: number, yy: number, w: number, h: number, fill?: string, stroke?: string)=>ops.push(`${fill?`${rgb(fill)} rg `:''}${stroke?`${rgb(stroke)} RG 0.4 w `:''}${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fill&&stroke?'B':fill?'f':'S'}`);
  const drawHeader=()=>{
    rect(margin,y-headH,W-2*margin,headH,accent);
    let x=margin;
    headCells.forEach((lines,index)=>{lines.forEach((line,at)=>text(x+pad,y-pad-size-at*lineH+1,line,'F2',size,'#FFFFFF'));x+=widths[index];});
    y-=headH;
  };
  const newPage=(first: boolean)=>{
    if(ops.length)pages.push(ops);
    ops=[];y=H-margin;
    if(first){
      text(margin,y-8,'CALIBER HR · HR PULSE','F2',7.5,accent);
      text(margin,y-24,report.title,'F2',14,report.accent?accent:undefined);
      const meta=`${countLine(report)} · Printed ${report.printedAt}${report.printedBy?` by ${report.printedBy}`:''}`;
      text(W-margin-textWidth(latin(meta),7.5),y-8,meta,'F1',7.5,'#6E6279');
      y-=30;
      for(const line of [report.subtitle,...(report.filters?[`Filters: ${report.filters}`]:[])].filter(Boolean).flatMap(value=>wrapText(value,W-2*margin,8,false,4))){text(margin,y-9,line,'F1',8,'#6E6279');y-=11;}
      ops.push(`${rgb(accent)} RG 1.2 w ${margin.toFixed(2)} ${(y-3).toFixed(2)} m ${(W-margin).toFixed(2)} ${(y-3).toFixed(2)} l S`);
      y-=8;
    }
    drawHeader();
  };
  newPage(true);
  if(!report.rows.length){text(margin+pad,y-pad-size,'No records match the filters.','F1',size);y-=lineH+2*pad;}
  report.rows.forEach((row,rowIndex)=>{
    const cells=row.map((value,index)=>wrapText(value,widths[index]-2*pad,size));
    const height=Math.max(...cells.map(lines=>lines.length))*lineH+2*pad;
    if(y-height<margin+14)newPage(false);
    let x=margin;
    cells.forEach((lines,index)=>{
      rect(x,y-height,widths[index],height,rowIndex%2?'#FAF7FF':undefined,'#CBBCDC');
      lines.forEach((line,at)=>text(x+pad,y-pad-size-at*lineH+1,line,'F1',size));
      x+=widths[index];
    });
    y-=height;
  });
  pages.push(ops);
  // Page numbers once the count is known.
  pages.forEach((pageOps,index)=>{const label=`Page ${index+1} of ${pages.length}`;pageOps.push(`BT ${rgb('#6E6279')} rg /F1 7 Tf ${(W-margin-textWidth(label,7)).toFixed(2)} ${(margin-12).toFixed(2)} Td (${label}) Tj ET`,`BT ${rgb('#6E6279')} rg /F1 7 Tf ${margin.toFixed(2)} ${(margin-12).toFixed(2)} Td (${pdfText(report.title)}) Tj ET`);});

  const encoder=new TextEncoder(),chunks: Uint8Array[]=[],offsets: number[]=[];let length=0;
  const push=(part: string)=>{const bytes=encoder.encode(part);chunks.push(bytes);length+=bytes.length;};
  // Latin-1 letters are written byte for byte, not as UTF-8.
  const pushLatin=(part: string)=>{const bytes=new Uint8Array(part.length);for(let index=0;index<part.length;index++)bytes[index]=part.charCodeAt(index)&255;chunks.push(bytes);length+=bytes.length;};
  const object=(number: number, body: string, stream?: string)=>{
    offsets[number]=length;push(`${number} 0 obj\n${body}`);
    if(stream!==undefined){push('\nstream\n');pushLatin(stream);push('\nendstream');}
    push('\nendobj\n');
  };
  push('%PDF-1.4\n');
  const first=5;
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,`<< /Type /Pages /Kids [${pages.map((_,index)=>`${first+index*2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  object(3,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((pageOps,index)=>{
    const content=pageOps.join('\n');
    object(first+index*2,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${first+index*2+1} 0 R >>`);
    object(first+index*2+1,`<< /Length ${content.length} >>`,content);
  });
  const count=first+pages.length*2,xref=length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for(let number=1;number<count;number++)push(`${String(offsets[number]).padStart(10,'0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info << /Title (${pdfText(report.title)}) /Producer (HR Pulse Smart Print) >> >>\nstartxref\n${xref}\n%%EOF`);
  return {blob:new Blob(chunks as BlobPart[],{type:'application/pdf'}),pages:pages.length};
}

/* ---------- reading a table on the screen ---------- */
function nodeText(node: Node): string {
  if(node.nodeType===Node.TEXT_NODE)return node.textContent||'';
  if(!(node instanceof Element))return '';
  const tag=node.tagName;
  if(tag==='SVG'||tag==='svg'||tag==='SCRIPT'||tag==='STYLE'||node.getAttribute('aria-hidden')==='true'&&!node.textContent?.trim())return '';
  // The sort marks of a heading (its place 1, 2, 3 and the + that adds it to the sort) are never part of its name.
  if(node.classList.contains('smart-print-anchor')||node.classList.contains('sort-then')||node.classList.contains('sort-level'))return '';
  if(tag==='INPUT'){const input=node as HTMLInputElement;return input.type==='checkbox'||input.type==='radio'?(input.checked?'Yes':''):input.type==='hidden'||input.type==='file'?'':input.value;}
  if(tag==='SELECT'){const select=node as HTMLSelectElement;return select.selectedOptions[0]?.textContent||'';}
  if(tag==='TEXTAREA')return (node as HTMLTextAreaElement).value;
  if(tag==='BR')return ' ';
  const inner=[...node.childNodes].map(nodeText).join('');
  return /^(DIV|P|LI|SMALL|SPAN|STRONG|EM|B|I|LABEL|TIME|A|BUTTON)$/.test(tag)?` ${inner} `:inner;
}
export const cellText = (cell: Element) => clean(nodeText(cell));
/** A cell that only holds buttons such as View / Edit / Remove: not a value, so not printed. */
const ACTION_WORDS=/^(view|edit|delete|remove|open|download|print|save|cancel|approve|reject|select|details?|more|send|resend|copy|undo|[\s·|/-])*$/i;
const actionOnly = (cell: Element) => {
  if(!cell.querySelector('button,a[href]'))return false;
  const copy=cell.cloneNode(true) as Element;copy.querySelectorAll('button,a[href],svg').forEach(node=>node.remove());
  return !clean(copy.textContent)&&ACTION_WORDS.test(clean(cell.textContent));
};
type GridCell = {text: string; action: boolean};
/** Expands colspan / rowspan so every row has one value per column. A heading over several columns names each of
 * them; a value spanning several lines is given to each line. */
function grid(rows: HTMLTableRowElement[], heading: boolean) {
  const out: GridCell[][]=[];const spans: Record<number,{cell: GridCell; left: number}>={};
  rows.forEach(row=>{
    const line: GridCell[]=[];let column=0;
    const fillSpans=()=>{while(spans[column]?.left){line[column]=spans[column].cell;spans[column].left--;column++;}};
    for(const cell of [...row.cells]){
      fillSpans();
      const value={text:cellText(cell),action:actionOnly(cell)};
      const colspan=Math.max(1,Math.min(100,cell.colSpan||1)),rowspan=Math.max(1,Math.min(500,cell.rowSpan||1));
      for(let offset=0;offset<colspan;offset++){
        const own=offset&&!heading?{text:'',action:value.action}:value;
        line[column]=own;
        if(rowspan>1)spans[column]={cell:heading?{text:'',action:false}:own,left:rowspan-1};
        column++;
      }
    }
    fillSpans();
    out.push(line);
  });
  return out;
}
export type ReadTable = {columns: SpColumn[]; rows: SpRow[]; hidden: number; elements: HTMLTableRowElement[]};
/** A compact screen cell may expand into separate Smart Print / Excel columns. The heading names the exported
 * columns as JSON in `data-smart-print-columns`; each body cell supplies their values in
 * `data-smart-print-values`. The table on screen is unchanged. */
function expandCells(columns: SpColumn[], rows: SpRow[], elements: HTMLTableRowElement[], headRows: HTMLTableRowElement[]) {
  const definitions=new Map<number,string[]>();
  for(const row of headRows)for(const cell of row.cells){
    const raw=cell.getAttribute('data-smart-print-columns');
    if(!raw)continue;
    try{const labels=JSON.parse(raw);if(Array.isArray(labels)&&labels.length&&labels.every(label=>typeof label==='string'&&label.trim()))definitions.set(cell.cellIndex,labels.map(label=>label.trim()));}catch{/* Invalid optional metadata leaves the screen column as it is. */}
  }
  if(!definitions.size)return {columns,rows};
  const expanded:SpColumn[]=[];
  for(const column of columns){
    const index=Number(column.key.slice(1)),labels=definitions.get(index);
    if(labels)labels.forEach((label,part)=>expanded.push({key:`${column.key}_${part}`,label}));
    else expanded.push(column);
  }
  return {columns:expanded,rows:rows.map((row,rowIndex)=>Object.fromEntries(expanded.map(column=>{
    const match=/^(c\d+)_(\d+)$/.exec(column.key);
    if(!match)return [column.key,row[column.key]??''];
    const index=Number(match[1].slice(1)),part=Number(match[2]),raw=elements[rowIndex]?.cells[index]?.getAttribute('data-smart-print-values');
    try{const values=raw?JSON.parse(raw):[];return [column.key,Array.isArray(values)?clean(values[part]):''];}catch{return [column.key,''];}
  })))};
}
/** Reads what a table shows: headings (several heading lines are joined, "12 Nov · In"), every line, the values of
 * inputs and selects. Columns that hold only buttons (View / Edit) or a row tick are left out. */
export function readTable(table: HTMLTableElement): ReadTable {
  const allRows=[...table.rows];
  const headRows=table.tHead?[...table.tHead.rows]:allRows.length&&[...allRows[0].cells].every(cell=>cell.tagName==='TH')?[allRows[0]]:[];
  const bodyElements=allRows.filter(row=>!headRows.includes(row)&&row.cells.length>0);
  const head=grid(headRows,true),body=grid(bodyElements,false);
  const width=Math.max(0,...head.map(line=>line.length),...body.map(line=>line.length));
  const used=new Set<string>();
  const columns=Array.from({length:width},(_,index)=>{
    const parts: string[]=[];
    for(const line of head){const text=line[index]?.text||'';if(text&&!parts.includes(text))parts.push(text);}
    const label=parts.join(' · ');
    let name=label||`Column ${index+1}`;
    if(used.has(name.toLowerCase())){let n=2;while(used.has(`${name} (${n})`.toLowerCase()))n++;name=`${name} (${n})`;}
    used.add(name.toLowerCase());
    return {key:`c${index}`,label:name,blank:!label};
  });
  const keep=columns.map((column,index)=>{
    if(!body.length)return !column.blank;
    const values=body.map(line=>line[index]).filter(cell=>cell&&!cell.action).map(cell=>cell.text);
    if(!values.some(Boolean))return false;                                         // buttons only (View / Edit)
    if(column.blank&&values.every(value=>value===''||value==='Yes'))return false;  // a row tick
    return true;
  });
  const kept=columns.filter((_,index)=>keep[index]).map(({key,label})=>({key,label}));
  const used_=body.map(line=>line.some(cell=>cell?.text&&!cell.action));
  const elements=bodyElements.filter((_,index)=>used_[index]);
  const rows=body.filter((_,index)=>used_[index]).map(line=>Object.fromEntries(kept.map(column=>{
    const cell=line[Number(column.key.slice(1))];return [column.key,cell&&!cell.action?cell.text:''];
  })));
  const expanded=expandCells(kept,rows,elements,headRows);
  return {columns:expanded.columns,rows:expanded.rows,hidden:columns.length-kept.length,elements};
}
/** The title of a table: the nearest heading above it inside its section, else the page name. */
export function tableTitle(table: Element, fallback = '') {
  const own=table.getAttribute('aria-label')||table.closest('[role=region][aria-label]')?.getAttribute('aria-label')||'';
  for(let node: Element|null=table.parentElement;node&&!node.matches('main,.content,body');node=node.parentElement){
    const headings=[...node.querySelectorAll('h1,h2,h3,h4,legend,caption')].filter(heading=>heading.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING||heading.closest('table')===table);
    const heading=headings[headings.length-1];
    if(heading&&clean(heading.textContent))return clean(heading.textContent);
  }
  return clean(own)||clean(fallback)||'Report';
}
/** What the page's own filters are set to (Site: Majri OB · Month: 2026-11), to print under the title. */
export function pageFilters(table: Element) {
  const box=table.closest('section,.data-card,form,article')||table.parentElement;
  if(!box)return '';
  const parts: string[]=[];
  for(const label of box.querySelectorAll('label')){
    if(label.closest('table,.smart-print-anchor,[role="dialog"]')||parts.length>=6)continue;
    const control=label.querySelector('select,input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden])') as HTMLInputElement|HTMLSelectElement|null;
    if(!control||!(table.compareDocumentPosition(label)&Node.DOCUMENT_POSITION_PRECEDING))continue;
    const value=control instanceof HTMLSelectElement?clean(control.selectedOptions[0]?.textContent):clean(control.value);
    const name=clean([...label.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join(' '))||clean(control.getAttribute('aria-label'));
    if(value&&name)parts.push(`${name}: ${value}`);
  }
  return parts.join(' · ');
}
