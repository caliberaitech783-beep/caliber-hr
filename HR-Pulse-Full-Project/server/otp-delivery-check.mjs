// Read only the five test deliveries from 29 Dec. Never requeue on restart.
// Keep usernames, message contents, Telegram identifiers and raw errors out of readiness.
import {personFormRhr} from './person-form.mjs';
import {EMPLOYEE_DELETE_OWNERS} from './employee-delete-rules.mjs';

export async function checkOtpDelivery(pool,report) {
  const routes=[
    ['directors',EMPLOYEE_DELETE_OWNERS],
    ['wcl',personFormRhr('WCL-MAJRI')],
    ['ncl',personFormRhr('NCL-JAYANT')]
  ];
  const key=route=>'employee-otp-check-20261229:'+route;
  for(let i=0;i<60;i++){
    const {rows}=await pool.query(`SELECT event_key,actor,state,attempts,sent_message IS NOT NULL AS confirmed,
        CASE WHEN last_error LIKE 'Recipient must open %' THEN 'start-bot'
             WHEN last_error LIKE 'Recipient has not connected%' THEN 'connect-bot'
             WHEN last_error LIKE '%blocked%' THEN 'check-bot'
             WHEN last_error IS NOT NULL THEN 'delivery-error' ELSE 'queued' END AS reason
      FROM hr_telegram_outbox WHERE event_key=ANY($1::text[])`,[routes.map(([route])=>key(route))]);
    for(const [route,people] of routes){
      const pending=[];
      people.forEach(({username},index)=>{
        const row=rows.find(r=>r.event_key===key(route)&&r.actor===username);
        if(row?.state==='SENT'&&row.confirmed)return;
        pending.push({slot:index+1,reason:row?.reason??'unconnected',attempts:row?.attempts??0});
      });
      report[route]={expected:people.length,accepted:people.length-pending.length,pending};
    }
    if(routes.every(([route])=>!report[route].pending.length)){report.status='ok';return;}
    if(rows.every(r=>['SENT','FAILED'].includes(r.state)))break;
    await new Promise(resolve=>setTimeout(resolve,60000));
  }
  report.status='incomplete';
}
