/**
 * The one Excel writer of HR Pulse (owner, 21 Dec 2026: "all the Excels should be savable in Excel format only, not
 * CSV", "a presentable view like we have in MIS2"). Used by the browser (src/excelFiles.ts) and the server; no package.
 *
 * The look is Pulse-II's report workbook (caliber-mis shared/report-xlsx.mjs, xlsx-layout.mjs): title and record line,
 * coloured headings that wrap, filter buttons, frozen headings, banded lines, Sr. No. 1-5 red / 6-10 orange / 11 on
 * green, A3 landscape with every column on one page width, page number at the foot. HR's purple instead of navy.
 *
 * sheet: {name, columns: [label | {label, width}], rows: unknown[][], top?, foot?, totals?, report?, page?}
 *  - top: [{text, kind: 'company'|'title'|'line'}] lines above the headings. Left out, the headings are line 1, which is
 *    what HR's own imports read: never give `top` to a file that is imported back.
 *  - report: true turns amounts written as text ("₹ 18,500") into numbers. An imported-back file keeps its cells.
 *  - totals: how many of the last lines are totals (bold). foot: lines under the table (signatures).
 */
export const XLSX_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const HR_PURPLE='#6A2DB8';
const PAPER={A4:9,A3:8,Legal:5};
const CELL_LIMIT=32767,CUT=' … (cut here: an Excel cell holds at most 32,767 characters)';

