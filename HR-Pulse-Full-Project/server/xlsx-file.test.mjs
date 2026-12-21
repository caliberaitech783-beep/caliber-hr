import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {columnWidth,numericColumn,reportTop,xlsxFile,xlsxNumber,xlsxText} from './xlsx-file.mjs';

/** The files of a workbook, read from its central directory. */
export function unzip(bytes){
  const b=Buffer.from(bytes),out={};let at=b.readUInt32LE(b.length-6);
  for(let n=b.readUInt16LE(b.length-12);n>0;n--){
    const method=b.readUInt16LE(at+10),size=b.readUInt32LE(at+20),length=b.readUInt16LE(at+28),from=b.readUInt32LE(at+42),name=b.toString('utf8',at+46,at+46+length);
    const start=from+30+b.readUInt16LE(from+26)+b.readUInt16LE(from+28),data=b.subarray(start,start+size);
    out[name]=(method?inflateRawSync(data):data).toString('utf8');at+=46+length;
  }
  return out;
}
const cell=(xml,ref)=>new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(xml)?.[0]||'';

test('amounts written as text are numbers; IDs, dates and mixed columns are not',()=>{
  assert.equal(xlsxNumber('₹ 2,49,597.50'),249597.5);assert.equal(xlsxNumber('18,500'),18500);assert.equal(xlsxNumber('0012'),null);assert.equal(xlsxNumber('01-11-2026'),null);assert.equal(xlsxNumber('5%'),null);
  assert.equal(numericColumn('Gross Salary',['18,500','—','']),true);
  assert.equal(numericColumn('Bank Account No',['123456']),false);
  assert.equal(numericColumn('Aadhaar',['123412341234']),false);
  assert.equal(numericColumn('Vehicle',['128','V-840']),false);
  assert.equal(numericColumn('Remark',['','—']),false);
  assert.ok(columnWidth('A very long heading of many words that wraps',['1'])<30);
});

test('a report has its title, coloured headings, filter, frozen headings and A3 on one page width',async()=>{
  const files=unzip(await xlsxFile({title:'Salary & more',sheets:[{name:'Salary: Nov/2026',report:true,top:reportTop('Salary & more',['Majri OB']),foot:[['Prepared by','Approved by']],totals:1,
    columns:['Sr. No.','Employee ID','Name','Gross Salary'],rows:[['1','00012','=1+1','18,500'],['2','00013','Ravi\u0007','2,49,597'],['','','Total','2,68,097']]}]}));
  const xml=files['xl/worksheets/sheet1.xml'];
  assert.match(cell(xml,'A1'),/CALIBER MINING AND LOGISTICS LIMITED/);assert.match(cell(xml,'A2'),/Salary &amp; more/);assert.match(cell(xml,'A3'),/Majri OB/);
  assert.match(cell(xml,'D4'),/Gross Salary/);
  assert.match(cell(xml,'A5'),/<v>1<\/v>/);assert.match(cell(xml,'B5'),/00012/);assert.match(cell(xml,'D5'),/<v>18500<\/v>/);assert.match(cell(xml,'D6'),/<v>249597<\/v>/);
  assert.match(cell(xml,'C5'),/inlineStr.*=1\+1/);assert.doesNotMatch(xml,/<f>/);assert.match(cell(xml,'C6'),/_x0007_/);
  assert.match(xml,/ySplit="4"/);assert.match(xml,/<autoFilter ref="A4:D7"\/>/);assert.match(xml,/paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/);
  assert.match(xml,/Approved by/);
  assert.match(files['xl/workbook.xml'],/sheet name="Salary Nov 2026"/);
  // Excel refuses a sheet whose parts are in another order.
  const order=['<sheetPr>','<dimension','<sheetViews>','<cols>','<sheetData>','<autoFilter','<mergeCells','<printOptions','<pageMargins','<pageSetup','<headerFooter>'].map(part=>xml.indexOf(part));
  assert.deepEqual(order,[...order].sort((a,b)=>a-b));assert.ok(order.every(at=>at>0));
});

test('a file HR reads back keeps its headings on line 1 and every cell as given; an empty list still opens',async()=>{
  const xml=unzip(await xlsxFile({title:'Leave template',sheets:[{name:'Leave',columns:['Employee ID','Days'],rows:[['00012','5'],['00013',5]]}]}))['xl/worksheets/sheet1.xml'];
  assert.match(cell(xml,'A1'),/Employee ID/);assert.match(cell(xml,'B2'),/inlineStr/);assert.match(cell(xml,'B3'),/<v>5<\/v>/);
  assert.match(xml,/<oddHeader>.*Leave template/);
  const empty=unzip(await xlsxFile({title:'x',sheets:[{name:'Same',columns:['A'],rows:[]},{name:'same',columns:['A'],rows:[]}]}));
  assert.match(empty['xl/workbook.xml'],/name="Same".*name="same 2"/);assert.match(empty['xl/worksheets/sheet1.xml'],/autoFilter ref="A1:A1"/);
  assert.ok(xlsxText('x'.repeat(40000)).length<=32767);
});

test('a wide sheet prints on pages side by side with the number, ID and name on each; "one" keeps one page',async()=>{
  const {inflateRawSync}=await import('node:zlib');
  const read=async wide=>{
    const columns=['Sr. No.','Employee ID','Name',...Array.from({length:28},(_,index)=>`Detail number ${index+1}`)];
    const data=Buffer.from(await xlsxFile({title:'Wide',sheets:[{name:'Wide',columns,rows:[columns.map((_,index)=>index?`98765 4321${index}`:'1')],report:true,repeat:[0,1,2],wide}]}));
    let at=0,text='';
    while(data.readUInt32LE(at)===0x04034b50){const method=data.readUInt16LE(at+8),size=data.readUInt32LE(at+18),start=at+30+data.readUInt16LE(at+26)+data.readUInt16LE(at+28),part=data.subarray(start,start+size);text+=(method?inflateRawSync(part):part).toString('utf8');at=start+size;}
    return text;
  };
  const beside=await read();
  assert.match(beside,/pageOrder="overThenDown" fitToWidth="[2-9]"/);assert.match(beside,/'Wide'!\$A:\$C,'Wide'!\$1:\$1/);
  const one=await read('one');assert.match(one,/fitToWidth="1"/);assert.doesNotMatch(one,/\$A:\$C/);
});
