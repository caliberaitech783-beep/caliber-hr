// @vitest-environment node
import {Workbook,type Worksheet} from 'exceljs';
import {expect,it} from 'vitest';
import {messMasterExcel} from './messMasterExcel';
import {applyMessImport,readMessMasterExcel} from './messMasterImport';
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
const edited=()=>downloaded((master,plans)=>{
 master.getCell(`G${rowOf(master,'Majri OB')}`).value=215;
 master.getCell(`G${rowOf(master,'Sasti OB',5)}`).value='₹75';
 const dho=rowOf(master,'Dhoptala OB 2nd',2);master.getCell(`G${dho}`).value=50;master.getCell(`H${dho}`).value='day';master.getCell(`I${dho}`).value='Allowed';
 master.getCell(`J${rowOf(master,'Gauri Pauni OB 2nd')}`).value='HPC camp food';
 master.getRow(master.rowCount+1).values=['Bhatadi OB','CMLL','Camp (Non-local)','HPC Rate (8 hrs duty)','All designations','HPC',190,'day','Allowed','New site'];
 plans.getCell('C6').value=160;
 plans.getRow(9).values=['D120','₹120 per day',120,'day','Rate × paid days'];
});

it('the downloaded file reads back as one unchanged unit per site and plan',async()=>{
 const result=await readMessMasterExcel(await downloaded(),current());
 expect(result.problems).toEqual([]);
 expect(result.kept).toEqual([]);
 expect(result.units.filter(unit=>unit.kind==='site').map(unit=>unit.name)).toEqual(current().sites.filter(site=>site.site!=='Jayant OB West').map(site=>site.site==='Jayant OB East'?'Jayant OB':site.site==='Dhoptala OB'?'Dhoptala OB 2nd':site.site==='Gouri Pauni OB'?'Gauri Pauni OB 2nd':site.site.replace('Dhudhichua','Dudhichua')));
 expect(result.units.filter(unit=>unit.kind==='plan').map(unit=>unit.name)).toEqual(['Mess plan D113','Mess plan D150','Mess plan M500']);
 expect(new Set(result.units.map(unit=>unit.status))).toEqual(new Set(['Same']));
 expect(result.units.find(unit=>unit.name==='Sasti OB')?.rows).toBe('Rows 21–25');
 expect(applyMessImport(current(),result.units)).toEqual({master:current(),changes:[]});
});

it('every site and plan is a unit with its own changes; all chosen gives the whole list',async()=>{
 const result=await readMessMasterExcel(await edited(),current());
 const changed=result.units.filter(unit=>unit.status!=='Same');
 expect(changed.map(unit=>[unit.name,unit.status,unit.changes])).toEqual([
  ['Majri OB','Changed',['Majri OB, rule 1: ₹205 per day → ₹215 per day']],
  ['Dhoptala OB 2nd','Changed',['Dhoptala OB 2nd, rule 2: no deduction → ₹50 per day, food Not Allowed → Allowed']],
  ['Gauri Pauni OB 2nd','Changed',['Gauri Pauni OB 2nd, rule 1: remark "Only for HPC Rate (8 hrs duty)" → "HPC camp food"']],
  ['Sasti OB','Changed',['Sasti OB, rule 5: ₹70 per day → ₹75 per day']],
  ['Bhatadi OB','New',['New site Bhatadi OB (CMLL): Camp HPC: ₹190 per day']],
  ['Mess plan D150','Changed',['Mess plan D150: ₹150 per day → ₹160 per day']],
  ['Mess plan D120','New',['New mess plan D120: ₹120 per day']],
 ]);
 const {master,changes}=applyMessImport(current(),result.units);
 expect(changes).toHaveLength(7);
 const site=(name:string)=>master.sites.find(s=>s.site===name)!;
 expect(site('Majri OB').rules[0].rate).toBe(215);
 // Stored site names stay as saved ("Dhoptala OB"), whatever the file's display name.
 expect(site('Dhoptala OB').rules[1]).toMatchObject({rate:50,food:'Allowed'});
 expect(site('Bhatadi OB')).toEqual({site:'Bhatadi OB',company:'CMLL',plans:false,rules:[{category:'Camp',duty:'HPC',rate:190,per:'day',food:'Allowed',remark:'New site'}]});
 expect(master.plans.map(p=>p.id)).toEqual(['D113','D150','M500','D120','NO']);
 expect(master.plans.find(p=>p.id==='D150')?.label).toBe('₹160 per day');
});

