/* Machine ID map file (owner, 16 Dec 2026, "MAJRI OB A FORM NO BIOMATRIC ID.xlsx"): one line per machine user ID with the
   new Employee ID it counts as. Columns are found by heading: "Machine Punching ID" (also Machine ID, Biometric ID,
   Machine user ID, A-Form No.) and "NEW EMP ID" (also New Employee ID, Employee ID). Other columns are not read. */
export type MapLine={row:number;biometricId:string;employeeId:string};

const text=(value:unknown)=>value===null||value===undefined?'':String(value).trim();
const key=(value:unknown)=>text(value).toLowerCase().replace(/[^a-z0-9]+/g,'');
const MACHINE=/^(machinepunchingid|machinepunchid|punchingid|machineid|machineuserid|biometricid|biomatricid|bioid|aformno|aformnumber|formano|oldid|oldemployeeid|oldempid)$/;
const NEW=/^(newempid|newemployeeid|newid|newempcode|newemployeecode|employeeid|empid)$/;

export function parseMapRows(rows:unknown[][]):MapLine[]{
 const at=rows.findIndex(row=>row.some(v=>MACHINE.test(key(v)))&&row.some(v=>NEW.test(key(v))));
 if(at<0)throw new Error('The Excel needs an "Old ID" column and a "New ID" column (Download sample shows how).');
 const headings=rows[at].map(key),machine=headings.findIndex(h=>MACHINE.test(h));
 // "NEW EMP ID" wins over a plain "Employee ID" when the file has both.
 const fresh=headings.findIndex(h=>/^new/.test(h)&&NEW.test(h)),employee=fresh>=0?fresh:headings.findIndex(h=>NEW.test(h));
 const out:MapLine[]=[];
 for(let i=at+1;i<rows.length;i++){
  const row=rows[i]||[],biometricId=text(row[machine]),employeeId=text(row[employee]).toUpperCase();
  if(!biometricId&&!employeeId)continue;
  out.push({row:i+1,biometricId:biometricId.replace(/\.0+$/,''),employeeId});
 }
 if(!out.length)throw new Error('The file has no lines under its headings.');
 return out;
}

export async function readMapExcel(file:File){
 if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
 const {read,utils}=await import('xlsx');
 let book;try{book=read(new Uint8Array(await file.arrayBuffer()),{type:'array'});}catch{throw new Error('This file could not be opened as an Excel workbook.');}
 const sheet=book.Sheets[book.SheetNames[0]];if(!sheet)throw new Error('The Excel file has no worksheet.');
 return parseMapRows(utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:false,defval:'',blankrows:false}));
}
