// Older regular OB/COAL forms send CMLL even when Sasti's JV is selected.
// Repair only that known default; explicit companies still undergo normal validation.
export async function resolveLegacyJoiningCompany(db,input,officeData){
 if(!['WCL','NCL'].includes(String(officeData?.['Joining Category *']||'').trim().toUpperCase())||!input.siteId)return;
 const {rows}=await db.query("SELECT s.data->>'companyId' AS company_id FROM hr_records s JOIN hr_records c ON c.id::text=s.data->>'companyId' AND c.kind='companies' AND c.code='CMLL-SCR-JV' AND c.status IN ('ACTIVE','APPROVED') WHERE s.id::text=$1 AND s.kind='sites' AND s.code='WCL-SASTI' AND s.status IN ('ACTIVE','APPROVED') AND (COALESCE($2,'')='' OR EXISTS(SELECT 1 FROM hr_records old WHERE old.id::text=$2 AND old.kind='companies' AND old.code='CMLL'))",[input.siteId,input.companyId||'']);
 if(rows.length===1&&rows[0].company_id)input.companyId=rows[0].company_id;
}