it('only the chosen units change; a site or plan left out stays exactly as it is',async()=>{
 const result=await readMessMasterExcel(await edited(),current());
 const chosen=result.units.filter(unit=>['Majri OB','Mess plan D120'].includes(unit.name));
 const {master,changes}=applyMessImport(current(),chosen);
 expect(changes).toEqual(['Majri OB, rule 1: ₹205 per day → ₹215 per day','New mess plan D120: ₹120 per day']);
 const before=current();
 expect(master.sites.filter(s=>s.site!=='Majri OB')).toEqual(before.sites.filter(s=>s.site!=='Majri OB'));
 expect(master.sites.some(s=>s.site==='Bhatadi OB')).toBe(false);
 expect(master.plans.find(p=>p.id==='D150')).toEqual(before.plans.find(p=>p.id==='D150'));
 expect(master.plans.map(p=>p.id)).toEqual(['D113','D150','M500','D120','NO']);
});

it('a site the file leaves out is kept; a removed line of a named site is its change',async()=>{
 const data=await downloaded(master=>{
  for(const site of ['Nagpur Corporate Office','Chandrapur Head Office'])master.spliceRows(rowOf(master,site),1);
  master.spliceRows(rowOf(master,'Majri OB',3),1);
 });
 const result=await readMessMasterExcel(data,current());
 expect(result.kept).toEqual(['Nagpur Corporate Office','Chandrapur Head Office']);
 const {master,changes}=applyMessImport(current(),result.units);
 expect(master.sites.map(s=>s.site)).toEqual(current().sites.map(s=>s.site));
 expect(changes).toEqual(['Majri OB: rule 3 removed (Camp Fixed: no deduction)']);
});

it('a line that cannot be read holds back only its site or plan, with the row and reason',async()=>{
 const data=await downloaded((master,plans)=>{
  master.getCell(`C${rowOf(master,'Majri OB',2)}`).value='Hostel';
  master.getCell(`G${rowOf(master,'Sasti OB')}`).value='two hundred';
  master.getRow(master.rowCount+1).values=['Jayant OB East','CMLL','Camp (Non-local)','HPC Rate (8 hrs duty)','All designations','HPC',100,'day','Allowed','x'];
  master.getRow(master.rowCount+1).values=['Bhatadi OB','','Camp (Non-local)','HPC Rate (8 hrs duty)','All designations','HPC',100,'day','Allowed','x'];
  master.getCell(`G${rowOf(master,'Gauri Pauni OB 2nd')}`).value=210;
  plans.getCell('C6').value='';
 });
 const result=await readMessMasterExcel(data,current());
 // In the order the sites first appear in the file; Jayant's two lines are apart.
 expect(result.problems).toEqual([
  {where:expect.stringMatching(/^Rows 7, \d+$/),name:'Jayant OB',message:'A mess-plan site has no other rules: keep one "Mess plan" line, or only rule lines. The site is kept as it is.'},
  {where:'Rows 12–14',name:'Majri OB',message:'Row 13: Category "Hostel" must be Camp (Non-local) or Non-Camp (Local). The site is kept as it is.'},
  {where:'Rows 21–25',name:'Sasti OB',message:'Row 21: the deduction "two hundred" is not a rupee amount. The site is kept as it is.'},
  {where:expect.stringMatching(/^Row \d+$/),name:'Bhatadi OB',message:'A new site needs its company. The site is kept as it is.'},
  {where:'Mess Plans row 6',name:'Mess plan D150',message:'Enter the rate. The plan is kept as it is.'},
 ]);
 // The rest can still be imported.
 expect(result.units.find(unit=>unit.name==='Gauri Pauni OB 2nd')?.changes).toEqual(['Gauri Pauni OB 2nd, rule 1: ₹205 per day → ₹210 per day']);
 expect(result.units.some(unit=>['Majri OB','Sasti OB','Bhatadi OB','Jayant OB','Mess plan D150'].includes(unit.name))).toBe(false);
});

it('a file without the headings is refused as a whole',async()=>{
 await expect(readMessMasterExcel(await downloaded(master=>{master.getCell('D6').value='Something else';}),current())).rejects.toThrow(/no heading row with site, category, duty, rate/);
});
