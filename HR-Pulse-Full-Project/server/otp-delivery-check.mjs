// Owner-requested production delivery check, 29 Dec 2026. No real request or usable OTP.
// Outbox UNIQUE(event_key,actor) prevents repeat messages across restarts and instances.
import {personFormRhr} from './person-form.mjs';
import {EMPLOYEE_DELETE_OWNERS} from './employee-delete-rules.mjs';
import {mainBotConnected,queueTelegram} from './telegram.mjs';

export async function checkOtpDelivery(pool,report) {
  const routes=[
    ['directors',EMPLOYEE_DELETE_OWNERS,'Director • Employee Master Excel updates'],
    ['wcl',personFormRhr('WCL-MAJRI'),'Regional HR • WCL individual updates'],
    ['ncl',personFormRhr('NCL-JAYANT'),'Regional HR • NCL individual updates']
  ];
  const key=route=>'employee-otp-check-20261229:'+route;
  const accounts=await mainBotConnected(pool,routes.flatMap(([,people])=>people.map(p=>p.username)));
  for(const [route,people,label] of routes){
    const connected=people.map(p=>p.username).filter(actor=>accounts.has(actor));
    report[route]={expected:people.length,connected:connected.length,accepted:0};
    if(connected.length)await queueTelegram(pool,key(route),connected,
      'CALIBER HR • TEST ONLY\n'+label+'\nOTP delivery check. No approval requested. No employee data changed. No action needed.','mt');
  }
  const keys=routes.map(([route])=>key(route));
  for(let i=0;i<90;i++){
    const {rows}=await pool.query(`SELECT event_key,state,sent_message IS NOT NULL AS confirmed FROM hr_telegram_outbox
      WHERE event_key=ANY($1::text[])`,[keys]);
    for(const [route] of routes){
      const group=rows.filter(r=>r.event_key===key(route));
      report[route].accepted=group.filter(r=>r.state==='SENT'&&r.confirmed).length;
      report[route].failed=group.filter(r=>r.state==='FAILED').length;
    }
    if(routes.every(([route])=>report[route].accepted===report[route].expected)){report.status='ok';return;}
    if(rows.every(r=>['SENT','FAILED'].includes(r.state)))break;
    await new Promise(resolve=>setTimeout(resolve,10000));
  }
  report.status='incomplete';
}
