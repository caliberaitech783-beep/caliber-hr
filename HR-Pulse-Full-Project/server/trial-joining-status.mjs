// Match by form number: a browser's trial UUID can differ from the saved form UUID.
export async function trialJoiningStatuses(db, formNos) {
 if (!formNos.length) return new Map();
 const {rows}=await db.query(`SELECT name,data FROM hr_records WHERE kind='trialJoinings'
  AND (name=ANY($1::text[]) OR data->>'formNo'=ANY($1::text[]))`,[formNos]);
 return new Map(rows.map(({name,data})=>[data.formNo||name,{employeeCode:data.employeeCode||'',employeeId:data.employeeId||''}]));
}
