// Reserving a new joiner's Employee ID. The same Aadhaar always gets the same number.
// Used by the joining form (service.mjs nextEmployeeCode) and by a Driver Trainer's PASS (trial-employee-id.mjs).
// A number reserved for a passed trial is never released after seven days: approvals can take longer.
// Call inside a transaction.
import {employeeNumber,heldNumbers,nextEmployeeNumber,OUR_PREFIXES,inSeries,numberHolders,formsWithCode,onlyClosedForms} from './employee-number.mjs';
import {isEmployeeEntry} from './employee-master-register.mjs';

export async function reserveEmployeeCode(db,{aadhaar='',company='',prefix:wanted='',actor,trialFormNo='',rejoin=false}){
        const companyKey=String(company||'').trim().toLowerCase();
        const companies=(await db.query("SELECT code,name FROM hr_records WHERE kind='companies' AND status='ACTIVE'")).rows;
        const found=companies.find(c=>c.code.toLowerCase()===companyKey||c.name.toLowerCase()===companyKey)||companies.find(c=>c.code.toLowerCase()==='cmll')||companies[0];
        const companyCode=found?.code;
        const prefix=(String(wanted||companyCode||'CMLL').replace(/[^A-Za-z]/g,'').toUpperCase().slice(0,6))||'CMLL';
        const ours=OUR_PREFIXES.includes(prefix);
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['employee-code:'+(ours?'CMLL':prefix)]);
        if(aadhaar.length===12){const held=(await db.query("SELECT code FROM hr_records WHERE kind='employeeCodes' AND data->>'aadhaar'=$1 AND code LIKE $2",[aadhaar,prefix+'%'])).rows[0]
          /* A number given to a passed trial is this person's, whichever of CMLL / CMPL the joining form asks for. */
          ||(ours?(await db.query("SELECT code FROM hr_records WHERE kind='employeeCodes' AND data->>'aadhaar'=$1 AND COALESCE(data->>'trialFormNo','')<>''",[aadhaar])).rows[0]:undefined);
          if(held){
            /* A number reserved under the old counting (may be a working employee's) or outside the five-digit series,
               and not yet used by a form, is given up. So is one whose every form was rejected or cancelled: that form
               keeps the code (it is unique), so a new form under it could never be saved. */
            const forms=await formsWithCode(db,held.code);
            /* A person rejoining gets a new ID (owner, 12 Dec 2026): a number they already worked under is not given again.
               One reserved for this rejoining and not yet used stays theirs. */
            const worked=rejoin&&(await numberHolders(db,employeeNumber(held.code),{registerFilter:isEmployeeEntry})).length>0;
            const stale=worked||(ours&&!inSeries(employeeNumber(held.code))&&!forms.length)||onlyClosedForms(forms);
            if(!stale){if(trialFormNo)await db.query("UPDATE hr_records SET data=data||jsonb_build_object('trialFormNo',$2::text) WHERE kind='employeeCodes' AND code=$1",[held.code,trialFormNo]);return {code:held.code,prefix,reused:true};}
            await db.query("DELETE FROM hr_records WHERE kind='employeeCodes' AND code=$1",[held.code]);
          }
        }
        await db.query("DELETE FROM hr_records r WHERE r.kind='employeeCodes' AND COALESCE(r.data->>'trialFormNo','')='' AND COALESCE(r.data->>'retired','')='' AND r.created_at<now()-interval '7 days' AND NOT EXISTS(SELECT 1 FROM hr_records e WHERE e.kind='employees' AND e.code=r.code)");
        let next;
        if(ours){const {held,issued}=await heldNumbers(db,isEmployeeEntry);next=nextEmployeeNumber(held,issued);}
        else{const used=(await db.query("SELECT code FROM hr_records WHERE kind IN ('employees','employeeCodes') AND code ~ $1",['^'+prefix+'[0-9]+$'])).rows.map(r=>Number(r.code.slice(prefix.length))).filter(n=>Number.isFinite(n));next=(used.length?Math.max(...used):0)+1;}
        const code=prefix+String(next).padStart(3,'0');
        await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'employeeCodes',$1,$2,$3,'ACTIVE',$4,$4) ON CONFLICT(kind,code) DO NOTHING",[code,'Reserved employee code',{aadhaar,company:companyCode||'',reservedBy:actor,...(trialFormNo?{trialFormNo}:{}),reservedAt:new Date().toISOString()},actor]);
        return {code,prefix,reused:false};
}
