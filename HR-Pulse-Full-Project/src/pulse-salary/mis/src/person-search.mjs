// "Search employee ID or name" on the RHR / Director review sheet and the hold salary ledger (owner's payroll deck, steps
// 9, 10 and 12; built 30 Nov 2026). Plain JavaScript so the test can run it; the box is src/salary-search.jsx.
const digits=value=>String(value||'').replace(/\D/g,'');
// row: {employeeId, number, name}. A query of digits also finds the number inside CMPL8812.
export function personMatches(row,query){
 const q=String(query||'').trim().toLowerCase();
 if(!q)return true;
 const id=String(row?.employeeId||'').toLowerCase(),name=String(row?.name||'').toLowerCase();
 if(id.includes(q)||name.includes(q))return true;
 const n=digits(q);
 return Boolean(n)&&n===q.replace(/\s+/g,'')&&digits(row?.number||row?.employeeId).includes(n);
}
