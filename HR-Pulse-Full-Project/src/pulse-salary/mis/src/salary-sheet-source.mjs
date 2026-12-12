// A saved salary calculation is the authoritative sheet for every browser. The live
// calculation remains useful only before a scheme is saved (or after it is deleted).
export async function loadSalarySheet(ask,url){
 const preview=await ask(url),calcNo=preview?.saved?.calcNo;
 if(!calcNo)return {...preview,sheetSource:'preview'};
 const saved=await ask('/api/salary/run?calcNo='+encodeURIComponent(calcNo));
 return {...preview,lines:Array.isArray(saved.lines)?saved.lines:[],totals:saved.totals||preview.totals,
  sheetSource:'saved',sheetVersion:saved.calcNo||calcNo,saved:{...preview.saved,...saved}};
}
