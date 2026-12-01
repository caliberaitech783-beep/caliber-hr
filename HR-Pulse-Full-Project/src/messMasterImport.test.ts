// @vitest-environment node
import {Workbook,type Worksheet} from 'exceljs';
import {expect,it} from 'vitest';
import {messMasterExcel} from './messMasterExcel';
import {readMessMasterExcel} from './messMasterImport';
import {DEFAULT_MESS_SITES,MESS_PLANS,type SavedMessMaster} from './salaryCalc';

const current=():SavedMessMaster=>JSON.parse(JSON.stringify({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS}));
/* The Download Excel file, changed the way HR would change it in Excel. */
async function downloaded(change:(master:Worksheet,plans:Worksheet)=>void=()=>{}){
 const workbook=new Workbook();
 await workbook.xlsx.load(await messMasterExcel(current()));
 change(workbook.getWorksheet('Mess Master')!,workbook.getWorksheet('Mess Plans')!);
 return await workbook.xlsx.writeBuffer() as ArrayBuffer;
}
const rowOf=(sheet:Worksheet,site:string,n=1)=>{let seen=0;for(let r=7;r<=sheet.rowCount;r++)if(sheet.getCell(`A${r}`).value===site&&++seen===n)return r;throw new Error('no row '+site);};

it('the downloaded file reads back as the same master, with nothing to change',async()=>{
 const result=await readMessMasterExcel(await downloaded(),current());
 expect(result.changes).toEqual([]);
 expect(result.kept).toEqual([]);
 expect(result.master).toEqual(current());
});

it('a changed rate, food, remark, plan and a new site are read with the list of what changes',async()=>{
 const data=await downloaded((master,plans)=>{
  master.getCell(`F${rowOf(master,'Majri OB')}`).value=215;
  const sasti=rowOf(master,'Sasti OB',5);master.getCell(`F${sasti}`).value='₹75';
  const dho=rowOf(master,'Dhoptala OB 2nd',2);master.getCell(`F${dho}`).value=50;master.getCell(`G${dho}`).value='day';master.getCell(`H${dho}`).value='Allowed';
  master.getCell(`I${rowOf(master,'Gauri Pauni OB 2nd')}`).value='HPC camp food';
  const added=master.rowCount+1;
  master.getRow(added).values=['Bhatadi OB','CMLL','Camp (Non-local)','HPC Rate (8 hrs duty)','HPC',190,'day','Allowed','New site'];
  plans.getCell('C6').value=160;
  plans.getRow(9).values=['D120','₹120 per day',120,'day','Rate × paid days'];
 });
 const result=await readMessMasterExcel(data,current());
 expect(result.changes).toEqual([
  'Majri OB, rule 1: ₹205 per day → ₹215 per day',
  'Dhoptala OB 2nd, rule 2: no deduction → ₹50 per day, food Not Allowed → Allowed',
  'Gauri Pauni OB 2nd, rule 1: remark "Only for HPC Rate (8 hrs duty)" → "HPC camp food"',
  'Sasti OB, rule 5: ₹70 per day → ₹75 per day',
  'New site Bhatadi OB (CMLL): Camp HPC: ₹190 per day',
  'Mess plan D150: ₹150 per day → ₹160 per day',
  'New mess plan D120: ₹120 per day',
 ]);
 const site=(name:string)=>result.master.sites.find(s=>s.site===name)!;
 expect(site('Majri OB').rules[0].rate).toBe(215);
 // Stored site names stay as saved ("Dhoptala OB"), whatever the file's display name.
 expect(site('Dhoptala OB').rules[1]).toMatchObject({rate:50,food:'Allowed'});
 expect(site('Bhatadi OB')).toEqual({site:'Bhatadi OB',company:'CMLL',plans:false,rules:[{category:'Camp',duty:'HPC',rate:190,per:'day',food:'Allowed',remark:'New site'}]});
 expect(result.master.plans.map(p=>p.id)).toEqual(['D113','D150','M500','D120','NO']);
 expect(result.master.plans.find(p=>p.id==='D150')?.label).toBe('₹160 per day');
});

it('a site the file leaves out is kept, never removed; a removed line of a named site is removed',async()=>{
 const data=await downloaded(master=>{
  for(const site of ['Nagpur Corporate Office','Chandrapur Head Office'])master.spliceRows(rowOf(master,site),1);
  master.spliceRows(rowOf(master,'Majri OB',3),1);
 });
 const result=await readMessMasterExcel(data,current());
 expect(result.kept).toEqual(['Nagpur Corporate Office','Chandrapur Head Office']);
 expect(result.master.sites.map(s=>s.site)).toEqual(current().sites.map(s=>s.site));
 expect(result.changes).toEqual(['Majri OB: rule 3 removed (Camp Fixed: no deduction)']);
});

it('a line that cannot be read stops the import and names the row',async()=>{
 const bad=async(change:(master:Worksheet)=>void)=>readMessMasterExcel(await downloaded(master=>change(master)),current());
 await expect(bad(m=>{m.getCell(`C${rowOf(m,'Majri OB')}`).value='Hostel';})).rejects.toThrow(/Row 13 \(Majri OB\): Category "Hostel" must be Camp/);
 await expect(bad(m=>{m.getCell(`F${rowOf(m,'Majri OB')}`).value='two hundred';})).rejects.toThrow(/Row 13 \(Majri OB\): the deduction "two hundred" is not a rupee amount/);
 await expect(bad(m=>{m.getCell(`H${rowOf(m,'Sasti OB')}`).value='Maybe';})).rejects.toThrow(/Food "Maybe" must be Allowed or Not Allowed/);
 await expect(bad(m=>{m.getRow(m.rowCount+1).values=['Jayant OB East','CMLL','Camp (Non-local)','HPC Rate (8 hrs duty)','HPC',100,'day','Allowed','x'];})).rejects.toThrow(/Jayant OB East .*a mess-plan site has no other rules/);
 await expect(bad(m=>{m.getRow(m.rowCount+1).values=['Bhatadi OB','','Camp (Non-local)','HPC Rate (8 hrs duty)','HPC',100,'day','Allowed','x'];})).rejects.toThrow(/Bhatadi OB \(row \d+\): a new site needs its company/);
 await expect(bad(m=>{m.getCell('D6').value='Something else';})).rejects.toThrow(/no heading row with site, category, duty, rate/);
});
