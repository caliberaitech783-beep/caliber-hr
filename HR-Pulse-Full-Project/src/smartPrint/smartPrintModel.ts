/* Smart Print for every list (owner, 1 Dec 2026: "I need the Smart Print everywhere, in every form where it is
 * needed to print, export and import, with filter").
 * One dialog for any table: tick and order the columns, filter the rows (search, column filters, sort), save named
 * layouts, then Print (page size, orientation, copies), PDF or Excel (.xlsx; never CSV: owner, 21 Dec 2026).
 * One layout (layoutReport) draws the page shown in the window, the print and the PDF, so all three are the same.
 * The same selection and filters are used for every output. This file holds the rules; TableSmartPrint.tsx the dialog. */

import {deflate, isSerialLabel, numericColumn, statusTone, reportTop, xlsxFile, XLSX_TYPE} from '../../server/xlsx-file.mjs';
import {smartMatcher} from '../../server/smart-search.mjs';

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
  /** 'one': every column on one page width, however small. Left out: a list too wide goes on to a second page. */
  wide?: 'one';
  /** What stands above and below the table (owner, 21 Dec 2026: "all the top options ... customized to delete or to add"). */
  head?: SpHead;
  /** 2: chosen since A3 and Big became the start (21 Dec 2026). */
  v?: 2;
};
export const HEAD_PARTS = [
  {key:'company',label:'Company name'},
  {key:'title',label:'Report title'},
  {key:'subtitle',label:'Page, site and month'},
  {key:'filters',label:'Filters and sort used'},
  {key:'count',label:'Number of records'},
  {key:'printed',label:'Printed by, date and time'},
] as const;
export type HeadPart = typeof HEAD_PARTS[number]['key'];
/** hide: lines taken off. title: another title. note: a line of one's own. sign: who signs, separated by commas. */
export type SpHead = {hide?: HeadPart[]; title?: string; note?: string; sign?: string};
export const COMPANY = 'CALIBER MINING AND LOGISTICS LIMITED';
// Fit to page: the text grows until the columns fill the paper (owner, 21 Dec 2026: "realistic, big, readable, and fit
// to screen A3"). The other two are one step under and over it.
export const FONT_SIZES = [
  {name:'normal',label:'Smaller',scale:.8},
  {name:'big',label:'Fit to page',scale:1},
  {name:'extra',label:'Bigger',scale:1.2},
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
/** Every list opens on A3 landscape in Big text, as in Pulse-II (owner, 21 Dec 2026: "A3 size, big size"). */
export const DEFAULT_PAGE: PageName = 'A3 landscape';
export const DEFAULT_FONT: FontName = 'big';

/** The list's own Sr. No. is left off: the Serial No of the report counts 1, 2, 3 in the order printed. */
export const withoutSerial = (columns: readonly SpColumn[]) => {const kept=columns.filter((column,index)=>index>0||!isSerialLabel(column.label));return kept.length?kept:columns;};
export const defaultSettings = (columns: readonly SpColumn[]): SpSettings => ({
  columns:withoutSerial(columns).map(column=>column.key),filters:[],search:'',sort:null,serial:true,page:DEFAULT_PAGE,font:DEFAULT_FONT,v:2,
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
/** Rows that pass the Smart Search (server/smart-search.mjs: every word, any column) and every column filter, sorted. */
export function applySettings(rows: readonly SpRow[], columns: readonly SpColumn[], settings: Pick<SpSettings,'filters'|'search'|'sort'|'columns'|'then'>) {
  const found=smartMatcher(settings.search);
  const searchKeys=columns.map(column=>column.key);
  const kept=rows.filter(row=>{
    if(!found(searchKeys.map(key=>row[key])))return false;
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
  // A report saved before 21 Dec 2026 without a text size was saved at Normal, and stays so.
  const font=FONT_SIZES.find(size=>size.name===input.font)?.name??(input.v!==2&&Array.isArray(input.columns)?'normal':DEFAULT_FONT);
  const head=normalizeHead(input.head);
  return {
    columns:chosen.length||Array.isArray(input.columns)?chosen:base.columns,
    filters,search:clean(input.search).slice(0,200),sort,...(then.length?{then}:{}),serial:input.serial!==false,
    page:PAGE_SIZES.some(page=>page.name===input.page)?input.page as PageName:base.page,
    font,...(input.wide==='one'?{wide:'one' as const}:{}),...(head?{head}:{}),v:2,
  };
}
export function normalizeHead(value: unknown): SpHead|undefined {
  const input=(value&&typeof value==='object'?value:{}) as SpHead;
  const hide=Array.isArray(input.hide)?HEAD_PARTS.map(part=>part.key).filter(key=>input.hide!.includes(key)):[];
  const text=(part: unknown, limit: number)=>typeof part==='string'?part.replace(/\s+/g,' ').replace(/^ /,'').slice(0,limit):'';
  const title=text(input.title,120),note=text(input.note,300),sign=text(input.sign,200);
  return hide.length||title||note||sign?{...(hide.length?{hide}:{}),...(title?{title}:{}),...(note?{note}:{}),...(sign?{sign}:{})}:undefined;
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
  columns: SpColumn[]; rows: string[][]; total: number; page: PageName; font?: FontName; wide?: 'one';
  /** Lines taken off the top, one's own line, and who signs under the table. */
  hide?: HeadPart[]; note?: string; sign?: string[];
  /** How many of the last lines are totals: bold, on a tint. */
  totals?: number;
  /** A page's own colour (#RRGGBB) for the brand line, title, rule and headings; Pulse's violet when left out. */
  accent?: string;
};
const PULSE_VIOLET = '#6A2DB8';
const accentOf = (report: Report) => /^#[0-9a-f]{6}$/i.test(report.accent||'') ? report.accent!.toUpperCase() : PULSE_VIOLET;
export const printedStamp = (at = new Date()) => at.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-');
export function buildReport(input: {title: string; subtitle?: string; columns: readonly SpColumn[]; rows: readonly SpRow[]; settings: SpSettings; printedBy?: string; printedAt?: string; accent?: string}): Report {
  const chosen=input.settings.columns.map(key=>input.columns.find(column=>column.key===key)).filter((column): column is SpColumn=>Boolean(column));
  const kept=applySettings(input.rows,input.columns,input.settings);
  const head=input.settings.head||{},sign=(head.sign||'').split(',').map(clean).filter(Boolean).slice(0,6);
  const columns=input.settings.serial?[{key:'__serial',label:'Sr. No.'},...chosen]:chosen;
  return {
    title:clean(head.title)||clean(input.title)||'Report',subtitle:clean(input.subtitle),filters:filterSummary(input.settings,input.columns),
    printedBy:clean(input.printedBy),printedAt:input.printedAt||printedStamp(),columns,total:input.rows.length,page:input.settings.page,font:input.settings.font||DEFAULT_FONT,...(input.settings.wide?{wide:input.settings.wide}:{}),...(input.accent?{accent:input.accent}:{}),
    ...(head.hide?.length?{hide:head.hide}:{}),...(clean(head.note)?{note:clean(head.note)}:{}),...(sign.length?{sign}:{}),
    rows:kept.map((row,index)=>[...(input.settings.serial?[String(index+1)]:[]),...chosen.map(column=>clean(row[column.key]))]),
  };
}
const fileName = (report: Report, extension: string) => `${report.title.replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,'-').slice(0,60)||'report'}-${report.printedAt.slice(0,10)}.${extension}`;
export const reportFileName = fileName;
const countLine = (report: Report) => `${(report.rows.length-(report.totals||0)).toLocaleString('en-IN')} of ${report.total.toLocaleString('en-IN')} record${report.total===1?'':'s'}`;
const shows = (report: Report, part: HeadPart) => !report.hide?.includes(part);
const printedLine = (report: Report) => `Printed ${report.printedAt}${report.printedBy?` by ${report.printedBy}`:''}`;

/* ---------- print (the browser's print window) ---------- */
const esc = (value: unknown) => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
/** The smallest text of a wide list, in points: beyond this its columns wrap instead of shrinking further. */
const leastSize = (columns: number, page: PageName) => {
  const per=columns/(pageSize(page).widthMm/210);
  return per<=6?10.3:per<=9?9.4:per<=13?8.4:per<=18?7.5:6.6;
};
/** The largest text of a short list: big, still a page to read and not a poster. */
const mostSize = (page: PageName) => Math.min(pageSize(page).widthMm,pageSize(page).heightMm)>=297?16:12.5;
const PAD_X=.6,PAD_Y=.3,LINE=1.22;
/** What each column needs per point of text: its longest value on one line (a long remark wraps), its heading on two. */
export function columnNeeds(report: Report) {
  return report.columns.map((column,index)=>{
    const sample=report.rows.slice(0,1500).map(row=>textWidth(row[index]||'',1)).sort((a,b)=>a-b);
    const longest=sample.length?sample[sample.length-1]:0,usual=sample.length?sample[Math.floor(sample.length*.97)]:0;
    const heading=Math.max(...column.label.split(' ').map(word=>textWidth(word,1,true)),textWidth(column.label,1,true)*(column.label.length<=10?1:.56));
    return Math.max(heading,Math.min(longest,usual*1.2,15),1)+2*PAD_X+.05;
  });
}
/** The least a column takes without breaking a word, a date or an ID in the middle. */
export function wordNeeds(report: Report) {
  return report.columns.map((column,index)=>{
    let most=Math.max(...column.label.split(' ').map(word=>textWidth(word,1,true)));
    for(const row of report.rows.slice(0,1500))for(const word of (row[index]||'').split(/ |(?=@)/)){if(word.length>24)continue;const width=textWidth(word,1);if(width>most)most=width;}
    return most+2*PAD_X+.05;
  });
}
const sumOf = (values: readonly number[]) => values.reduce((sum,value)=>sum+value,0);
/** The text size at which the columns fill the page width. */
export function fitSize(report: Report, inner: number) {
  const fit=inner/sumOf(columnNeeds(report)),words=inner/sumOf(wordNeeds(report));
  const size=Math.max(fit,Math.min(leastSize(report.columns.length,report.page),Math.max(6,words)));
  return Math.min(mostSize(report.page),size)*fontScale(report.font);
}
/* A list too wide for one page (owner, 21 Dec 2026, Employee Master's 31 columns: the text was tiny and IDs, phone
 * numbers and dates broke over two lines). When no word may break and the text would still be under `readable`, the
 * columns go on to a second page (a third, ...), side by side: Sr. No., the ID and the name stand on each of them. */
const readable = (page: PageName) => Math.min(pageSize(page).widthMm,pageSize(page).heightMm)>=297?8.5:7.5;
const ID_LABEL=/^(employee|emp\.?|asset|request|record|cmll)?\s*(id|code|no\.?|number|tag)$/i,NAME_LABEL=/^((employee|full|candidate|person)('s)?\s+)?name\s*\*?$/i;
/** The columns that stand on every page of a wide list: Sr. No., the ID and the name; without them the first column. */
export function repeatedColumns(labels: readonly string[]) {
  const from=isSerialLabel(labels[0])?1:0,near=labels.slice(0,from+6);
  const id=near.findIndex((label,index)=>index>=from&&ID_LABEL.test(label.trim())),name=near.findIndex((label,index)=>index>=from&&NAME_LABEL.test(label.trim()));
  const found=[id,name].filter(index=>index>=0).sort((a,b)=>a-b);
  return [...(from?[0]:[]),...(found.length?found:labels.length>from?[from]:[])];
}
/** The columns of each page across: one list of all of them when they fit. */
export function columnParts(report: Report, inner: number): number[][] {
  const all=report.columns.map((_,index)=>index),needs=wordNeeds(report),scale=fontScale(report.font);
  if(report.wide==='one'||report.columns.length<8||inner/sumOf(needs)>=readable(report.page)*Math.min(1,scale))return [all];
  const keep=repeatedColumns(report.columns.map(column=>column.label)),rest=all.filter(index=>!keep.includes(index));
  const room=inner/((readable(report.page)+.5)*scale)-sumOf(keep.map(index=>needs[index]));
  if(room<=0||rest.length<2)return [all];
  const total=sumOf(rest.map(index=>needs[index]));
  for(let count=Math.max(2,Math.ceil(total/room));count<=rest.length;count++){
    // As even as the order of the columns allows; one column wider than a page stands alone and wraps.
    const parts: number[][]=[[]];let used=0,done=0;
    for(const index of rest){
      const now=parts[parts.length-1],share=(total-done)/(count-parts.length+1);
      if(now.length&&parts.length<count&&(used+needs[index]>room||used+needs[index]/2>share)){done+=used;used=0;parts.push([index]);}
      else now.push(index);
      used+=needs[index];
    }
    if(parts.every(part=>part.length===1||sumOf(part.map(index=>needs[index]))<=room))return parts.map(part=>[...keep,...part]);
  }
  return [all];
}
/** Every page as it is laid out for the window and the PDF, one after the other. */
export function printHtml(report: Report, copies = 1) {
  const layout=layoutReport(report),size=pageSize(report.page);
  const sheets=layout.pages.map(items=>pageSvg(layout,items)).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(report.title)}</title><style>
@page{size:${report.page.toLowerCase()};margin:0}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;padding:0}
svg{display:block;width:${size.widthMm}mm;height:${size.heightMm-.6}mm;break-after:page;overflow:hidden}svg:last-child{break-after:auto}
</style></head><body>${Array.from({length:Math.max(1,Math.min(99,Math.trunc(copies)||1))},()=>sheets).join('')}</body></html>`;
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

/** The report of a list that has its own Print button: the same page as Smart Print. */
export const listReport = (input: {title: string; subtitle?: string; labels: readonly string[]; rows: readonly (readonly unknown[])[]; totals?: number; printedBy?: string}): Report => {
  const own=isSerialLabel(input.labels[0]),rows=input.rows.map((row,index)=>[...(own?[]:[String(index+1)]),...row.map(clean)]);
  return {title:clean(input.title)||'Report',subtitle:clean(input.subtitle),filters:'',printedBy:clean(input.printedBy),printedAt:printedStamp(),total:rows.length-(input.totals||0),
    columns:[{key:'__serial',label:'Sr. No.'},...input.labels.slice(own?1:0).map((label,index)=>({key:`c${index}`,label}))],rows,page:DEFAULT_PAGE,font:DEFAULT_FONT,...(input.totals?{totals:input.totals,hide:[]}:{})};
};

/* ---------- Excel (Pulse-II's look: server/xlsx-file.mjs) ---------- */
export async function reportWorkbook(report: Report) {
  const lines=[shows(report,'subtitle')&&report.subtitle,report.note,
    [shows(report,'count')&&countLine(report),shows(report,'printed')&&printedLine(report)].filter(Boolean).join(' · '),
    shows(report,'filters')&&report.filters&&`Filters: ${report.filters}`].filter((line): line is string=>Boolean(line));
  const top=reportTop(report.title,lines,shows(report,'company')?COMPANY:'').filter(line=>line.kind!=='title'||shows(report,'title'));
  const data=await xlsxFile({title:report.title,accent:accentOf(report),sheets:[{
    name:report.title,columns:report.columns.map(column=>column.label),rows:report.rows,top,...(report.totals?{totals:report.totals}:{}),report:true,page:report.page,...(report.wide?{wide:report.wide}:{}),repeat:repeatedColumns(report.columns.map(column=>column.label)),...(report.sign?.length?{foot:[report.sign]}:{}),
  }]});
  return new Blob([data],{type:XLSX_TYPE});
}

/* ---------- the page: laid out once for the window, the print and the PDF (a line is never cut between pages) ---------- */
// Helvetica widths (1/1000 em) of the characters 32 to 126.
const HELVETICA=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
// ₹ and … are wider in the PDF, where they are written Rs. and three dots.
const HELVETICA_BOLD=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const charWidth = (code: number, bold: boolean) => (code>=32&&code<=126?(bold?HELVETICA_BOLD:HELVETICA)[code-32]:code===0x20B9?1500:code===0x2026?834:580)/1000;
export const textWidth = (text: string, size: number, bold = false) => {let total=0;for(const char of text)total+=charWidth(char.codePointAt(0)!,bold);return total*size;};
/** The PDF's standard fonts know Latin-1 only: other letters are shown as "?". */
const latin = (text: string) => text.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/₹/g,'Rs.').replace(/…/g,'...').replace(/·/g,'·').replace(/[^\x20-\x7E -ÿ]/g,'?');
const pdfText = (text: string) => latin(text).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
/** Splits a cell into lines that fit `width`; a word longer than the line is broken, an e-mail or a path at a sign in it. */
export function wrapText(text: string, width: number, size: number, bold = false, maxLines = 8) {
  const words=clean(text).split(' ').filter(Boolean),lines: string[]=[];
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
      const sign=Math.max(...['@','/','_'].map(mark=>rest.lastIndexOf(mark,cut-(mark==='@'?0:1))+(mark==='@'?0:1)));
      if(sign>=3&&sign<=cut&&sign>cut*.4)cut=sign;
      push(rest.slice(0,cut));rest=rest.slice(cut);
    }
    current=rest;
  }
  if(current)push(current);
  if(lines.length>maxLines){lines.length=maxLines;lines[maxLines-1]=lines[maxLines-1].replace(/.{0,3}$/,'...');}
  return lines.length?lines:[''];
}
/** Column widths: what each needs, stretched together to the page width; a list too wide for it is squeezed and wraps. */
export function columnWidths(report: Report, size: number, available: number) {
  const natural=columnNeeds(report).map(need=>need*size),total=natural.reduce((sum,width)=>sum+width,0);
  if(total<=available){
    const fixed=report.columns.map(column=>column.key==='__serial'),kept=natural.reduce((sum,width,index)=>sum+(fixed[index]?width:0),0);
    if(fixed.every(Boolean))return natural.map(width=>width*available/total);
    return natural.map((width,index)=>fixed[index]?width:width*(available-kept)/(total-kept));
  }
  const words=wordNeeds(report),floor=natural.map((width,index)=>Math.min(width,words[index]*size)),least=floor.reduce((sum,width)=>sum+width,0);
  if(least>=available)return floor.map(width=>width*available/least);
  // The room left goes where it keeps the lines low: a long address gets more of it than a name or a short remark.
  const pad=(2*PAD_X+.05)*size,full=report.columns.map((_,index)=>{
    const sample=report.rows.slice(0,1500).map(row=>textWidth(row[index]||'',size)).sort((a,b)=>a-b);
    return sample.length?sample[Math.floor((sample.length-1)*.97)]:0;
  });
  const at=(lines: number)=>floor.map((width,index)=>Math.max(width,full[index]*(lines>1.05?1.18:1.02)/lines+pad));
  let low=1,high=40;
  if(sumOf(at(low))>available){for(let turn=0;turn<30;turn++){const middle=(low+high)/2;if(sumOf(at(middle))>available)low=middle;else high=middle;}}else high=low;
  const chosen=at(high),used=sumOf(chosen);
  return used>available?floor.map(width=>width*available/least):chosen.map(width=>width+(available-used)*width/used);
}
type PageItem =
  | {t: 'text'; x: number; y: number; text: string; size: number; bold: boolean; color: string; end?: number; mid?: number}
  | {t: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string}
  | {t: 'line'; x: number; y: number; w: number; width: number; color: string}
  | {t: 'head'; x: number; y: number; w: number; h: number; key: string; label: string};
/** across: how many pages side by side hold one set of lines (1 when every column fits one page). */
export type ReportLayout = {width: number; height: number; pages: PageItem[][]; across: number};
const INK='#28143F',SOFT='#6E6279';
/** The colour let down with white: part 1 is the colour itself. */
const tint=(hex: string, part: number)=>'#'+[1,3,5].map(at=>Math.round(255-(255-parseInt(hex.slice(at,at+2),16))*part).toString(16).padStart(2,'0')).join('').toUpperCase();
const TONES={good:'#15803D',wait:'#B45309',bad:'#B91C1C'};
/** Every page with what stands where, in points from the top left. The table always takes the full page width. */
export function layoutReport(report: Report): ReportLayout {
  const mm=72/25.4,page=pageSize(report.page),W=page.widthMm*mm,H=page.heightMm*mm,margin=10*mm,inner=W-2*margin;
  const big=page.widthMm>=297&&page.heightMm>=297?1.35:1; // the title of an A3 page is read from as far as its table
  const parts=columnParts(report,inner),across=parts.length;
  const pick=(part: number[]): Report=>across===1?report:{...report,columns:part.map(index=>report.columns[index]),rows:report.rows.slice(0,1500).map(row=>part.map(index=>row[index]))};
  const views=parts.map(pick);
  // One text size on every page across, so the pages laid side by side read as one sheet.
  // Not larger than reads well when the columns are squeezed: the room is better spent on fewer lines in a cell.
  const calm=across>1?Math.max((readable(report.page)+.5)*fontScale(report.font),Math.min(...views.map(view=>inner/sumOf(columnNeeds(view))))):Infinity;
  const size=Math.max(6,Math.min(calm,...views.map(view=>fitSize(view,inner)))),lineH=size*LINE,padX=size*PAD_X,padY=size*PAD_Y;
  const partWidths=views.map(view=>columnWidths(view,size,inner)),accent=accentOf(report);
  const grid=tint(accent,.2),band=tint(accent,.05),serialBand=tint(accent,.11),sumBand=tint(accent,.16);
  const serial=report.columns.map(column=>column.key==='__serial'),status=report.columns.map(column=>/^(status|result)$/i.test(column.label));
  const right=report.columns.map((column,index)=>!serial[index]&&numericColumn(column.label,report.rows.slice(0,800).map(row=>row[index])));
  const headCells=parts.map((part,at)=>part.map((index,place)=>wrapText(report.columns[index].label,partWidths[at][place]-2*padX+.2,size,true,4)));
  const headH=Math.max(1,...headCells.flat().map(lines=>lines.length))*lineH+2.6*padY,bottom=H-margin-14;
  const most=Math.max(3,Math.floor((bottom-margin-headH-2*padY)/lineH));
  // One set of lines is `across` pages: the first columns, then the next ones, with the same lines at the same height.
  const pages: PageItem[][]=[];let set: PageItem[][]=[],items: PageItem[]=[],y=0;
  const text=(x: number, base: number, value: string, bold: boolean, fontSize: number, color=INK, anchor?: {end?: number; mid?: number})=>{
    if(!value)return;
    const wide=anchor?textWidth(value,fontSize,bold):0;
    items.push({t:'text',x:anchor?.end!==undefined?anchor.end-wide:anchor?.mid!==undefined?anchor.mid-wide/2:x,y:base,text:value,size:fontSize,bold,color,...anchor});
  };
  /** The lines of a cell, in the middle of its height; numbers to the right, the serial in the centre. */
  const cell=(lines: string[], index: number, wide: number, x: number, top: number, height: number, bold: boolean, color: string)=>lines.forEach((line,at)=>
    text(x+padX,top+(height-lines.length*lineH)/2+size*.93+at*lineH,line,bold,size,color,serial[index]?{mid:x+wide/2}:right[index]?{end:x+wide-padX}:undefined));
  const startPage=(first: boolean, at: number)=>{
    items=set[at];y=margin;
    if(first){
      const small=8.5*big,line=small*1.45,edge=10*big,company=shows(report,'company'),titled=shows(report,'title');
      const side=[shows(report,'count')&&countLine(report),shows(report,'printed')&&printedLine(report)].filter((part): part is string=>Boolean(part));
      const room=inner-2*edge-(side.length?Math.max(...side.map(part=>textWidth(part,small)))+20:0);
      const titles=titled?wrapText(report.title,room,20*big,true,3):[];
      const tall=Math.max((company?line:0)+titles.length*23*big,side.length*line);
      if(tall){ // the name of the report, white on the colour of the page
        items.push({t:'rect',x:margin,y,w:inner,h:tall+13*big,fill:accent});
        let at=y+6*big;
        if(company){text(margin+edge,at+small,COMPANY,true,small,tint(accent,.2));at+=line;}
        for(const part of titles){text(margin+edge,at+19*big,part,true,20*big,'#FFFFFF');at+=23*big;}
        side.forEach((part,index)=>text(0,y+6*big+(tall-side.length*line)/2+small+index*line,part,false,small,'#FFFFFF',{end:W-margin-edge}));
        y+=tall+13*big;
      }
      const under=([[shows(report,'subtitle')?report.subtitle:'',false,INK],[report.note||'',true,INK],[shows(report,'filters')&&report.filters?`Filters: ${report.filters}`:'',false,SOFT]] as const)
        .flatMap(([value,bold,color])=>value?wrapText(value,inner-2*edge,small*1.15,bold,4).map(part=>({part,bold,color})):[]);
      if(under.length){
        const step=line*1.15,h=under.length*step+7*big;
        items.push({t:'rect',x:margin,y,w:inner,h,fill:tint(accent,.08)});
        under.forEach((one,index)=>text(margin+edge,y+3*big+small*1.15+index*step,one.part,one.bold,small*1.15,one.color));
        y+=h;
      }
      if(y>margin)y+=8*big;
    }
    items.push({t:'rect',x:margin,y,w:inner,h:headH,fill:accent});
    let x=margin;
    headCells[at].forEach((lines,place)=>{const index=parts[at][place],w=partWidths[at][place];cell(lines,index,w,x,y,headH,true,'#FFFFFF');items.push({t:'head',x,y,w,h:headH,key:report.columns[index].key,label:report.columns[index].label});x+=w;});
    y+=headH;
  };
  const newPage=(first: boolean)=>{
    if(!first)pages.push(...set);
    set=parts.map(()=>[]);parts.forEach((_,at)=>startPage(first,at));
  };
  newPage(true);
  if(!report.rows.length){items=set[0];text(margin+padX,y+padY+size,'No records match the filters.',false,size);y+=lineH+2*padY;}
  const signH=report.sign?.length?58*big:0,wrapRow=(row: string[])=>parts.map((part,at)=>part.map((index,place)=>wrapText(row[index],partWidths[at][place]-2*padX+.2,size,false,most)));
  const heightOf=(cells: string[][][])=>Math.max(...cells.flat().map(lines=>lines.length))*lineH+2*padY;
  const totalsFrom=report.rows.length-(report.totals||0);
  // Signatures never stand alone on a page: the last lines go over with them.
  const together=signH&&report.rows.length>3?report.rows.length-3:-1;
  report.rows.forEach((row,rowIndex)=>{
    const cells=wrapRow(row),height=heightOf(cells);
    const need=rowIndex===together?report.rows.slice(together).reduce((sum,line)=>sum+heightOf(wrapRow(line)),0)+signH:height;
    if(y+Math.min(need,bottom-margin-headH)>bottom)newPage(false);
    cells.forEach((line,at)=>{items=set[at];let x=margin;line.forEach((lines,place)=>{
      const index=parts[at][place],w=partWidths[at][place],sum=rowIndex>=totalsFrom,tone=status[index]?statusTone(row[index]):'';
      items.push({t:'rect',x,y,w,h:height,fill:sum?sumBand:serial[index]?serialBand:rowIndex%2?band:undefined,stroke:grid});
      cell(lines,index,w,x,y,height,sum||serial[index]||Boolean(tone),tone?TONES[tone]:serial[index]?accent:INK);x+=w;
    });});
    y+=height;
  });
  if(report.sign?.length){
    if(y+signH>bottom){pages.push(...set);set=[[]];y=margin;} // only when the last lines are very tall
    const each=inner/report.sign.length;y+=44*big;items=set[0];
    report.sign.forEach((who,index)=>{const x=margin+index*each+each*.12,w=each*.76;items.push({t:'line',x,y,w,width:.8,color:INK});const name=wrapText(who,w,9*big,true,1)[0];text(x+(w-textWidth(name,9*big,true))/2,y+12*big,name,true,9*big);});
  }
  pages.push(...set);
  pages.forEach((list,index)=>{
    const label=`${across>1&&list.some(item=>item.t==='head')?`Columns ${index%across+1} of ${across} · `:''}Page ${index+1} of ${pages.length}`,foot=7*big;
    list.push({t:'text',x:W-margin-textWidth(label,foot),y:H-margin+4,text:label,size:foot,bold:false,color:SOFT});
    if(shows(report,'title'))list.push({t:'text',x:margin,y:H-margin+4,text:wrapText(report.title,inner*.7,foot,false,1)[0],size:foot,bold:false,color:SOFT});
  });
  return {width:W,height:H,pages,across};
}
/** One page as a picture that prints sharp. sortable: the headings can be clicked (data-sort holds the column). */
export function pageSvg(layout: ReportLayout, items: readonly PageItem[], sortable = false) {
  const n=(value: number)=>value.toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(layout.width)} ${n(layout.height)}" font-family="Arial,Helvetica,'Liberation Sans','Noto Sans Devanagari',sans-serif">${items.map(item=>{
    if(item.t==='text')return `<text x="${n(item.end??item.mid??item.x)}"${item.end!==undefined?' text-anchor="end"':item.mid!==undefined?' text-anchor="middle"':''} y="${n(item.y)}" font-size="${n(item.size)}"${item.bold?' font-weight="700"':''} fill="${item.color}">${esc(item.text)}</text>`;
    if(item.t==='rect')return `<rect x="${n(item.x)}" y="${n(item.y)}" width="${n(item.w)}" height="${n(item.h)}" fill="${item.fill||'none'}"${item.stroke?` stroke="${item.stroke}" stroke-width=".4"`:''}/>`;
    if(item.t==='line')return `<rect x="${n(item.x)}" y="${n(item.y)}" width="${n(item.w)}" height="${n(item.width)}" fill="${item.color}"/>`;
    return sortable&&item.key!=='__serial'?`<rect data-sort="${esc(item.key)}" x="${n(item.x)}" y="${n(item.y)}" width="${n(item.w)}" height="${n(item.h)}" fill="transparent" style="cursor:pointer"><title>Sort by ${esc(item.label)}</title></rect>`:'';
  }).join('')}</svg>`;
}

/* ---------- PDF (drawn as text, so a list of thousands of lines stays small) ---------- */
function pdfPages(report: Report) {
  const {width:W,height:H,pages:laid}=layoutReport(report);
  const rgb=(hex: string)=>[1,3,5].map(at=>(parseInt(hex.slice(at,at+2),16)/255).toFixed(3)).join(' ');
  const pages=laid.map(items=>items.flatMap(item=>{
    if(item.t==='text')return [`BT ${rgb(item.color)} rg /${item.bold?'F2':'F1'} ${item.size.toFixed(2)} Tf ${item.x.toFixed(2)} ${(H-item.y).toFixed(2)} Td (${pdfText(item.text)}) Tj ET`];
    if(item.t==='line')return [`${rgb(item.color)} rg ${item.x.toFixed(2)} ${(H-item.y-item.width).toFixed(2)} ${item.w.toFixed(2)} ${item.width.toFixed(2)} re f`];
    if(item.t==='rect')return [`${item.fill?`${rgb(item.fill)} rg `:''}${item.stroke?`${rgb(item.stroke)} RG 0.4 w `:''}${item.x.toFixed(2)} ${(H-item.y-item.h).toFixed(2)} ${item.w.toFixed(2)} ${item.h.toFixed(2)} re ${item.fill&&item.stroke?'B':item.fill?'f':'S'}`];
    return [];
  }).join('\n'));
  return {W,H,pages};
}
const latinBytes=(part: string)=>{const bytes=new Uint8Array(part.length);for(let index=0;index<part.length;index++)bytes[index]=part.charCodeAt(index)&255;return bytes;};
export function reportPdf(report: Report) {
  const {W,H,pages}=pdfPages(report);
  return writePdf(report,W,H,pages.map(latinBytes),false);
}
/** The PDF that is downloaded: each page packed, so Employee Master's thousands of lines stay small enough to send. */
export async function reportPdfFile(report: Report) {
  const {W,H,pages}=pdfPages(report),plain=pages.map(latinBytes),packed: (Uint8Array|null)[]=[];
  for(let from=0;from<plain.length;from+=40)packed.push(...await Promise.all(plain.slice(from,from+40).map(page=>deflate(page,'deflate'))));
  return packed.every((page): page is Uint8Array=>page!==null)?writePdf(report,W,H,packed,true):writePdf(report,W,H,plain,false);
}
function writePdf(report: Report, W: number, H: number, pages: readonly Uint8Array[], deflated: boolean) {
  const encoder=new TextEncoder(),chunks: Uint8Array[]=[],offsets: number[]=[];let length=0;
  const push=(part: string)=>{const bytes=encoder.encode(part);chunks.push(bytes);length+=bytes.length;};
  const object=(number: number, body: string, stream?: Uint8Array)=>{
    offsets[number]=length;push(`${number} 0 obj\n${body}`);
    if(stream!==undefined){push('\nstream\n');chunks.push(stream);length+=stream.length;push('\nendstream');}
    push('\nendobj\n');
  };
  push('%PDF-1.4\n');
  const first=5;
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,`<< /Type /Pages /Kids [${pages.map((_,index)=>`${first+index*2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  object(3,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((content,index)=>{
    object(first+index*2,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${first+index*2+1} 0 R >>`);
    object(first+index*2+1,`<< /Length ${content.length}${deflated?' /Filter /FlateDecode':''} >>`,content);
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
  if(node.classList.contains('smart-print-anchor')||node.classList.contains('sort-then')||node.classList.contains('sort-level')||node.classList.contains('col-filter'))return '';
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
/** A heading as it reads: its parts apart, without a badge letter, a status or the controls that stand in it. */
export function headingText(heading: Element) {
  const copy=heading.cloneNode(true) as Element;
  copy.querySelectorAll('[role=status],[aria-hidden=true],[data-smart-print-skip],select,input,button,label:has(select),label:has(input)').forEach(node=>node.remove());
  return clean(nodeText(copy))||clean(heading.textContent);
}
/** The title of a table: the nearest heading above it inside its section, else the page name. */
export function tableTitle(table: Element, fallback = '') {
  const own=table.getAttribute('aria-label')||table.closest('[role=region][aria-label]')?.getAttribute('aria-label')||'';
  for(let node: Element|null=table.parentElement;node&&!node.matches('main,.content,body');node=node.parentElement){
    const headings=[...node.querySelectorAll('h1,h2,h3,h4,legend,caption')].filter(heading=>heading.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING||heading.closest('table')===table);
    const heading=headings[headings.length-1];
    if(heading&&headingText(heading))return headingText(heading);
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
