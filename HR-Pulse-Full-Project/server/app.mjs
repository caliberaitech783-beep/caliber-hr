import { createServer } from 'node:http';
import {PULSE_SALARY_ROUTE,PULSE_SALARY_METHODS} from './pulse-salary.mjs';
import {PULSE_PAYROLL_ROUTE} from './pulse-payroll.mjs';
import { problem } from './service.mjs';
import {sendMail} from './mail.mjs';
import {createAadhaarReader} from './aadhaar-ocr.mjs';
import {createDocumentReader} from './document-reader.mjs';
import {workflowChatIds} from './telegram.mjs';
import {gzip} from 'node:zlib';
import {recordRead} from './read-times.mjs';
import {auditRun,auditContext,requestContext,withLogin} from './audit-context.mjs';
/* Answers of 1 KB or more are sent compressed when the caller accepts it (owner, 28 Nov 2026). A month of a site's
   attendance is about 3 MB of JSON and a twentieth of that compressed; on a site's slow line the size was most of the wait. */
export const COMPRESS_FROM_BYTES=1024;
async function body(req,limit=2_000_000) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw problem('JSON content type required',415);
  let size=0; const chunks=[];
  for await (const chunk of req) { size+=chunk.length; if(size>limit)throw problem('Request is too large',413); chunks.push(chunk); }
  try { const value=JSON.parse(Buffer.concat(chunks).toString()); if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(); return value; }
  catch { throw problem('A valid JSON object is required'); }
}
export function createApi({ query, service, authenticate=async()=>null, allowedOrigin='https://hrpulse.cmll.in', readAadhaar=createAadhaarReader(), readDocuments=createDocumentReader(), release='2026-10-22-modules-v1', startupChecks, behindAzure=Boolean(process.env.WEBSITE_SITE_NAME) }) {
  // Audit Trail (audit-context.mjs): every request runs with its own context, so each audit line it writes carries the
  // login and the system (IP, browser, device) it came from.
  return createServer((req,res)=>auditRun(requestContext(req,String(req.url||'').split('?')[0]),()=>handle(req,res)));
  async function handle(req,res){
    // Biometric attendance from the machines stays removed (owner, 28 Nov 2026): no punch is read here. The door is open
    // again only for the machine's "I am alive" call (biometric-live.mjs; owner, 21 Dec 2026, Dashboard › Serial No. 3):
    // plain text, no sign-in, plain HTTP allowed because many machines cannot do HTTPS. Whatever a machine sends is
    // thrown away unread.
    if(/^\/iclock\//.test(req.url||'')){
      const reply=(status,text)=>{if(!res.headersSent)res.writeHead(status,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end(text);};
      try{
        req.on('error',()=>{});req.resume();
        if(!service?.biometricLiveMachine)return reply(200,'OK');
        const url=new URL(req.url,'http://localhost');
        const out=await service.biometricLiveMachine(req.method,url.pathname,url.searchParams);
        return reply(200,out.text);
      }catch{return reply(200,'OK');}
    }
    // Azure App Service overwrites X-Forwarded-Proto with "https" on every HTTPS call but sends plain-HTTP calls
    // with no such header (seen 22 Nov 2026 once "HTTPS Only" was turned off for the machines). So behind Azure
    // anything not marked https is plain HTTP, except Azure's own health probe, which comes from inside.
    const proto=String(req.headers['x-forwarded-proto']||'').split(',')[0].trim().toLowerCase();
    const healthProbe=!proto&&req.method==='GET'&&(req.url||'').split('?')[0]==='/api/health';
    if(proto==='http'||(behindAzure&&proto!=='https'&&!healthProbe)){
      const host=String(req.headers.host||'').replace(/[^A-Za-z0-9.:-]/g,'');
      return res.writeHead(301,{Location:`https://${host}${req.url}`}).end();
    }
    const startedAt=performance.now(),acceptsGzip=/\bgzip\b/i.test(String(req.headers['accept-encoding']||''));
    // timed: an attendance request whose time and size are kept (read-times.mjs); by: who asked, once signed in.
    let timed=null,by='';
    const send=(status,data)=>{
      const text=JSON.stringify(data)??'',bytes=Buffer.byteLength(text);
      const finish=(payload,compressed)=>{
        const ms=Math.round(performance.now()-startedAt),sent=Buffer.byteLength(payload);
        if(timed)recordRead({at:new Date().toISOString(),...timed,method:req.method,status,ms,bytes,sent,by});
        if(res.destroyed||res.writableEnded)return;
        res.setHeader('Server-Timing',`app;dur=${ms}`);
        if(compressed)res.setHeader('Content-Encoding','gzip');
        res.setHeader('Content-Length',sent);
        res.writeHead(status).end(payload);
      };
      if(!acceptsGzip||bytes<COMPRESS_FROM_BYTES)return finish(text,false);
      // Compressed off the main thread; if that fails the answer goes plain, never lost.
      gzip(text,{level:6},(error,zipped)=>{try{finish(error?text:zipped,!error);}catch(failure){console.error('answer could not be sent',failure?.message);res.destroy();}});
    };
    res.setHeader('Cache-Control','no-store'); res.setHeader('Content-Type','application/json');
    res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Vary','Origin, Accept-Encoding');
    res.setHeader('Timing-Allow-Origin',allowedOrigin);
    if(req.headers.origin&&req.headers.origin!==allowedOrigin)return send(403,{error:'Origin not allowed'});
    if(req.headers.origin)res.setHeader('Access-Control-Allow-Origin',allowedOrigin);
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Methods','GET, POST, PUT, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-HR-Screen');
      res.setHeader('Access-Control-Max-Age','600');return res.writeHead(204).end();
    }
    const url=new URL(req.url,'http://localhost');const path=url.pathname;
    try {
      if(['/api/health','/api/ready'].includes(path)){
        if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'Method not allowed'});}
        if(path==='/api/health')return send(200,{status:'ok',service:'hr-api',release,...(service?.tripBatchHealth?{tripBatch:service.tripBatchHealth()}:{})});
        try{await query('SELECT 1');return send(200,{status:'ready',database:'connected',...(startupChecks?{checks:startupChecks}:{})});}
        catch{return send(503,{status:'unavailable',database:'unavailable'});}
      }
      if(path==='/api/telegram/webhook'&&req.method==='POST')return send(200,await service.telegramWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req)));
      if(path==='/api/telegram/joining-webhook'&&req.method==='POST')return send(200,await service.telegramWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req),'joining'));
      if(path==='/api/telegram/nagpur-webhook'&&req.method==='POST')return send(200,await service.telegramWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req),'nagpur'));
      if(path==='/api/telegram/trial-webhook'&&req.method==='POST')return send(200,await service.telegramWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req),'trial'));
      if(path==='/api/telegram/mt-webhook'&&req.method==='POST')return send(200,await service.telegramWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req),'mt'));
      // The trip card batch approval bot (trip-batch-bot.mjs): Telegram calling with a message or a tap.
      if(path==='/api/telegram/trip-batch-webhook'&&req.method==='POST'){
        if(!service?.tripBatchWebhook)throw problem('Service unavailable',503);
        return send(200,await service.tripBatchWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req,200_000)));
      }
      if(req.method==='POST'){
        const workflowBot=workflowChatIds.find(bot=>path===`/api/telegram/${bot}-webhook`);
        if(workflowBot)return send(200,await service.telegramWebhook(req.headers['x-telegram-bot-api-secret-token'],await body(req),workflowBot));
      }
      const attendanceRoute=path.startsWith('/api/attendance/')?path.slice('/api/attendance/'.length):null;
      // The bridge PCs call every few seconds and would push every report out of the list; the list is not timed either.
      if(attendanceRoute&&!attendanceRoute.startsWith('bridge/')&&attendanceRoute!=='read-times'){
        const from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'',span=(Date.parse(to)-Date.parse(from))/86_400_000+1;
        timed={route:attendanceRoute.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi,':id').slice(0,80),site:(url.searchParams.get('site')||'').slice(0,80),
          from:from.slice(0,10),to:to.slice(0,10),days:Number.isFinite(span)&&span>0?span:0};
      }
      // The site bridge PC is not a Pulse user; it authenticates with its own key.
      if(attendanceRoute?.startsWith('bridge/')){
        throw problem('Biometric attendance has been permanently removed',410);
      }
      // Pulse-II telling that a trip card batch was closed or reopened (trip-batch-bot.mjs): its own key. The approval request goes out on Telegram.
      if(path==='/api/integrations/mis/trip-batch'){
        if(!service?.misTripBatch)throw problem('Service unavailable',503);
        if(req.method!=='POST'){res.setHeader('Allow','POST');throw problem('Method not allowed',405);}
        return send(200,await service.misTripBatch(req.headers['x-mis-sync-key'],await body(req,16_000)));
      }
      // The careers page (recruitment.mjs, owner 15 Dec 2026): open jobs and a candidate's application, with no login.
      // Only the job's own words go out; an application takes text fields only (no file), a few an hour per address.
      if(path==='/api/careers/jobs'||path==='/api/careers/apply'){
        if(!service?.careersJobs)throw problem('Service unavailable',503);
        const apply=path==='/api/careers/apply';
        if(req.method!==(apply?'POST':'GET')){res.setHeader('Allow',apply?'POST':'GET');throw problem('Method not allowed',405);}
        if(!apply)return send(200,await service.careersJobs(url.searchParams));
        const address=String(req.headers['x-client-ip']||req.headers['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].replace(/:\d+$/,'').trim();
        return send(200,await service.careersApply(await body(req,8_000),address));
      }
      // Biometric Live (biometric-live.mjs; owner, 21 Dec 2026): the program on the eSSL server PC posts eSSL's device list every minute, with its own key.
      if(path==='/api/integrations/essl/devices'){
        if(!service?.biometricLiveFeed)throw problem('Service unavailable',503);
        if(req.method!=='POST'){res.setHeader('Allow','POST');throw problem('Method not allowed',405);}
        return send(200,await service.biometricLiveFeed(req.headers['x-essl-key'],await body(req,200_000)));
      }
      // Punches fetched from eSSL by themselves (essl-punches.mjs; 22 Dec 2026): the same program posts eSSL's new punches every 5 minutes, with the same key.
      if(path==='/api/integrations/essl/punches'){
        if(!service?.esslPunchFeed)throw problem('Service unavailable',503);
        if(req.method!=='POST'){res.setHeader('Allow','POST');throw problem('Method not allowed',405);}
        return send(200,await service.esslPunchFeed(req.headers['x-essl-key'],await body(req,400_000)));
      }
      // A site move made in Pulse-II with an OTP on a card corrects the Employee Master here (mis-site-move.mjs): Pulse-II's own key.
      if(path==='/api/integrations/mis/site-move'){
        if(!service?.misSiteMove)throw problem('Service unavailable',503);
        if(req.method!=='POST'){res.setHeader('Allow','POST');throw problem('Method not allowed',405);}
        return send(200,await service.misSiteMove(req.headers['x-mis-sync-key'],await body(req,16_000)));
      }
      // Pulse-II reading the biometric attendance HR imports from DAT files, for its Final Attendance Roster and its
      // Attendance Sheet Mismatch (mis-biometric-punches.mjs; owner, 29 Nov 2026: "HR Pulse sends it"): its own key, read only.
      if(path==='/api/integrations/mis/biometric-punches'){
        if(!service?.misBiometricPunches)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misBiometricPunches(req.headers['x-mis-sync-key'],{from:url.searchParams.get('from'),to:url.searchParams.get('to')}));
      }
      // Pulse-II's salary master builds itself from these details (mis-salary-details.mjs; owner, 30 Nov 2026): its own key, read only.
      if(path==='/api/integrations/mis/salary-details'){
        if(!service?.misSalaryDetails)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misSalaryDetails(req.headers['x-mis-sync-key']));
      }
      // The banks approved by the RHR's OTP (owner, 31 Dec 2026): they replace a bank imported or typed in Salary Processing.
      if(path==='/api/integrations/mis/approved-banks'){
        if(!service?.misApprovedBanks)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misApprovedBanks(req.headers['x-mis-sync-key']));
      }
      // Loan and advance deductions in Pulse-II's Salary Processing (mis-loan-dues.mjs; owner, 1 Dec 2026): its own key.
      // GET loan-dues reads the month's dues; POST loan-recoveries records what an approved salary deducted, or takes it back.
      if(path==='/api/integrations/mis/loan-dues'){
        if(!service?.misLoanDues)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misLoanDues(req.headers['x-mis-sync-key'],{month:url.searchParams.get('month')}));
      }
      // Salary Increment arrears of a month for Pulse-II's Salary Processing (salary-increments.mjs): its own key, read only.
      if(path==='/api/integrations/mis/increment-arrears'){
        if(!service?.misIncrementArrears)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misIncrementArrears(req.headers['x-mis-sync-key'],{month:url.searchParams.get('month')}));
      }
      // POST: Pulse-II takes (claim) or gives back (release) the arrears its salary sheet pays, so each is paid once.
      if(path==='/api/integrations/mis/increment-arrears/claim'){
        if(!service?.misIncrementArrearClaim)throw problem('Service unavailable',503);
        if(req.method!=='POST'){res.setHeader('Allow','POST');throw problem('Method not allowed',405);}
        return send(200,await service.misIncrementArrearClaim(req.headers['x-mis-sync-key'],await body(req,1_000_000)));
      }
      if(path==='/api/integrations/mis/loan-recoveries'){
        if(!service?.misLoanRecoveries)throw problem('Service unavailable',503);
        if(req.method!=='POST'){res.setHeader('Allow','POST');throw problem('Method not allowed',405);}
        return send(200,await service.misLoanRecoveries(req.headers['x-mis-sync-key'],await body(req,1_000_000)));
      }
      // Leave and OD approved in HR Pulse, for Pulse-II's Final Attendance Roster (mis-leave-od.mjs; owner, 1 Dec 2026): its own key, read only.
      if(path==='/api/integrations/mis/leave-od'){
        if(!service?.misLeaveOd)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misLeaveOd(req.headers['x-mis-sync-key'],{from:url.searchParams.get('from'),to:url.searchParams.get('to')}));
      }
      // Salary Headcount Reconciliation (salary-reconciliation.mjs; owner, 30 Dec 2026): which sites the RHR has passed, for Pulse-II's Salary Processing.
      if(path==='/api/integrations/mis/salary-reconciliation'){
        if(!service?.misSalaryReconciliation)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misSalaryReconciliation(req.headers['x-mis-sync-key'],url.searchParams));
      }
      // Working at another site (dat-deputation.mjs; owner, 8 Dec 2026): the entries in force, for Pulse-II's trip cards and roster.
      if(path==='/api/integrations/mis/deputations'){
        if(!service?.misDeputations)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misDeputations(req.headers['x-mis-sync-key']));
      }
      // HR's locked Final Attendance is authoritative for Other Staff in Pulse-II's Final Roster.
      if(path==='/api/integrations/mis/final-attendance'){
        if(!service?.misFinalAttendance)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misFinalAttendance(req.headers['x-mis-sync-key'],{from:url.searchParams.get('from'),to:url.searchParams.get('to')}));
      }
      // Pulse-II keeping the saved trip card days in step (mis-trip-card-days.mjs): its own key. GET lists the saved days
      // without their cards; POST …/changed marks the site-days Pulse-II changed, so the roster reads them again.
      if(path==='/api/integrations/mis/trip-card-days'||path==='/api/integrations/mis/trip-card-days/changed'){
        if(!service?.misTripCardDays)throw problem('Service unavailable',503);
        const wanted=path.endsWith('/changed')?'POST':'GET';
        if(req.method!==wanted){res.setHeader('Allow',wanted);throw problem('Method not allowed',405);}
        return send(200,await service.misTripCardDays(req.headers['x-mis-sync-key'],wanted,{from:url.searchParams.get('from'),to:url.searchParams.get('to')},wanted==='POST'?await body(req,200_000):null));
      }
      // Pulse-II copying the Employee Master, what changed in it, and the approved transfers (mis-employee-sync.mjs): its own key, read only.
      const misSync=path.match(/^\/api\/integrations\/mis\/(employees|employee-changes|transfers)$/);
      if(misSync){
        if(!service?.misEmployeeSync)throw problem('Service unavailable',503);
        if(req.method!=='GET'){res.setHeader('Allow','GET');throw problem('Method not allowed',405);}
        return send(200,await service.misEmployeeSync(req.headers['x-mis-sync-key'],misSync[1],{after:url.searchParams.get('after'),trials:url.searchParams.get('trials')}));
      }
      const telegramRoute=path.startsWith('/api/telegram/')?path.slice('/api/telegram/'.length):null;
      const assetRoute=path.startsWith('/api/asset-management/')?path.slice('/api/asset-management/'.length):null;
      const documents=path==='/api/holiday-documents';
      const employeeDocuments=path==='/api/employee-documents';
      const employeeMasterRegister=path.match(/^\/api\/employee-master-register(?:\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))?$/i);
      const employeeBankDetails=path==='/api/employee-master-bank-details';
      const employeeBankDetailsDeleteAll=path==='/api/employee-master-bank-details/delete-all';
      const employeeWorkingHours=path==='/api/employee-master-working-hours';
      const employeeMasterUpdate=path==='/api/employee-master-update';
      const biometricExceptions=path==='/api/biometric-exceptions';
      const messMaster=path==='/api/mess-master';
      const salaryHeads=path==='/api/salary-heads';
      const biometricExceptionRemove=path.match(/^\/api\/biometric-exceptions\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/remove$/i);
      const paidTrainings=path==='/api/paid-trainings';
      // Compliance & Statutory (compliance.mjs): views by ?view=, actions by {action}; a challan of up to 3 MB comes as base64.
      const complianceRoute=path==='/api/compliance';
      // The joining form's licence warning (compliance.mjs complianceLicence): read only, never stops a joining.
      const complianceLicence=path==='/api/compliance/licence';
      const recruitment=path==='/api/recruitment';
      // Employee Management › Talent Pool and Fit Analyzer (talent-pool.mjs).
      const talentPool=path==='/api/talent-pool';
      // Task Management (tasks.mjs, owner 15 Dec 2026): GET the page (or ?file=), POST {action}; a proof of up to 3 MB comes as base64.
      const tasksRoute=path==='/api/tasks';
      // Leave / OD / Gatepass / VTC › C-Off (comp-off.mjs): forms, credits and approvals.
      const compOff=path==='/api/comp-off';
      const loans=path==='/api/loans';
      const loanImport=path==='/api/loans/import';
      // Payroll Management › Salary Increment (salary-increments.mjs, owner 9 Dec 2026): Office HR → RHR → Director.
      const salaryIncrements=path==='/api/salary-increments';
      // Payroll Management › Gratuity (gratuity.mjs, owner 23 Dec 2026): nomination, claim, Office HR → RHR → Director.
      const gratuityRoute=path==='/api/gratuity';
      // Employee Master › Probation Evaluation (probation.mjs, owner 23 Dec 2026): the form, saved on the server.
      const probationRoute=path==='/api/probation';
      // Employee Master › Official Correspondence (letters.mjs, owner 2 Jan 2027): every letter, bulk letters, history and register.
      const lettersRoute=path==='/api/hr-letters'||path==='/api/hr-letters/check';
      // Employee Master › Employee Separation (separation.mjs, owner 30 Dec 2026): form, approvals, exit checklist and F&F.
      const separationRoute=path==='/api/separations';
      // Payroll Management › Salary Hold (salary-hold.mjs): the six named logins only, checked again by the service.
      // Dashboard › Serial No. 3, Biometric Live (biometric-live.mjs): the board, the site's reason, the confirmation.
      const bioLive=path.match(/^\/api\/biometric-live(?:\/(reason|decide|on-it|connect-steps))?$/);
      const salaryHoldRoute=path.match(/^\/api\/salary-hold\/(sheets|review|hold|unhold|pass|approve|otp|otp-verify|otp-cancel)$/);
      // Payroll Management › Final Attendance Roster, view only (final-roster-view.mjs): Pulse-II decides who sees what.
      const finalRosterRoute=path.match(/^\/api\/final-roster\/(sites|site|final|lock|unlock|unlock\/verify)$/);
      // Payroll Management › Salary Processing and Other Income & Deductions (pulse-salary.mjs): Pulse-II's own salary routes, as the person.
      const pulseSalaryRoute=path.match(PULSE_SALARY_ROUTE);
      // Payroll Management › Payroll Dashboard (pulse-payroll.mjs): Pulse-II's own reads, as the person.
      const pulsePayrollRoute=path.match(PULSE_PAYROLL_ROUTE);
      const loanAction=path.match(/^\/api\/loans\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i);
      const paidTrainingCancel=path.match(/^\/api\/paid-trainings\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/cancel$/i);
      // Remove a line of Employee Master (a POST: the browser is not allowed to send DELETE to this API).
      const registerRemove=path.match(/^\/api\/employee-master-register\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/remove$/i);
      const registerScans=path.match(/^\/api\/employee-master-register\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/scans$/i);
      const deletion=path.match(/^\/api\/deletion\/([a-zA-Z]+)\/(preview|confirm|all-preview|all-confirm)$/);
      const record=path.match(/^\/api\/records\/([a-zA-Z]+)(?:\/([a-fA-F0-9-]+))?(?:\/(submit|deactivate|cancel))?$/);
      const masterImport=path.match(/^\/api\/import\/(assets|assetCategories|assetEmployees|assetAllocationLog|assetExitClearances|holidays|leaveTypes|leavePolicies|leavePeriods|leaveAllocations|leaveRequests|leaveEncashments|leaveBlocks)$/);
      const leaveHandover=path.match(/^\/api\/approvals\/([a-fA-F0-9-]+)\/handover$/);
      const decision=path.match(/^\/api\/approvals\/([a-fA-F0-9-]+)\/decision$/);
      const completedEmployeeDelete=path.match(/^\/api\/approvals\/completed-employees\/([a-fA-F0-9-]+)\/permanent-delete$/);
      const resubmit=path.match(/^\/api\/approvals\/([a-fA-F0-9-]+)\/resubmit$/);
      const leaveOtp=path.match(/^\/api\/approvals\/([a-fA-F0-9-]+)\/(otp|otp-verify)$/);
      // One Directors' OTP for all ticked new employees (owner, 14 Dec 2026).
      const groupOtp=path.match(/^\/api\/approvals\/employees\/(otp|otp-verify)$/);
      const simple={'/api/holiday-groups':'holidayGroups','/api/hierarchies':'hierarchies','/api/transfer-flows':'transferFlows','/api/loan-flows':'loanFlows','/api/config':'config','/api/lookups':'lookups','/api/summary':'summary','/api/audit':'audit','/api/approvals':'approvals','/api/approvals/employees':'employeeApprovals','/api/approvals/completed-employees':'completedEmployees','/api/reporting-managers':'reportingManagers','/api/request-preview':'requestPreview','/api/transfer-options':'transferOptions','/api/working-now':'workingNow'};
      if(path!=='/api/payroll'&&!recruitment&&path!=='/api/lpc-salary'&&!telegramRoute&&!attendanceRoute&&!assetRoute&&!documents&&!employeeDocuments&&!employeeMasterRegister&&!registerScans&&!employeeBankDetails&&!employeeBankDetailsDeleteAll&&!employeeWorkingHours&&!employeeMasterUpdate&&!biometricExceptions&&!compOff&&!biometricExceptionRemove&&!messMaster&&!salaryHeads&&!paidTrainings&&!paidTrainingCancel&&!complianceRoute&&!complianceLicence&&!talentPool&&!tasksRoute&&!loans&&!salaryIncrements&&!gratuityRoute&&!probationRoute&&!lettersRoute&&!separationRoute&&!loanAction&&!salaryHoldRoute&&!bioLive&&!finalRosterRoute&&!pulseSalaryRoute&&!pulsePayrollRoute&&!loanImport&&!registerRemove&&!deletion&&!masterImport&&!record&&!decision&&!leaveHandover&&!completedEmployeeDelete&&!leaveOtp&&!resubmit&&!groupOtp&&path!=='/api/dashboard'&&path!=='/api/dashboard/list'&&path!=='/api/hr-analytics'&&path!=='/api/licence-updates'&&path!=='/api/employee-delete'&&path!=='/api/candidate-block'&&path!=='/api/person-form'&&path!=='/api/person-scans'&&path!=='/api/bank-accounts'&&!simple[path]&&!['/api/salary-reconciliation','/api/user-access','/api/audit-trail','/api/od-import','/api/leave-import','/api/leave-cancel','/api/import/employees','/api/import/trial-employee','/api/aadhaar/scan','/api/documents/read','/api/letters/email','/api/employee-code/next'].includes(path))return send(404,{error:'Not found'});
      const token=req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
      const signedIn=token&&await authenticate(token);
      if(!signedIn)return send(401,{error:'Sign in with your Caliber Pulse account to continue'});
      /* User Access (user-access.mjs, owner 18 Dec 2026): the login's own menu and sub menu rights, then the gate: a
         request of a line the login has no right to is refused here, before any page code runs. */
      const profile=service?.userAccessApply?await service.userAccessApply(signedIn):signedIn;
      by=String(profile.actor||'').slice(0,80);
      withLogin(auditContext(),profile);
      // Dashboard › Working now (working-now.mjs): this login is signed in now. Never waited for, never a reason to fail.
      service?.noteWorking?.(profile);
      service?.userAccessGate?.(profile,req.method,path);
      if(path==='/api/aadhaar/scan'){
        if(req.method!=='POST')throw problem('Method not allowed',405);
        return send(200,await readAadhaar(profile,await body(req)));
      }
      // Document Checklist › Upload documents (document-reader.mjs): what each page is. Nothing is saved by it.
      if(path==='/api/documents/read'){
        if(req.method!=='POST')throw problem('Method not allowed',405);
        return send(200,await readDocuments(profile,await body(req,6_000_000)));
      }
      if(path==='/api/employee-code/next'){if(req.method!=='POST')throw problem('Method not allowed',405);return send(200,await service.nextEmployeeCode(profile,await body(req)));}
      if(path==='/api/letters/email'){
        if(req.method!=='POST')throw problem('Method not allowed',405);
        /* Security audit, 8 Dec 2026, finding 7: only a login that issues letters may send one from the company mail. */
        service.letterSender(profile);
        const letter=await body(req,12_000_000),to=String(letter.to||'').trim();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))throw problem('A valid candidate e-mail is required');
        if(typeof letter.pdfBase64!=='string'||!letter.pdfBase64||!/^[A-Za-z0-9+/=\r\n]+$/.test(letter.pdfBase64))throw problem('Letter PDF is required');
        const name=String(letter.fileName||'letter.pdf').replace(/[^A-Za-z0-9._-]/g,'_');
        await sendMail({to,subject:String(letter.subject||'Letter from Caliber Mining And Logistics Ltd').slice(0,200),text:String(letter.text||'').slice(0,5000),attachment:{name,type:'application/pdf',base64:letter.pdfBase64}});
        await service.letterSent(profile,{to,fileName:name,code:String(letter.code||'').slice(0,60),kind:String(letter.kind||'').slice(0,40)});
        return send(200,{ok:true,to});
      }
      if(!service)throw problem('Service unavailable',503);
      let result;
      // Payroll Management › LPC Salary (lpc-salary.mjs, owner 6 Dec 2026): read only.
      if(path==='/api/lpc-salary'){if(req.method!=='GET')throw problem('Method not allowed',405);return send(200,await service.lpcSalary(profile,url.searchParams));}
      if(path==='/api/payroll'&&['GET','POST'].includes(req.method))result=await service.payroll(profile,req.method,url.searchParams,req.method==='POST'?await body(req):{});
      else if(telegramRoute&&['GET','POST'].includes(req.method))result=await service.telegramApi(profile,telegramRoute,req.method,req.method==='POST'?await body(req,12_000_000):{});
      else if(attendanceRoute&&['GET','POST'].includes(req.method))result=await service.attendanceApi(profile,attendanceRoute,req.method,req.method==='POST'?await body(req):{},url.searchParams,token);
      else if(assetRoute&&['GET','POST'].includes(req.method))result=await service.assetApi(profile,assetRoute,req.method,req.method==='POST'?await body(req,/^(give$|signed\/)/.test(assetRoute)?4_500_000:undefined):{},url.searchParams);
      else if(documents&&['GET','POST'].includes(req.method))result=await service.holidayDocuments(profile,url.searchParams,req.method==='POST'?await body(req):undefined);
      else if(employeeDocuments&&['GET','POST'].includes(req.method))result=await service.employeeDocuments(profile,url.searchParams,req.method==='POST'?await body(req):undefined);
      else if(employeeMasterRegister&&req.method==='GET')result=employeeMasterRegister[1]
        ?await service.employeeMasterRegisterDetails(profile,employeeMasterRegister[1],false)
        :await service.employeeMasterRegister(profile,url.searchParams,token);
      else if(employeeMasterRegister?.[1]&&req.method==='PATCH')return send(403,{error:'Direct editing is disabled. Use HR Analytics with RHR OTP.'});
      else if(employeeMasterRegister&&!employeeMasterRegister[1]&&req.method==='POST')result=await service.importEmployeeMasterRegister(profile,(await body(req,36_000_000)).rows);
      else if(employeeBankDetails&&req.method==='POST')return send(403,{error:'Use Employee Master > Import > Update existing employees with Director OTP.'});
      else if(messMaster&&req.method==='GET')result=await service.messMaster(profile);
      else if(messMaster&&req.method==='POST')result=await service.saveMessMaster(profile,await body(req,200_000));
      else if(salaryHeads&&req.method==='GET')result=await service.salaryHeads(profile,url.searchParams);
      else if(salaryHeads&&req.method==='POST')result=await service.saveSalaryHeads(profile,await body(req,1_000_000));
      else if(biometricExceptions&&req.method==='GET')result=await service.biometricExceptions(profile,url.searchParams);
      else if(biometricExceptions&&req.method==='POST')result=await service.addBiometricException(profile,await body(req,8_000));
      else if(biometricExceptionRemove&&req.method==='POST')result=await service.removeBiometricException(profile,biometricExceptionRemove[1],await body(req,8_000));
      else if(compOff&&['GET','POST'].includes(req.method))result=await service.compOffApi(profile,req.method,url.searchParams,req.method==='POST'?await body(req,8_000):{});
      else if(complianceLicence&&req.method==='GET')result=await service.complianceLicence(profile,url.searchParams);
      else if(complianceRoute&&req.method==='GET')result=await service.compliance(profile,url.searchParams);
      else if(complianceRoute&&req.method==='POST')result=await service.complianceAction(profile,await body(req,5_000_000));
      else if(recruitment&&req.method==='GET')result=await service.recruitment(profile,url.searchParams);
      else if(recruitment&&req.method==='POST')result=await service.recruitmentAction(profile,await body(req,16_000));
      else if(paidTrainings&&req.method==='GET')result=await service.paidTrainings(profile,url.searchParams);
      else if(paidTrainings&&req.method==='POST')result=await service.addPaidTraining(profile,await body(req,8_000));
      else if(tasksRoute&&req.method==='GET')result=await service.tasks(profile,url.searchParams,token);
      else if(tasksRoute&&req.method==='POST')result=await service.taskAction(profile,await body(req,4_500_000),token);
      else if(talentPool&&req.method==='GET')result=await service.talentPool(profile,url.searchParams);
      else if(talentPool&&req.method==='POST')result=await service.talentPoolAction(profile,await body(req,20_000));
      else if(paidTrainingCancel&&req.method==='POST')result=await service.cancelPaidTraining(profile,paidTrainingCancel[1],await body(req,8_000));
      else if(loans&&req.method==='GET')result=await service.loans(profile,url.searchParams);
      else if(loans&&req.method==='POST')result=await service.addLoan(profile,await body(req,8_000));
      else if(path==='/api/salary-reconciliation'&&req.method==='GET')result=await service.salaryReconciliation(profile,url.searchParams);
      else if(path==='/api/salary-reconciliation'&&req.method==='POST')result=await service.salaryReconciliationAction(profile,await body(req,8_000));
      else if(gratuityRoute&&req.method==='GET')result=await service.gratuity(profile,url.searchParams);
      else if(gratuityRoute&&req.method==='POST')result=await service.gratuityAction(profile,await body(req,60_000));
      else if(separationRoute&&req.method==='GET')result=await service.separations(profile,url.searchParams);
      else if(separationRoute&&req.method==='POST')result=await service.separationAction(profile,await body(req,60_000));
      else if(path==='/api/hr-letters/check'&&req.method==='POST')result=await service.letterCheck(profile,await body(req,60_000));
      else if(path==='/api/hr-letters'&&req.method==='GET')result=await service.letters(profile,url.searchParams);
      else if(path==='/api/hr-letters'&&req.method==='POST')result=await service.letterAction(profile,await body(req,12_000_000));
      else if(probationRoute&&req.method==='GET')result=await service.probation(profile,url.searchParams);
      else if(probationRoute&&req.method==='POST')result=await service.probationAction(profile,await body(req,60_000));
      else if(salaryIncrements&&req.method==='GET')result=await service.salaryIncrements(profile,url.searchParams);
      else if(salaryIncrements&&req.method==='POST')result=await service.salaryIncrementAction(profile,await body(req,400_000));
      else if(loanImport&&req.method==='POST')result=await service.importLoans(profile,await body(req,2_000_000));
      else if(bioLive&&req.method===(bioLive[1]?'POST':'GET'))result=await service.biometricLive(profile,bioLive[1]||'',req.method,url.searchParams,bioLive[1]?await body(req,8_000):{});
      else if(salaryHoldRoute&&['GET','POST'].includes(req.method))result=await service.salaryHoldApi(profile,salaryHoldRoute[1],req.method,url.searchParams,req.method==='POST'?await body(req,16_000):{});
      else if(finalRosterRoute&&['GET','POST'].includes(req.method))result=await service.finalRosterApi(profile,finalRosterRoute[1],url.searchParams,req.method,req.method==='POST'?await body(req,8_000):{});
      else if(pulseSalaryRoute&&PULSE_SALARY_METHODS.includes(req.method))result=await service.pulseSalaryApi(profile,pulseSalaryRoute[1],req.method,url.searchParams,req.method==='GET'?undefined:await body(req,4_000_000));
      else if(pulsePayrollRoute&&req.method==='GET')result=await service.pulsePayrollApi(profile,pulsePayrollRoute[1],url.searchParams);
      else if(loanAction&&req.method==='POST')result=await service.loanAction(profile,loanAction[1],await body(req,8_000));
      else if(employeeWorkingHours&&req.method==='POST')result=await service.importEmployeeWorkingHours(profile,await body(req,6_000_000));
      else if(employeeMasterUpdate&&req.method==='POST')result=await service.updateEmployeeMasterFromExcel(profile,await body(req,40_000_000));
      else if(employeeBankDetailsDeleteAll&&req.method==='POST')result=await service.deleteAllEmployeeMasterBankDetails(profile,await body(req,8_000));
      else if(registerScans&&req.method==='GET')result=await service.employeeScans(profile,registerScans[1],url.searchParams);
      else if(registerRemove&&req.method==='POST')result=await service.removeEmployeeMasterRegister(profile,registerRemove[1],await body(req,8_000));
      else if(deletion&&req.method==='POST'){const input=await body(req);result=deletion[2]==='preview'?await service.deletePreview(profile,deletion[1],input):deletion[2]==='confirm'?await service.deleteRecords(profile,deletion[1],input):deletion[2]==='all-preview'&&deletion[1]==='leaveRequests'?await service.deleteLeavePreview(profile,input):deletion[2]==='all-confirm'&&deletion[1]==='leaveRequests'?await service.deleteLeaveRecords(profile,input):deletion[2]==='all-preview'&&deletion[1]==='outDutyRequests'?await service.deleteOdPreview(profile,input):deletion[2]==='all-confirm'&&deletion[1]==='outDutyRequests'?await service.deleteOdRecords(profile,input):deletion[2]==='all-preview'&&deletion[1]==='leaveAllocations'?await service.deleteAllocationPreview(profile,input):deletion[2]==='all-confirm'&&deletion[1]==='leaveAllocations'?await service.deleteAllocationRecords(profile,input):problem('Not found',404);}
      else if(path==='/api/hierarchies'&&req.method==='POST')result=await service.saveHierarchy(profile,await body(req));
      else if(path==='/api/transfer-flows'&&req.method==='POST')result=await service.saveTransferFlow(profile,await body(req));
      else if(path==='/api/loan-flows'&&req.method==='POST')result=await service.saveLoanFlow(profile,await body(req,8_000));
      // Reports › Audit Trail (audit-trail.mjs): Directors and a login of every site at Admin level only.
      else if(path==='/api/user-access'&&req.method==='GET')result=await service.userAccess(profile);
      else if(path==='/api/user-access'&&req.method==='POST')result=await service.userAccessAction(profile,await body(req,400_000));
      else if(path==='/api/audit-trail'&&req.method==='GET')result=await service.auditTrail(profile,url.searchParams);
      else if(path==='/api/audit-trail'&&req.method==='POST')result=await service.auditTrailAction(profile,await body(req,16_000));
      else if(path==='/api/dashboard'&&req.method==='GET')result=await service.dashboard(profile,url.searchParams);
      else if(path==='/api/dashboard/list'&&req.method==='GET')result=await service.dashboardList(profile,url.searchParams);
      // Update licence (licence-update.mjs): a new DL number waits for the RHR's OTP.
      else if(path==='/api/person-form'&&req.method==='GET')result=await service.personForm(profile,url.searchParams);
      else if(path==='/api/person-form'&&req.method==='POST')result=await service.personFormSave(profile,await body(req,40_000));
      else if(path==='/api/person-scans'&&req.method==='GET')result=await service.personScans(profile,url.searchParams);
      else if(path==='/api/person-scans'&&req.method==='POST')result=await service.personScanSave(profile,await body(req,3_000_000));
      else if(path==='/api/bank-accounts'&&req.method==='GET')result=await service.bankAccounts(profile,url.searchParams);
      else if(path==='/api/bank-accounts'&&req.method==='POST')result=await service.bankAccountsAction(profile,await body(req,3_000_000));
      else if(path==='/api/licence-updates'&&req.method==='GET')result=await service.licenceUpdates(profile,url.searchParams);
      else if(path==='/api/licence-updates'&&req.method==='POST')result=await service.licenceUpdateAction(profile,await body(req,3_000_000));
      // Delete permanently in Employee Master (employee-delete.mjs): the RHR asks, the owners' OTP deletes.
      else if(path==='/api/employee-delete'&&req.method==='GET')result=await service.employeeDeletes(profile);
      else if(path==='/api/employee-delete'&&req.method==='POST')result=await service.employeeDeleteAction(profile,await body(req,40_000));
      // A rejected candidate waits 3 months, then needs the Directors' OTP (candidate-block.mjs).
      else if(path==='/api/candidate-block'&&req.method==='GET')result=await service.candidateBlock(profile);
      else if(path==='/api/candidate-block'&&req.method==='POST')result=await service.candidateBlockAction(profile,await body(req,20_000));
      else if(path==='/api/hr-analytics'&&req.method==='GET')result=await service.hrAnalytics(profile,url.searchParams);
      else if(path==='/api/request-preview'&&req.method==='GET')result=await service.requestPreview(profile,url.searchParams);
      else if(path==='/api/transfer-options'&&req.method==='GET')result=await service.transferOptions(profile,url.searchParams);
      else if(path==='/api/reporting-managers'&&req.method==='GET')result=await service.reportingManagers(profile,url.searchParams);
      else if(simple[path]&&req.method==='GET')result=await service[simple[path]](profile);
      else if(record){
        const [,kind,id,action]=record;
        if(!id&&req.method==='GET')result=await service.list(profile,kind,url.searchParams);
        else if(!id&&req.method==='POST')result=await service.save(profile,kind,await body(req));
        else if(id&&!action&&req.method==='PUT')result=await service.save(profile,kind,await body(req),id);
        else if(id&&!action&&kind==='employees'&&req.method==='PATCH')result=await service.updateEmployeeDetails(profile,id,await body(req));
        else if(action&&req.method==='POST'){const input=await body(req);result=await service[action](profile,kind,id,input.version);}
        else throw problem('Method not allowed',405);
      }else if(completedEmployeeDelete&&req.method==='POST')result=await service.permanentDeleteCompletedEmployee(profile,completedEmployeeDelete[1]);
      else if(decision&&req.method==='POST')result=await service.decide(profile,decision[1],await body(req));
      else if(resubmit&&req.method==='POST')result=await service.resubmitEmployee(profile,resubmit[1],await body(req,2_000_000));
      else if(groupOtp&&req.method==='POST')result=await service.employeeGroupOtp(profile,await body(req),groupOtp[1]==='otp-verify');
      else if(leaveHandover&&req.method==='GET')result=await service.handoverEmployees(profile,leaveHandover[1]);
      else if(leaveOtp&&req.method==='POST')result=await service.leaveOtp(profile,leaveOtp[1],await body(req),leaveOtp[2]==='otp-verify');
      else if(masterImport&&req.method==='POST')result=await service.importMasters(profile,masterImport[1],(await body(req)).records);
      else if(path==='/api/od-import'&&req.method==='POST')result=await service.importOutDuty(profile,await body(req,1_000_000));
      else if(path==='/api/leave-import'&&req.method==='POST')result=await service.importApprovedLeave(profile,await body(req,1_000_000));
      else if(path==='/api/leave-cancel'&&req.method==='POST')result=await service.cancelApprovedLeave(profile,await body(req,1_000_000));
      else if(path==='/api/import/employees'&&req.method==='POST'){const input=await body(req);result=await service.importEmployees(profile,input.records,input.submitForApproval===true);}
      else if(path==='/api/import/trial-employee'&&req.method==='POST'){const input=await body(req);result=await service.saveTrialEmployee(profile,input);}
      else throw problem('Method not allowed',405);
      return send(200,result);
    }catch(error){
      if(error.code==='23505')return send(409,{error:'This code already exists. Use a unique code.'});
      if(error.code==='22P02')return send(400,{error:'Invalid value'});
      const status=Number.isInteger(error.status)?error.status:500;
      // Without this a failed request left no trace on the server. The address is logged without its query: a search
      // there can hold a name.
      if(status===500)console.error('Request failed:',req.method,String(req.url).split('?')[0],error.code??'',String(error.message??error).slice(0,200));
      return send(status,{error:status===500?'Unable to complete the request. Try again.':error.message,...(status!==500&&Array.isArray(error.problems)?{problems:error.problems}:{})});
    }
  }
}
