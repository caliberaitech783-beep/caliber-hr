// Import preview for the master pages: every row read from the file is checked against the master before
// anything is saved, so the user can filter it (New / Already in master / Problem), search it and tick
// exactly the rows to import.
export const IMPORT_FILTERS=[
  {value:'all',label:'All rows'},
  {value:'new',label:'New'},
  {value:'existing',label:'Already in master'},
  {value:'problem',label:'Problem'},
];
// An import that updates rows already in the master (Employee Master, Salary master) calls them "Will update".
export const UPDATE_IMPORT_LABELS={existing:'Will update'};
const keyText=value=>String(value??'').replace(/\s+/g,' ').trim().toUpperCase();

/**
 * fields: the master's [key,label,type] list; the first field is the record's identity unless options.idKey says otherwise.
 * existing: records already in the master, or options.existingIds (a Set of identities, any case).
 * options.existingIsProblem: the master refuses a row it already holds (ERP masters), so such a row is a Problem.
 * options.check(record): returns a problem text for a row the master would refuse, or ''.
 */
export function previewImportRows(records=[],existing=[],fields=[],options={}){
  const idKey=options.idKey||fields[0]?.[0];
  const idLabel=options.idLabel||fields.find(([key])=>key===idKey)?.[1]||'First column';
  const known=options.existingIds?new Set([...options.existingIds].map(keyText)):new Set(existing.map(record=>keyText(record?.[idKey])).filter(Boolean));
  const seen=new Map();
  return records.map((record,index)=>{
    const id=keyText(record?.[idKey]);
    let status='new',reason='';
    if(!id){status='problem';reason=`${idLabel} is empty`;}
    else if(seen.has(id)){status='problem';reason=`Repeats row ${seen.get(id)+1} of the file`;}
    else if(known.has(id)){status=options.existingIsProblem?'problem':'existing';reason=options.existingIsProblem?`${idLabel} is already in the master (an import never overwrites it)`:'Already in master';}
    else if(options.check){const problem=options.check(record);if(problem){status='problem';reason=problem;}}
    if(id&&!seen.has(id))seen.set(id,index);
    return {row:index+1,record,status,reason};
  });
}
/** New rows are ticked at first; rows already in the master only when the import updates them; problem rows never. */
export const defaultImportSelection=(preview,{tickExisting=false}={})=>new Set(preview.filter(item=>item.status==='new'||(tickExisting&&item.status==='existing')).map(item=>item.row));

export function filterImportPreview(preview=[],filter='all',query='',fields=[]){
  const words=String(query||'').toLowerCase().split(/\s+/).filter(Boolean);
  return preview.filter(item=>{
    if(filter!=='all'&&item.status!==filter)return false;
    if(!words.length)return true;
    const text=[item.reason,...fields.map(([key])=>item.record?.[key])].map(value=>String(value??'')).join(' ').toLowerCase();
    return words.every(word=>text.includes(word));
  });
}
export function importPreviewCounts(preview=[]){
  const counts={all:preview.length,new:0,existing:0,problem:0};
  for(const item of preview)counts[item.status]++;
  return counts;
}
/** Rows sent to the master: ticked rows only, never a problem row. */
export const selectedImportRecords=(preview=[],selected=new Set())=>preview.filter(item=>selected.has(item.row)&&item.status!=='problem').map(item=>item.record);
