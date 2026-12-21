import ExcelJS from 'exceljs';
import {downloadBlob} from './api';
import type {DatDay,DatRegister} from './ManualBiometric';

const EXCEL_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const WEEKDAY=['Su','Mo','Tu','We','Th','Fr','Sa'];
const hm=(minutes:number)=>`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
const fill=(argb:string):ExcelJS.Fill=>({type:'pattern',pattern:'solid',fgColor:{argb:'FF'+argb}});
const dayStyle=(day:DatDay):[string,string]=>day.onePunch?['FCD9EA','8F1356']:day.status==='P'?(day.tone==='orange'?['FDE3CF','9A3412']:day.tone==='violet'?['EEEDFE','3C3489']:day.tone==='roster'?['EEEDFE','3C3489']:['EAF3DE','27500A'])
 :day.status==='HD'?['FAEEDA','633806']:day.status==='A'?['FCEBEB','791F1F']:day.status==='MP'?['EEEDFE','3C3489']:day.status==='DO'?['E2E3E5','444441']:['FFF8E6','92400E'];
const dayTimes=(day:DatDay)=>day.status==='MP'&&day.box?.length?day.box:day.status==='MP'?[day.punches[0]?day.punches[0].time+' '+day.punches[0].kind:'',day.punches.length>1?day.punches[day.punches.length-1].time+' '+day.punches[day.punches.length-1].kind:'']
 :day.duties.length?[day.duties[0].inTime,day.duties[day.duties.length-1].outTime]:day.punches.length?[day.punches[0].time+' '+day.punches[0].kind,'']:['',''];

/** Other Staff Excel uses the same employee-by-date grid as the page, including each date's code, hours and In / Out. */
export function otherStaffWorkbook(data:DatRegister){
 const workbook=new ExcelJS.Workbook();
 const sheet=workbook.addWorksheet('Attendance',{pageSetup:{paperSize:8 as never,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0},views:[{state:'frozen',xSplit:4,ySplit:1}]});
 const fixed=['Sr.','Employee ID','Name','WH'],totals=['P','P short','HD','A','MP','DO','HM','Hours'];
 // One date is a two-cell card: status / worked hours at left, In / Out (or the MP reason) at right.
 // Excel cannot draw the page's rounded corners, but the shared fill and outer border keep the same visual grouping.
 const headings=[...fixed,...data.dates.flatMap(date=>[`${Number(date.slice(8))}\n${WEEKDAY[new Date(date+'T00:00:00Z').getUTCDay()]}`,'']),...totals];
 const header=sheet.addRow(headings);header.height=34;
 fixed.forEach((_,index)=>{
  const cell=header.getCell(index+1);
  cell.fill=fill('F3F0F7');cell.font={bold:true,color:{argb:'FF5C4D6E'}};cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
 });
 data.dates.forEach((date,index)=>{
  const first=fixed.length+index*2+1,last=first+1;sheet.mergeCells(1,first,1,last);
  const cell=header.getCell(first);cell.fill=fill('F3F0F7');cell.font={bold:true,color:{argb:WEEKDAY[new Date(date+'T00:00:00Z').getUTCDay()]==='Su'?'FFA12626':'FF5C4D6E'}};
  cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
 });
 const totalsStart=fixed.length+data.dates.length*2+1;
 totals.forEach((_,index)=>{const cell=header.getCell(totalsStart+index);cell.fill=fill('F3F0F7');cell.font={bold:true,color:{argb:'FF5C4D6E'}};cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};});
 data.people.forEach((person,index)=>{
  const byDate=new Map(person.days.map(day=>[day.date,day]));
  const row=sheet.addRow([index+1,`${person.code}\n${person.noPunch?'Exception list, no punch':'ID '+person.biometricId}`,`${person.name}\n${[person.designation,person.department].filter(Boolean).join(' · ')}`,person.workingHours??'Blank']);
  row.height=54;
  row.getCell(1).alignment={horizontal:'center',vertical:'middle'};
  row.getCell(2).alignment={vertical:'middle',wrapText:true};
  row.getCell(3).alignment={vertical:'middle',wrapText:true};row.getCell(3).font={bold:true,color:{argb:'FF29183D'}};
  row.getCell(4).alignment={horizontal:'center',vertical:'middle'};
  data.dates.forEach((date,dateIndex)=>{
   const day=byDate.get(date),left=row.getCell(fixed.length+dateIndex*2+1),right=row.getCell(fixed.length+dateIndex*2+2);
   left.alignment={horizontal:'center',vertical:'middle',wrapText:true};right.alignment={horizontal:'left',vertical:'middle',wrapText:true};
   if(!day){left.value='—';return;}
   const [inn,out]=dayTimes(day),status=[day.status+(day.marked?' •':'')+(day.tone==='roster'?' RC':'')];
   if(day.minutes>0&&day.status!=='MP')status.push(hm(day.minutes));
   const detail=day.duties.length||day.status==='MP'?[inn||'—',out||'—']:day.exception?['Exception']:[];
   left.value=status.join('\n');right.value=detail.join('\n');
   // A roster change day (owner, 15 Dec 2026) keeps the page's dashed purple edge, so it is told apart from violet (over 16 h).
   const [background,foreground]=dayStyle(day),colour={argb:'FF'+foreground},edge=day.tone==='roster'?{style:'mediumDashed' as ExcelJS.BorderStyle,color:{argb:'FF534AB7'}}:{style:'thin' as ExcelJS.BorderStyle,color:{argb:'FFB8AFC4'}},join={style:'thin' as ExcelJS.BorderStyle,color:{argb:'FFD8CDE6'}};
   for(const cell of [left,right])cell.fill=fill(background);
   left.font={bold:true,color:colour};right.font={color:colour};
   left.border={top:edge,bottom:edge,left:edge,right:join};right.border={top:edge,bottom:edge,left:join,right:edge};
  });
  const totalValues=[person.totals.P,person.totals.POrange,person.totals.HD,person.totals.A,person.totals.MP,person.totals.DO,person.totals.HM,hm(person.totals.minutes)];
  totalValues.forEach((value,totalIndex)=>{const cell=row.getCell(totalsStart+totalIndex);cell.value=value;cell.alignment={horizontal:'center',vertical:'middle'};cell.fill=fill('FAF8FC');if(totalIndex===totalValues.length-1)cell.font={bold:true,color:{argb:'FF29183D'}};});
  row.eachCell(cell=>{cell.border={...cell.border,bottom:{style:'thin',color:{argb:'FFD8CDE6'}}};});
 });
 [6,22,34,8].forEach((width,index)=>{sheet.getColumn(index+1).width=width;});
 data.dates.forEach((_,index)=>{sheet.getColumn(fixed.length+index*2+1).width=7;sheet.getColumn(fixed.length+index*2+2).width=17;});
 totals.forEach((_,index)=>{sheet.getColumn(totalsStart+index).width=10;});
 if(sheet.rowCount>1)sheet.autoFilter={from:{row:1,column:1},to:{row:sheet.rowCount,column:fixed.length}};
 sheet.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0};
 return workbook;
}

export async function downloadOtherStaffExcel(data:DatRegister,site:string){
 const workbook=otherStaffWorkbook(data);
 const name=`other-staff-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${data.from}-to-${data.to}.xlsx`;
 downloadBlob(name,new Blob([await workbook.xlsx.writeBuffer()],{type:EXCEL_TYPE}));
}
