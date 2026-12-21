import ExcelJS, {type Borders, type Fill, type Font, type Worksheet} from 'exceljs';
import {siteDisplayName} from './siteNames';
import {shownMessSites,type MessPlan,type MessSite} from './salaryCalc';

/* Mess Master › Download Excel (owner, 1 Dec 2026: "add a download Excel button in Mess Master"). The live master
   (the saved one from /api/config, else the starting one) as two sheets: every site-wise line, and the mess plans, each
   with the salary deduction for the paid days in the yellow cell (26 by default). The formula follows the salary
   calculation (messAmt in salaryCalc.ts): per day = rate × paid days to the paisa, per month = the fixed
   amount, no rate = no deduction. Excel recalculates on open; each formula also carries its result for 26 days. */
export const MESS_EXCEL_PAID_DAYS=26;
const purple='FF5B2A86';
const font:Partial<Font>={name:'Arial',size:10},bold:Partial<Font>={...font,bold:true},input:Partial<Font>={...font,color:{argb:'FF0000FF'}};
const solid=(argb:string):Fill=>({type:'pattern',pattern:'solid',fgColor:{argb}});
const line={style:'thin',color:{argb:'FFBFBFBF'}} as const,borders:Partial<Borders>={top:line,left:line,bottom:line,right:line};
const RUPEE='"₹"#,##0.00;-"₹"#,##0.00;"-"';
const amountFor=(rate:number|null,per:string,days=MESS_EXCEL_PAID_DAYS)=>!rate?0:per==='day'?Math.round((rate*days+Number.EPSILON)*100)/100:rate;

function title(sheet:Worksheet,text:string){const cell=sheet.getCell('A1');cell.value=text;cell.font={name:'Arial',size:14,bold:true,color:{argb:purple}};}
function header(sheet:Worksheet,row:number,values:string[]){
 sheet.getRow(row).values=values;
 sheet.getRow(row).eachCell(cell=>{cell.font={...bold,color:{argb:'FFFFFFFF'}};cell.fill=solid(purple);cell.border=borders;cell.alignment={vertical:'middle',wrapText:true};});
}
function grid(sheet:Worksheet,from:number,to:number,columns:number){
 for(let r=from;r<=to;r++)for(let c=1;c<=columns;c++){const cell=sheet.getCell(r,c);if(!cell.font?.color)cell.font=font;cell.border=borders;cell.alignment={vertical:'top',wrapText:true};}
}

export type MessExcelInput={sites:MessSite[];plans:MessPlan[];updatedBy?:string;updatedAt?:string;today?:Date};

