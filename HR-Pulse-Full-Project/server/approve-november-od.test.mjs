import test from 'node:test';
import assert from 'node:assert/strict';
import {approveNovemberOd} from './approve-november-od.mjs';

const id='11111111-1111-4111-8111-111111111111';
function fixture(overrides={}){const queries=[];const row={id,code:'OD0001/01-11-2026/CMLL1695',status:'PENDING',approval_id:'a1',approval_state:'PENDING',approval_stage:1,approval_history:[],approval_steps:[{label:'HOD'},{label:'Regional HR'}],employee_code:'CMLL1695',employee_name:'BIM LESH PAL',data:{outDutyDate:'2026-11-01',toDate:'2026-11-01'},...overrides};const db={release(){},async query(sql,args=[]){queries.push({sql,args});if(sql.startsWith('SELECT r.*'))return {rowCount:1,rows:[row]};return {rowCount:1,rows:[]};}};return {queries,run:()=>approveNovemberOd({connect:async()=>db})};}

test('approves only the exact pending November OD and audits the Telegram bypass',async()=>{const {queries,run}=fixture();assert.equal((await run()).status,'APPROVED');assert.ok(queries.some(q=>q.sql.startsWith('UPDATE hr_approvals')));assert.ok(queries.some(q=>q.sql.includes("'MANUAL_APPROVE'")));assert.equal(queries.at(-1).sql,'COMMIT');});
test('aborts on any employee or date mismatch',async()=>{for(const change of [{employee_code:'CMLL9999'},{employee_name:'OTHER PERSON'},{data:{outDutyDate:'2026-12-01',toDate:'2026-12-01'}}]){const {queries,run}=fixture(change);await assert.rejects(run());assert.equal(queries.at(-1).sql,'ROLLBACK');assert.ok(!queries.some(q=>q.sql.startsWith('UPDATE')));}});
test('is idempotent after the exact record is approved',async()=>{const {queries,run}=fixture({status:'APPROVED',approval_state:'APPROVED'});assert.equal((await run()).alreadyApproved,true);assert.equal(queries.at(-1).sql,'ROLLBACK');});
