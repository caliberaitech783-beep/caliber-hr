// @vitest-environment node
import {Workbook,type CellFormulaValue} from 'exceljs';
import {afterEach,expect,it} from 'vitest';
import {messMasterExcel} from './messMasterExcel';
import {DEFAULT_MESS_SITES,MESS_PLANS,applyMessMaster} from './salaryCalc';

afterEach(()=>applyMessMaster(null));
async function open(buffer:ArrayBuffer){const workbook=new Workbook();await workbook.xlsx.load(buffer);return workbook;}
const formula=(value:unknown)=>value as CellFormulaValue;

it('writes every site-wise line and mess plan with the deduction for the paid days',async()=>{
 const workbook=await open(await messMasterExcel({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS,today:new Date('2026-12-01T06:00:00Z')}));
 const master=workbook.getWorksheet('Mess Master')!;
 expect(master.getCell('B2').value).toBe(26);
 expect(String(master.getCell('A4').value)).toMatch(/downloaded 01 Dec 2026, 11:30 am\./i);
 expect(master.getRow(6).values).toEqual([undefined,'Site','Company','Category','Duty / rate type','Designation','Applies to salary type','Deduction (₹)','Per','Food','Remark','Deduction for the paid days (₹)']);
 // 19 lines: Jayant OB East and West are one line, Jayant OB (owner, 18 Dec 2026).
 const rows=Array.from({length:19},(_,i)=>master.getRow(7+i));
 expect(master.getCell('A26').value).toBeNull();
 expect(rows.filter(row=>row.getCell(1).value==='Jayant OB')).toHaveLength(1);
 // Display names, as on the screen.
 expect(rows.map(row=>row.getCell(1).value)).toContain('Dudhichua OB West');
 const majri=rows.filter(row=>row.getCell(1).value==='Majri OB');
 expect(majri.map(row=>row.getCell(7).value)).toEqual([205,102.5,null]);
 const camp=formula(majri[0].getCell(11).value);
 expect(camp.formula).toBe(`IF(G${majri[0].number}="",0,IF(H${majri[0].number}="day",ROUND(G${majri[0].number}*$B$2,2),G${majri[0].number}))`);
 expect(camp.result).toBe(5330);
 expect(formula(majri[1].getCell(11).value).result).toBe(2665);
 const sasti=rows.filter(row=>row.getCell(1).value==='Sasti OB');
 expect(sasti.map(row=>row.getCell(6).value)).toEqual(['HPC','HPC','Non-HPC','Non-HPC (special approval)','Non-HPC (special approval)']);
 expect(sasti.slice(3).map(row=>formula(row.getCell(11).value).result)).toEqual([2600,1820]);
 const office=rows.find(row=>row.getCell(1).value==='Nagpur Corporate Office')!;
 expect([office.getCell(10).value,office.getCell(11).value]).toEqual(['No deduction',0]);
 const jayant=rows.find(row=>row.getCell(1).value==='Jayant OB')!;
 expect(String(jayant.getCell(10).value)).toContain('₹113 per day, ₹150 per day, ₹500 per month (fixed)');

 const plans=workbook.getWorksheet('Mess Plans')!;
 const planRows=[5,6,7,8].map(r=>plans.getRow(r));
 expect(planRows.map(row=>row.getCell(1).value)).toEqual(['D113','D150','M500','NO']);
 expect(formula(planRows[0].getCell(6).value).formula).toBe(`IF(C5="",0,IF(D5="day",ROUND(C5*'Mess Master'!$B$2,2),C5))`);
 expect(planRows.slice(0,3).map(row=>formula(row.getCell(6).value).result)).toEqual([2938,3900,500]);
});

it('takes the master saved in HR Pulse and says who changed it',async()=>{
 const sites=JSON.parse(JSON.stringify(DEFAULT_MESS_SITES));sites.find((s:{site:string})=>s.site==='Majri OB').rules[0].rate=215;
 applyMessMaster({sites,plans:MESS_PLANS});
 const workbook=await open(await messMasterExcel({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS,updatedBy:'hrhead',updatedAt:'2026-12-01T10:30:00Z'}));
 const master=workbook.getWorksheet('Mess Master')!;
 expect(String(master.getCell('A4').value)).toMatch(/Last changed by hrhead on 01 Dec 2026/);
 const majri=Array.from({length:20},(_,i)=>master.getRow(7+i)).find(row=>row.getCell(1).value==='Majri OB')!;
 expect([majri.getCell(7).value,formula(majri.getCell(11).value).result]).toEqual([215,5590]);
});