export async function messMasterExcel({sites,plans,updatedBy='',updatedAt='',today=new Date()}:MessExcelInput):Promise<ArrayBuffer>{
 const workbook=new ExcelJS.Workbook();
 workbook.creator='HR Pulse';
 workbook.calcProperties={fullCalcOnLoad:true};
 const asOf=today.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const changed=updatedAt?` Last changed by ${updatedBy||'HR'} on ${new Date(updatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}.`:'';

 const master=workbook.addWorksheet('Mess Master',{pageSetup:{paperSize:8 as never,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0},views:[{state:'frozen',ySplit:6}]});
 master.columns=[24,14,18,22,26,24,14,12,12,40,20].map(width=>({width}));
 title(master,'Site-wise Mess (Food) Deduction Master');
 master.getCell('A2').value='Paid days in the month';master.getCell('A2').font=bold;
 const days=master.getCell('B2');days.value=MESS_EXCEL_PAID_DAYS;days.fill=solid('FFFFFF00');days.font={...bold,color:{argb:'FF0000FF'}};days.border=borders;
 master.getCell('C2').value='← change the paid days (yellow cell); the last column recalculates.';master.getCell('C2').font={...font,italic:true};
 master.mergeCells('A3:K3');
 master.getCell('A3').value='How it is deducted from salary: per day = rate × paid days (to the paisa: ₹102.50 stays ₹102.50) · per month = fixed amount · blank rate = no deduction. HPC rules apply to HPC salary, Fixed-rate rules to Non-HPC salary. No mess deduction for Standard salary schemes.';
 master.getCell('A3').font=font;master.getCell('A3').alignment={wrapText:true};master.getRow(3).height=28;
 master.mergeCells('A4:K4');
 master.getCell('A4').value=`Source: HR Pulse › Master Configuration › Mess Master, downloaded ${asOf}.${changed}`;
 master.getCell('A4').font={...font,italic:true,color:{argb:'FF595959'}};
 const top=6;
 header(master,top,['Site','Company','Category','Duty / rate type','Designation','Applies to salary type','Deduction (₹)','Per','Food','Remark','Deduction for the paid days (₹)']);
 let row=top+1;
 const planText=plans.filter(plan=>plan.t!=='none').map(plan=>plan.label).join(', ');
 for(const site of shownMessSites(sites)){
  const name=siteDisplayName(site.site);
  if(site.plans){master.getRow(row).values=[name,site.company,'Camp and Non-Camp','HPC and Non-HPC','All designations','HPC and Non-HPC',null,'Mess plan','Allowed',`Mess plan – worker chooses: ${planText} (see sheet "Mess Plans")`,'See Mess Plans'];row++;continue;}
  if(!site.rules.length){master.getRow(row).values=[name,site.company,'–','–','All designations','All',null,'–','–','No deduction',0];master.getCell(`K${row}`).numFmt=RUPEE;row++;continue;}
  const fixedRated=site.rules.filter(rule=>rule.duty==='Fixed'&&rule.rate);
  for(const rule of site.rules){
   const special=rule.duty==='Fixed'&&rule.rate&&fixedRated.length>1;
   master.getRow(row).values=[name,site.company,rule.category==='Camp'?'Camp (Non-local)':'Non-Camp (Local)',rule.duty==='HPC'?'HPC Rate (8 hrs duty)':'Fixed Rate (12 hrs duty)',rule.designation||'All designations',
    rule.duty==='HPC'?'HPC':special?'Non-HPC (special approval)':'Non-HPC',rule.rate,rule.rate?rule.per:'–',rule.food,rule.remark];
   master.getCell(`G${row}`).numFmt=RUPEE;master.getCell(`G${row}`).font=input;
   master.getCell(`K${row}`).value={formula:`IF(G${row}="",0,IF(H${row}="day",ROUND(G${row}*$B$2,2),G${row}))`,result:amountFor(rule.rate,rule.per)};
   master.getCell(`K${row}`).numFmt=RUPEE;
   row++;
  }
 }
 const last=row-1;
 grid(master,top+1,last,11);
 master.autoFilter={from:`A${top}`,to:`K${last}`};
 master.getCell(`A${last+2}`).value='Special approval lines are individually approved rates, chosen per worker as "Special Approval (food)" on the joining form.';
 master.getCell(`A${last+2}`).font={...font,italic:true};

 const planSheet=workbook.addWorksheet('Mess Plans',{pageSetup:{paperSize:8 as never,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0}});
 planSheet.columns=[12,28,14,12,26,22].map(width=>({width}));
 title(planSheet,'Mess plans (mess-plan sites)');
 const planSites=shownMessSites(sites).filter(site=>site.plans).map(site=>siteDisplayName(site.site)).join(', ');
 planSheet.getCell('A2').value=`${planSites?planSites+': e':'E'}ach worker's plan is chosen on the joining form (Mess Plan). Paid days come from sheet "Mess Master", cell B2.`;
 planSheet.getCell('A2').font=font;
 header(planSheet,4,['Plan code','Plan','Rate (₹)','Per','How it is worked out','Deduction for the paid days (₹)']);
 plans.forEach((plan,index)=>{
  const r=5+index;
  planSheet.getRow(r).values=[plan.id,plan.label,plan.t==='none'?null:plan.r,plan.t==='none'?'–':plan.t,plan.t==='day'?'Rate × paid days':plan.t==='month'?'Fixed amount each month':'No deduction'];
  planSheet.getCell(`C${r}`).numFmt=RUPEE;planSheet.getCell(`C${r}`).font=input;
  planSheet.getCell(`F${r}`).value={formula:`IF(C${r}="",0,IF(D${r}="day",ROUND(C${r}*'Mess Master'!$B$2,2),C${r}))`,result:amountFor(plan.t==='none'?null:plan.r,plan.t)};
  planSheet.getCell(`F${r}`).numFmt=RUPEE;planSheet.getCell(`F${r}`).font={...font,color:{argb:'FF008000'}};
 });
 grid(planSheet,5,4+plans.length,6);
 return workbook.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