const esc=value=>value.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/** Text of a cell: control characters Excel refuses are written its own way (_x000D_). */
export const xlsxText=value=>{
  const text=String(value??''),kept=text.length>CELL_LIMIT?text.slice(0,CELL_LIMIT-CUT.length)+CUT:text;
  return esc(kept.replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/\r\n/g,'\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000d\u000e-\u001f\ufffe\uffff]/g,c=>`_x${c.charCodeAt(0).toString(16).padStart(4,'0').toUpperCase()}_`));
};
export const cellName=(column,row)=>{let name='',n=column+1;while(n){n--;name=String.fromCharCode(65+n%26)+name;n=Math.floor(n/26);}return name+(row+1);};

const BLANK=/^(|—|–|-)$/;
const NUMBER=/^-?(?:0|[1-9]\d{0,2}(?:,\d{2,3})+|[1-9]\d*)(?:\.\d{1,6})?$/;
/** Headings whose figures are names, not amounts: never added up, a leading zero kept. */
const IDENTIFIER=/\b(id|ids|code|codes|account|a\/c|aadhaar|aadhar|pan|uan|esic|esi|ifsc|mobile|phone|contact|whatsapp|pin|pincode|serial|number|no|nos|ref|reference|form|receipt|utr|imei|mac|licence|license|vehicle|door|tag|policy|month|year|date|time|period)\b/i;
const MONEY=/salary|amount|gross|\bnet\b|deduct|₹|\brs\b|\binr\b|\bpay\b|payable|\brate\b|balance|advance|earning|\bcost\b|\bvalue\b|\bemi\b|recover|pending|\bctc\b|basic|allowance|\bdue\b|\bloan\b|wage/i;
const figure=text=>text.replace(/^(?:₹|rs\.?|inr)\s*/i,'').trim();
export function xlsxNumber(value){
  if(typeof value==='number')return Number.isFinite(value)?value:null;
  const text=figure(String(value??'').trim());
  if(!NUMBER.test(text)||text.replace(/\D/g,'').length>15)return null;
  return Number(text.replace(/,/g,''));
}
export const isSerialLabel=label=>/^(sr\.?|s\.? ?no\.?|sr\.? ?no\.?|serial no\.?|#)$/i.test(String(label).trim());
/** A column is saved as numbers only when every filled cell is one: "128" beside "V-840" stays text. */
export function numericColumn(label,values){
  if(IDENTIFIER.test(String(label))&&!isSerialLabel(label))return false;
  let seen=false;
  for(const value of values){if(BLANK.test(String(value??'').trim()))continue;if(xlsxNumber(value)===null)return false;seen=true;}
  return seen;
}

/* ---------- widths ---------- */
const linesIn=(label,room)=>{let lines=1,used=0;for(const word of String(label).split(/\s+/).filter(Boolean)){if(used&&used+1+word.length>room){lines++;used=word.length;}else used+=(used?1:0)+word.length;}return lines;};
/** Wide enough for the longest cell line (up to 48, longer wraps); a heading wraps on to three lines at most. */
export function columnWidth(label,values){
  let cell=0;
  for(const value of values)for(const line of String(value??'').split('\n'))if(line.length>cell)cell=line.length;
  let room=Math.max(0,...String(label).split(/\s+/).map(word=>word.length));
  while(room<46&&linesIn(label,room)>3)room++;
  return Math.min(48,Math.max(8,cell+4,room+4));
}

/* ---------- styles ---------- */
// Cell styles in the order of <cellXfs>.
const S={plain:0,company:1,title:2,line:3,head:4,text:5,int:7,money:9,paise:11,serial:13,total:16,sign:20};
const tint=(hex,part)=>[1,3,5].map(at=>Math.round(255-(255-parseInt(hex.slice(at,at+2),16))*part).toString(16).padStart(2,'0')).join('').toUpperCase();
function stylesXml(accent){
  const strong=accent.slice(1).toUpperCase(),band=tint(accent,.05),line=tint(accent,.28),sum=tint(accent,.14);
  const font=(size,extra='')=>`<font>${extra.includes('<b/>')?'<b/>':''}${extra.includes('<i/>')?'<i/>':''}<sz val="${size}"/>${(/<color[^>]*>/.exec(extra)||[''])[0]}<name val="Calibri"/><family val="2"/></font>`;
  const colour=rgb=>`<color rgb="FF${rgb}"/>`,fill=rgb=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const edge=(side,rgb,style='thin')=>`<${side} style="${style}">${colour(rgb)}</${side}>`;
  const xf=(f,fi,b,n,align)=>`<xf numFmtId="${n}" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
  const left='horizontal="left" vertical="top" wrapText="1" indent="1"',right='horizontal="right" vertical="top" indent="1"',centre='horizontal="center" vertical="center" wrapText="1"';
  const xfs=[
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    xf(1,0,0,0,'vertical="center"'),xf(2,0,0,0,'vertical="center"'),xf(3,0,0,0,'vertical="center" wrapText="1"'),
    xf(4,2,1,0,centre),
    xf(0,0,1,0,left),xf(0,3,1,0,left),xf(0,0,1,0,right),xf(0,3,1,0,right),
    xf(0,0,1,164,right),xf(0,3,1,164,right),xf(0,0,1,165,right),xf(0,3,1,165,right),
    xf(4,4,1,0,centre),xf(4,5,1,0,centre),xf(4,6,1,0,centre),
    xf(5,7,1,0,left),xf(5,7,1,0,right),xf(5,7,1,164,right),xf(5,7,1,165,right),
    xf(5,0,2,0,'horizontal="center" vertical="top" wrapText="1"'),
  ];
  // Indian grouping: 18,500 · 2,49,597 · 1,02,50,000.
  const grouped=tail=>`[&gt;=10000000]##\\,##\\,##\\,##0${tail};[&gt;=100000]##\\,##\\,##0${tail};##,##0${tail}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="${grouped('')}"/><numFmt numFmtId="165" formatCode="${grouped('.00')}"/></numFmts>`+
    `<fonts count="6">${font(11)}${font(10,'<b/>'+colour('6E6279'))}${font(16,'<b/>'+colour(strong))}${font(10,'<i/>'+colour('6E6279'))}${font(11,'<b/>'+colour('FFFFFF'))}${font(11,'<b/>')}</fonts>`+
    `<fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill(strong)}${fill(band)}${fill('DC2626')}${fill('EA580C')}${fill('16A34A')}${fill(sum)}</fills>`+
    `<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border>${edge('left',line)}${edge('right',line)}${edge('top',line)}${edge('bottom',line)}<diagonal/></border><border><left/><right/>${edge('top','28143F')}<bottom/><diagonal/></border></borders>`+
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

/* ---------- one worksheet ---------- */
const inline=(ref,style,value)=>`<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xlsxText(value)}</t></is></c>`;
function worksheet(sheet,title){
  const columns=sheet.columns.map(column=>typeof column==='string'?{label:column}:column),count=Math.max(1,columns.length);
  const rows=sheet.rows,top=sheet.top||[],report=Boolean(sheet.report),headRow=top.length;
  const labels=columns.map(column=>String(column.label??'').replace(/\s+/g,' ').trim());
  const kinds=labels.map((label,index)=>{
    const values=rows.map(row=>row[index]);
    const serial=isSerialLabel(label)&&index===0;
    const written=values.filter(value=>typeof value==='string'&&!BLANK.test(value.trim()));
    const numeric=report||serial?numericColumn(label,values):false;
    const money=report&&numeric&&(MONEY.test(label)||written.some(value=>/[,₹]/.test(value)));
    const paise=money&&values.some(value=>{const n=xlsxNumber(value);return n!==null&&!Number.isInteger(n);});
    return {serial:serial&&numeric,numeric,style:paise?S.paise:money?S.money:S.int};
  });
  const natural=columns.map((column,index)=>column.width||columnWidth(labels[index],rows.map(row=>row[index]))),plainWidth=natural.reduce((sum,width)=>sum+width,0);
  // A short report is stretched towards the page width (150 characters at 11 pt on A3 landscape).
  const stretch=report&&plainWidth<150?Math.min(1.7,150/plainWidth):1,widths=natural.map((width,index)=>kinds[index].serial?width:Math.round(width*stretch*10)/10);
  const total=widths.reduce((sum,width)=>sum+width,0);
  // A long line above the table wraps inside what a screen shows, not across a hundred columns.
  let span=0,across=0;while(span<count&&across<130){across+=widths[span];span++;}
  const merges=[],xml=[];
  const wide=(at,text,style,height)=>{
    xml.push(`<row r="${at+1}" ht="${height}" customHeight="1">${inline(cellName(0,at),style,text)}</row>`);
    if(span>1)merges.push(`${cellName(0,at)}:${cellName(span-1,at)}`);
  };
  top.forEach((line,at)=>wide(at,line.text,line.kind==='title'?S.title:line.kind==='company'?S.company:S.line,
    line.kind==='title'?26:line.kind==='company'?16:Math.max(1,Math.ceil(String(line.text).length/Math.max(20,across*1.05)))*14+2));
  const headLines=Math.max(1,...labels.map((label,index)=>linesIn(label,Math.max(1,Math.floor(widths[index])-3))));
  xml.push(`<row r="${headRow+1}" ht="${Math.max(26,headLines*15+8)}" customHeight="1">${labels.map((label,index)=>inline(cellName(index,headRow),S.head,label)).join('')}</row>`);
  const totalsFrom=rows.length-(sheet.totals||0);
  rows.forEach((row,index)=>{
    const at=headRow+1+index,band=index%2,sum=index>=totalsFrom;let cells='';
    for(let column=0;column<count;column++){
      const raw=row[column],value=raw??'',kind=kinds[column],ref=cellName(column,at);
      const number=kind.numeric?xlsxNumber(value):typeof value==='number'&&Number.isFinite(value)?value:null;
      const base=number===null?S.text:kind.numeric?kind.style:S.int;
      const style=sum?S.total+(number===null?0:base===S.money?2:base===S.paise?3:1):kind.serial&&number!==null?S.serial+(number<=5?0:number<=10?1:2):base+band;
      cells+=number!==null?`<c r="${ref}" s="${style}"><v>${number}</v></c>`:value===''?`<c r="${ref}" s="${style}"/>`:inline(ref,style,value);
    }
    xml.push(`<row r="${at+1}">${cells}</row>`);
  });
  const last=headRow+rows.length;
  let next=last+1;
  for(const cells of sheet.foot||[]){ // signature lines: three rows free, then a rule with who signs under it
    next+=3;let column=0;const each=Math.max(1,Math.floor(span/cells.length)),out=[];
    for(const text of cells){
      const end=Math.min(count-1,column+(each>2?each-1:each)-1);
      if(column>=count)break;
      for(let c=column;c<=end;c++)out.push(c===column?inline(cellName(c,next),S.sign,text):`<c r="${cellName(c,next)}" s="${S.sign}"/>`);
      if(end>column)merges.push(`${cellName(column,next)}:${cellName(end,next)}`);
      column+=each;
    }
    xml.push(`<row r="${next+1}" ht="30" customHeight="1">${out.join('')}</row>`);next++;
  }
  const page=/^(A3|A4|Legal) (landscape|portrait)$/.exec(sheet.page||'')||['','A3','landscape'];
  const freeze=count>1&&isSerialLabel(labels[0])?1:0;
  const pane=`<pane${freeze?' xSplit="1"':''} ySplit="${headRow+1}" topLeftCell="${cellName(freeze,headRow+1)}" activePane="${freeze?'bottomRight':'bottomLeft'}" state="frozen"/>`;
  const foot=text=>String(text).replace(/&/g,'&&').slice(0,90);
  // A file whose headings are line 1 (HR imports it back) still prints with its title, in the page header.
  const header=headRow?'':`<oddHeader>${esc(`&L&B&12${foot(title)}`)}</oddHeader>`;
  const range=`A${headRow+1}:${cellName(count-1,last)}`;
  return {range,headRow,xml:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${cellName(count-1,Math.max(last,next-1))}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((width,index)=>`<col min="${index+1}" max="${index+1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${xml.join('')}</sheetData>`+
    // The order of these parts is Excel's: filter, merged cells, margins, page, header and footer.
    `<autoFilter ref="${range}"/>${merges.length?`<mergeCells count="${merges.length}">${merges.map(ref=>`<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`:''}<printOptions horizontalCentered="${total<150?1:0}"/><pageMargins left="0.4" right="0.4" top="${headRow?0.45:0.7}" bottom="0.55" header="0.25" footer="0.25"/><pageSetup paperSize="${PAPER[page[1]]}" orientation="${page[2]}" fitToWidth="1" fitToHeight="0"/><headerFooter>${header}<oddFooter>${esc(`&L&8${foot(title)}&C&8Page &P of &N&R&8&D`)}</oddFooter></headerFooter></worksheet>`};
}

/* ---------- the package (a ZIP) ---------- */
const TABLE=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=data=>{let c=0xffffffff;for(let i=0;i<data.length;i++)c=TABLE[(c^data[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;};
async function deflate(data){
  if(typeof CompressionStream==='undefined')return null;
  try{
    const stream=new CompressionStream('deflate-raw'),writer=stream.writable.getWriter(),reader=stream.readable.getReader(),chunks=[];let size=0;
    const written=writer.write(data).then(()=>writer.close());written.catch(()=>{});
    for(;;){const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.length;}
    await written;
    const out=new Uint8Array(size);let at=0;for(const chunk of chunks){out.set(chunk,at);at+=chunk.length;}
    return out;
  }catch{return null;} // an older browser: stored as it is, a larger file that opens the same
}
async function pack(files){
  const encoder=new TextEncoder(),parts=[],central=[];let offset=0;
  const record=(size,fields)=>{const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);for(const [at,length,value] of fields)length===2?view.setUint16(at,value,true):view.setUint32(at,value,true);return bytes;};
  const now=new Date(),time=now.getHours()<<11|now.getMinutes()<<5|now.getSeconds()>>1,day=now.getFullYear()-1980<<9|now.getMonth()+1<<5|now.getDate();
  for(const [path,text] of files){
    const name=encoder.encode(path),data=encoder.encode(text),small=await deflate(data),body=small||data,method=small?8:0,crc=crc32(data);
    parts.push(record(30,[[0,4,0x04034b50],[4,2,20],[8,2,method],[10,2,time],[12,2,day],[14,4,crc],[18,4,body.length],[22,4,data.length],[26,2,name.length]]),name,body);
    central.push(record(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[10,2,method],[12,2,time],[14,2,day],[16,4,crc],[20,4,body.length],[24,4,data.length],[28,2,name.length],[42,4,offset]]),name);
    offset+=30+name.length+body.length;
  }
  const size=central.reduce((sum,part)=>sum+part.length,0),all=[...parts,...central,record(22,[[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,size],[16,4,offset]])];
  const out=new Uint8Array(all.reduce((sum,part)=>sum+part.length,0));let at=0;for(const part of all){out.set(part,at);at+=part.length;}
  return out;
}

/** The workbook as bytes. title: used in the page footer and the file's properties. */
export async function xlsxFile({title='Report',accent=HR_PURPLE,sheets}){
  const colour=/^#[0-9a-f]{6}$/i.test(accent)?accent:HR_PURPLE,used=new Set();
  const names=sheets.map((sheet,index)=>{
    const base=String(sheet.name||'').replace(/[\u0000-\u001f[\]:*?/\\]/g,' ').replace(/\s+/g,' ').replace(/^[\s']+|[\s']+$/g,'').slice(0,31).trim()||`Sheet ${index+1}`;
    let name=base;for(let n=2;used.has(name.toLowerCase());n++)name=`${base.slice(0,27)} ${n}`;
    used.add(name.toLowerCase());return name;
  });
  const made=sheets.map((sheet,index)=>worksheet(sheet,sheets.length>1?names[index]:title));
  const quoted=name=>esc(`'${name.replace(/'/g,"''")}'`),absolute=range=>range.replace(/([A-Z]+)(\d+)/g,'$$$1$$$2');
  const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',office='http://schemas.openxmlformats.org/officeDocument/2006/relationships',packageNs='http://schemas.openxmlformats.org/package/2006';
  return pack([
    ['[Content_Types].xml',`${head}<Types xmlns="${packageNs}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${made.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels',`${head}<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${packageNs}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml',`${head}<cp:coreProperties xmlns:cp="${packageNs}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xlsxText(title)}</dc:title><dc:creator>HR Pulse</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0,19)}Z</dcterms:created></cp:coreProperties>`],
    ['xl/_rels/workbook.xml.rels',`${head}<Relationships xmlns="${packageNs}/relationships">${made.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${office}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${made.length+1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml',stylesXml(colour)],
    ['xl/workbook.xml',`${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${office}"><sheets>${names.map((name,i)=>`<sheet name="${esc(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets><definedNames>${made.map((sheet,i)=>`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${quoted(names[i])}!${absolute(sheet.range)}</definedName>`).join('')}${made.map((sheet,i)=>`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${quoted(names[i])}!$${sheet.headRow+1}:$${sheet.headRow+1}</definedName>`).join('')}</definedNames></workbook>`],
    ...made.map((sheet,i)=>[`xl/worksheets/sheet${i+1}.xml`,sheet.xml]),
  ]);
}

/** The lines above the headings of a report: company, title, what it is of, how many records and when. */
export const reportTop=(title,lines=[],company='CALIBER MINING AND LOGISTICS LIMITED')=>[
  ...(company?[{text:company,kind:'company'}]:[]),{text:title,kind:'title'},...lines.filter(Boolean).map(text=>({text,kind:'line'}))];
