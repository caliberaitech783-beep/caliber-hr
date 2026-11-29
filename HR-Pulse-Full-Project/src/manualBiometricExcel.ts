import ExcelJS from 'exceljs';
import {downloadBlob} from './api';
import type {DatDay,DatRegister} from './ManualBiometric';

const EXCEL_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const WEEKDAY=['Su','Mo','Tu','We','Th','Fr','Sa'];
const hm=(minutes:number)=>`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
const fill=(argb:string):ExcelJS.Fill=>({type:'pattern',pattern:'solid',fgColor:{argb:'FF'+argb}});
const dayStyle=(day:DatDay):[string,string]=>day.status==='P'?(day.tone==='orange'?['FDE3CF','9A3412']:day.tone==='violet'?['EEEDFE','3C3489']:['EAF3DE','27500A'])
 :day.status==='HD'?['FAEEDA','633806']:day.status==='A'?['FCEBEB','791F1F']:day.status==='MP'?['FAECE7','712B13']:day.status==='DO'?['E2E3E5','444441']:['FFF8E6','92400E'];
const dayTimes=(day:DatDay)=>day.status==='MP'&&day.box?.length?day.box:day.status==='MP'?[day.punches[0]?day.punches[0].time+' '+day.punches[0].kind:'',day.punches.length>1?day.punches[day.punches.length-1].time+' '+day.punches[day.punches.length-1].kind:'']
 :day.duties.length?[day.duties[0].inTime,day.duties[day.duties.length-1].outTime]:day.punches.length?[day.punches[0].time+' '+day.punches[0].kind,'']:['',''];

/** Other Staff Excel uses the same employee-by-date grid as the page, including each date's code, hours and In / Out. */
export function otherStaffWorkbook(data:DatRegister){
 const workbook=new ExcelJS.Workbook();
 const sheet=workbook.addWorksheet('Attendance',{views:[{state:'frozen',xSplit:4,ySplit:1}]});
 const fixed=['Sr.','Employee ID','Name','WH'],totals=['P','P short','HD','A','MP','DO','HM','Hours'];
 const headings=[...fixed,...data.dates.map(date=>`${Number(date.slice(8))}\n${WEEKDAY[new Date(date+'T00:00:00Z').getUTCDay()]}`),...totals];
 const header=sheet.addRow(headings);header.height=34;
 header.eachCell((cell,column)=>{
  cell.fill=fill('F3F0F7');cell.font={bold:true,color:{argb:'FF5C4D6E'}};cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
  const date=data.dates[column-fixed.length-1];if(date&&WEEKDAY[new Date(date+'T00:00:00Z').getUTCDay()]==='Su')cell.font={bold:true,color:{argb:'FFA12626'}};
 });
 data.people.forEach((person,index)=>{
  const byDate=new Map(person.days.map(day=>[day.date,day]));
  const row=sheet.addRow([index+1,`${person.code}\n${person.noPunch?'Exception list, no punch':'ID '+person.biometricId}`,`${person.name}\n${[person.designation,person.department].filter(Boolean).join(' · ')}`,person.workingHours??'Blank']);
  row.height=54;
  row.getCell(1).alignment={horizontal:'center',vertical:'middle'};
  row.getCell(2).alignment={vertical:'middle',wrapText:true};
  row.getCell(3).alignment={vertical:'middle',wrapText:true};row.getCell(3).font={bold:true,color:{argb:'FF29183D'}};
  row.getCell(4).alignment={horizontal:'center',vertical:'middle'};
  data.dates.forEach((date,dateIndex)=>{
   const day=byDate.get(date),cell=row.getCell(fixed.length+dateIndex+1);cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
   if(!day){cell.value='—';return;}
   const [inn,out]=dayTimes(day),lines=[day.status+(day.marked?' •':'')];
   if(day.minutes>0&&day.status!=='MP')lines.push(hm(day.minutes));
   if(day.duties.length||day.status==='MP')lines.push(inn||'—',out||'—');
   else if(day.exception)lines.push('Exception');
   cell.value=lines.join('\n');const [background,foreground]=dayStyle(day);cell.fill=fill(background);cell.font={bold:true,color:{argb:'FF'+foreground}};
   cell.border={top:{style:'thin',color:{argb:'FFFFFFFF'}},bottom:{style:'thin',color:{argb:'FFFFFFFF'}},left:{style:'thin',color:{argb:'FFFFFFFF'}},right:{style:'thin',color:{argb:'FFFFFFFF'}}};
  });
  const totalValues=[person.totals.P,person.totals.POrange,person.totals.HD,person.totals.A,person.totals.MP,person.totals.DO,person.totals.HM,hm(person.totals.minutes)];
  totalValues.forEach((value,totalIndex)=>{const cell=row.getCell(fixed.length+data.dates.length+totalIndex+1);cell.value=value;cell.alignment={horizontal:'center',vertical:'middle'};cell.fill=fill('FAF8FC');if(totalIndex===totalValues.length-1)cell.font={bold:true,color:{argb:'FF29183D'}};});
  row.eachCell(cell=>{cell.border={...cell.border,bottom:{style:'thin',color:{argb:'FFD8CDE6'}}};});
 });
 [6,22,34,8].forEach((width,index)=>{sheet.getColumn(index+1).width=width;});
 data.dates.forEach((_,index)=>{sheet.getColumn(fixed.length+index+1).width=18;});
 totals.forEach((_,index)=>{sheet.getColumn(fixed.length+data.dates.length+index+1).width=10;});
 if(sheet.rowCount>1)sheet.autoFilter={from:{row:1,column:1},to:{row:sheet.rowCount,column:headings.length}};
 sheet.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0};
 return workbook;
}

export async function downloadOtherStaffExcel(data:DatRegister,site:string){
 const workbook=otherStaffWorkbook(data);
 const name=`other-staff-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${data.from}-to-${data.to}.xlsx`;
 downloadBlob(name,new Blob([await workbook.xlsx.writeBuffer()],{type:EXCEL_TYPE}));
}
