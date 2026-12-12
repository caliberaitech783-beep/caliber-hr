/* Leave Request status counts: drafts, pending at each approval step, approved, rejected and cancelled, over the same
   lines the list is filtered to (sites, search, type, dates), whatever status is chosen on the screen. */
import {stepLabel} from './request-progress.mjs';

export async function leaveCounts(pool,filter,values){
  const countValues=[...values];countValues[2]='';   // $3 is the status filter of the list
  const {rows}=await pool.query(`SELECT r.status,a.stage,a.step,count(*)::int AS n FROM hr_records r LEFT JOIN LATERAL (SELECT p.stage,p.approval_steps->p.stage->>'label' AS step FROM hr_approvals p WHERE p.record_id=r.id AND p.state='PENDING' LIMIT 1) a ON r.status='PENDING' WHERE ${filter} GROUP BY 1,2,3`,countValues);
  const counts={draft:0,approved:0,rejected:0,cancelled:0,pending:[]},steps=new Map();
  for(const row of rows){
    const n=Number(row.n)||0;
    if(row.status==='PENDING'){
      const step=row.step?stepLabel(row.step):'';
      const seen=steps.get(step)||{step,stage:Number(row.stage)||0,n:0};
      seen.n+=n;seen.stage=Math.min(seen.stage,Number(row.stage)||0);steps.set(step,seen);
    }else{
      const key=String(row.status||'').toLowerCase();
      if(key!=='pending'&&typeof counts[key]==='number')counts[key]+=n;
    }
  }
  counts.pending=[...steps.values()].sort((a,b)=>a.stage-b.stage||a.step.localeCompare(b.step)).map(({step,n})=>({step,n}));
  return counts;
}
