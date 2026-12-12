import test from 'node:test';
import assert from 'node:assert/strict';
import {leaveCounts} from './leave-counts.mjs';

test('counts leave by status and by the approval step it waits at, whatever status the list shows',async()=>{
  let asked;
  const pool={query:async(sql,values)=>{asked={sql,values};return {rows:[
    {status:'DRAFT',stage:null,step:null,n:24},
    {status:'PENDING',stage:1,step:'Directors — final approval (any one)',n:3},
    {status:'PENDING',stage:0,step:'Concerned HOD',n:7},
    {status:'PENDING',stage:2,step:'Regional HR',n:5},
    {status:'APPROVED',stage:null,step:null,n:112},
    {status:'CANCELLED',stage:null,step:null,n:2}
  ]};}};
  const values=['leaveRequests','muk','APPROVED',null,'hr'];
  const counts=await leaveCounts(pool,'r.kind=$1',values);
  assert.deepEqual(counts,{draft:24,approved:112,rejected:0,cancelled:2,pending:[{step:'Concerned HOD',n:7},{step:'Directors',n:3},{step:'Regional HR',n:5}]});
  assert.equal(asked.values[2],'');
  assert.equal(values[2],'APPROVED','the list keeps its own status filter');
  assert.match(asked.sql,/WHERE r\.kind=\$1 GROUP BY/);
});
