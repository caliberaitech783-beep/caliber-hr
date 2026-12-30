import {seedTelegram,deliverTelegram,registerTrialWebhook,registerJoiningWebhook,registerNagpurWebhook,registerBotWebhook,workflowChatIds} from './telegram.mjs';
import {seedQuestionLibrary} from './question-library.mjs';
import {seedAssets,assetReminders,issueJoiningAssets} from './assets.mjs';
import {linkJoinedTrials} from './trial-joining.mjs';
import {registerTripBatchWebhook} from './trip-batch-bot.mjs';
import pg from 'pg';
import { DefaultAzureCredential } from '@azure/identity';
import { createApi } from './app.mjs';
import { readFile } from 'node:fs/promises';
import { createService } from './service.mjs';
import {createRosterCopy} from './roster-copy.mjs';
import { authenticate } from './auth.mjs';
import { verifyDatabase } from './verify-database.mjs';
import {ensureEmployeeRegisterQuery,verifyEmployeeRegisterQuery} from './employee-register-setup.mjs';
import {applyMajriNonHpcSalaryMigration} from './majri-non-hpc-migration.mjs';
import {applyEmployeeStatusCorrection} from './employee-status-correction.mjs';
import {approveNovemberOd} from './approve-november-od.mjs';
import {presentOnLockedDays,takeBackReplaced,undoLockedDays} from './biometric-exceptions.mjs';
import {ensureRequestSiteColumn,backfillRequestSites} from './request-site-setup.mjs';
import {seedCompliance} from './compliance.mjs';
import {seedTaskPeople} from './tasks.mjs';
import {seedUserAccess} from './user-access.mjs';
import {installAuditContext} from './audit-context.mjs';
import {setupAuditTrail,buildAuditIndexes} from './audit-trail.mjs';
import {buildEmployeeDocumentIndex} from './employee-documents.mjs';
// Audit Trail (audit-context.mjs): every write tells the database which login and system made it.
installAuditContext(pg);

for (const key of ['PGHOST', 'PGDATABASE', 'PGUSER']) {
  if (!process.env[key]) throw new Error(`Missing required setting: ${key}`);
}
const credential = new DefaultAzureCredential();
const pool = new pg.Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD || (async () => {
    const token = await credential.getToken('https://ossrdbms-aad.database.windows.net/.default');
    return token.token;
  }),
  ssl: { rejectUnauthorized: true },
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 5000,
  query_timeout: 6000,
});
pool.on('error', () => console.error('HR database pool connection error'));
await pool.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
const employeeStatusCorrection=await applyEmployeeStatusCorrection(pool);
if(employeeStatusCorrection.applied)console.log(`Employee 18535 status correction updated ${employeeStatusCorrection.updated} row.`);
const majriNonHpcCheck={status:'pending'};
await ensureEmployeeRegisterQuery(pool);
await pool.query(await readFile(new URL('./asset-schema.sql',import.meta.url),'utf8'));
await seedAssets(pool);
await pool.query(await readFile(new URL('./telegram-schema.sql',import.meta.url),'utf8'));
await pool.query(await readFile(new URL('./attendance-schema.sql',import.meta.url),'utf8'));
// Compliance & Statutory (compliance.mjs): its tables and the starting tasks. Never stops the server.
await pool.query(await readFile(new URL('./compliance-schema.sql',import.meta.url),'utf8')).then(()=>seedCompliance(pool))
  .catch(error=>console.error('Compliance tables could not be set up:',error instanceof Error?error.message:error));
// Biometric Exception Master over locked Final Report days (owner, 3 Dec 2026): listed employees are present there too.
// Catches up entries added before this rule; never stops the server.
// The list as shown decides (owner, 3 Dec 2026): removed entries taken back or replaced by a later entry exempt no day,
// and the locked days only they made present go back to what was locked. Safe to run at every start.
await takeBackReplaced(pool)
  .then(async numbers=>{
    const undone=await undoLockedDays(pool);
    if(numbers.length||undone.restored||undone.removed)console.log(`Biometric exception: replaced entries of ${numbers.length} employees taken back, ${undone.restored} locked days restored, ${undone.removed} taken out.`);
  })
  .catch(error=>console.error('Biometric exception take-back failed:',error instanceof Error?error.message:error));
await presentOnLockedDays(pool)
  .then(r=>{if(r.updated||r.added)console.log(`Biometric exception: ${r.updated} locked days made P, ${r.added} added.`);})
  .catch(error=>console.error('Biometric exception over locked days failed:',error instanceof Error?error.message:error));
// Task Management (tasks-schema.sql, tasks.mjs): its tables and the fixed people. HR Pulse must start even if they cannot be made.
await pool.query(await readFile(new URL('./tasks-schema.sql',import.meta.url),'utf8')).then(()=>seedTaskPeople(pool))
  .catch(error=>console.error('Task tables could not be set up:',error instanceof Error?error.message:error));
// Recruitment Management (recruitment-schema.sql). HR Pulse must start even if it cannot be made; the page then says so.
await pool.query(await readFile(new URL('./recruitment-schema.sql',import.meta.url),'utf8'))
  // Question Library (question-library.mjs): the designations of the seed not in the library yet; a change made in HR Pulse is never overwritten.
  .then(()=>seedQuestionLibrary(pool)).then(added=>{if(added)console.log(`Question Library: ${added} designations added.`);})
  .catch(error=>console.error('Recruitment tables could not be set up:',error instanceof Error?error.message:error));
// The change list Pulse-II reads every minute (employee-changes-schema.sql). HR Pulse must start even if it cannot be
// made: Pulse-II is then told the list is not ready and reads the whole Employee Master instead.
await pool.query(await readFile(new URL('./employee-changes-schema.sql',import.meta.url),'utf8'))
  .catch(error=>console.error('Employee change list could not be set up:',error instanceof Error?error.message:error));
// User Access (user-access-schema.sql, user-access.mjs): its tables and the starting roles, once. HR Pulse must start
// even if they cannot be made; nobody is governed then.
await pool.query(await readFile(new URL('./user-access-schema.sql',import.meta.url),'utf8')).then(()=>seedUserAccess(pool))
  .catch(error=>console.error('User Access tables could not be set up:',error instanceof Error?error.message:error));
// Audit Trail (audit-trail-schema.sql): the client column, the lock on audit lines and the safety net on the main
// tables, on a connection of its own (no 5-second limit). HR Pulse must start even if it cannot be set up.
const auditConnect=async()=>{const client=new pg.Client({...pool.options,password:pool.options.password,statement_timeout:undefined,query_timeout:undefined});client.on('error',()=>console.error('Audit Trail setup connection error'));await client.connect();return client;};
const auditTrailCheck=await setupAuditTrail(auditConnect).catch(error=>{
  const message=error instanceof Error?error.message:String(error);
  console.error('Audit Trail could not be set up:',message);
  return {status:'error',message:message.slice(0,240)};
});
// Site / Office of leave and OD requests (request-site-setup.mjs), after hr_employee_number above. If it cannot be
// set up, the site filter keeps its full test: slower, never wrong.
const requestSitesCheck=await ensureRequestSiteColumn(pool).catch(error=>{
  const message=error instanceof Error?error.message:String(error);
  console.error('Request site column could not be set up:',message);
  return {status:'error',message:message.slice(0,240)};
});
const employeeMasterCheck=await verifyEmployeeRegisterQuery(pool);
await seedTelegram(pool);
void registerTrialWebhook();
void registerJoiningWebhook();
void registerNagpurWebhook();
void registerBotWebhook('mt');
for(const bot of workflowChatIds)void registerBotWebhook(bot);
void registerTripBatchWebhook();
let telegramSending=false;
const telegramTimer=setInterval(async()=>{if(telegramSending)return;telegramSending=true;try{await deliverTelegram(pool);}catch{console.error('Telegram delivery sweep failed');}finally{telegramSending=false;}},5000);telegramTimer.unref();
// Salary Hold (salary-hold.mjs): Pulse-II's salary steps told on the CALIBER HR bot, read once a minute.
const service=createService(pool);
// Recruitment: running openings take the Technical round (HOD) and the HR round after it (recruitment.mjs). Never stops a start.
void service.alignRecruitmentRounds().catch(error=>console.error('Recruitment rounds could not be aligned:',error instanceof Error?error.message:error));let salaryHoldReading=false;
const salaryHoldTimer=setInterval(async()=>{if(salaryHoldReading)return;salaryHoldReading=true;try{await service.pollSalaryHold();}catch{console.error('Salary Hold feed read failed');}finally{salaryHoldReading=false;}},60_000);salaryHoldTimer.unref();
// Salary Increment (salary-increments.mjs): an approved Non-HPC increment changes the salary once its effective date has come.
let incrementsApplying=false;const applyIncrements=async()=>{if(incrementsApplying)return;incrementsApplying=true;try{await service.applyIncrements();}catch{console.error('Salary Increment apply failed');}finally{incrementsApplying=false;}};
void applyIncrements();const incrementTimer=setInterval(applyIncrements,30*60*1000);incrementTimer.unref();
// Gratuity (gratuity.mjs): a claim sent more than 20 days ago and not paid is told once to the RHR, checked every hour.
let gratuityReminding=false;const gratuityTimer=setInterval(async()=>{if(gratuityReminding)return;gratuityReminding=true;try{await service.gratuityReminders();}catch{console.error('Gratuity reminders failed');}finally{gratuityReminding=false;}},60*60*1000);gratuityTimer.unref();
// Probation Evaluation (probation.mjs): an evaluation nobody has touched for 24 hours is told again to whoever must act, checked every hour.
let probationReminding=false;const probationTimer=setInterval(async()=>{if(probationReminding)return;probationReminding=true;try{await service.probationReminders();}catch{console.error('Probation reminders failed');}finally{probationReminding=false;}},60*60*1000);probationTimer.unref();
// Compliance reminders on the CALIBER HR bot (due dates, late filings, licences ending), checked every hour.
let complianceReminding=false;const complianceTimer=setInterval(async()=>{if(complianceReminding)return;complianceReminding=true;try{await service.complianceReminders();}catch{console.error('Compliance reminders failed');}finally{complianceReminding=false;}},60*60*1000);complianceTimer.unref();
// Driving licence expiry alerts on the CALIBER HR bot (licence-alerts.mjs): 30 days, 15 days and the day, once a day from 9:00 India time; checked every hour.
let licenceAlerting=false;const licenceAlertTimer=setInterval(async()=>{if(licenceAlerting)return;licenceAlerting=true;try{await service.licenceAlerts();}catch(error){console.error('Licence alerts failed:',error instanceof Error?error.message:error);}finally{licenceAlerting=false;}},60*60*1000);licenceAlertTimer.unref();
// Task reminders on the CALIBER HR bot (the day's list from 9:00, late steps, no update), every 15 minutes, each once.
let taskReminding=false;const taskTimer=setInterval(async()=>{if(taskReminding)return;taskReminding=true;try{await service.taskReminders();}catch{console.error('Task reminders failed');}finally{taskReminding=false;}},15*60*1000);taskTimer.unref();
// Dashboard › Serial No. 3, Biometric Live (biometric-live.mjs): every minute, which machines are in touch; alerts on the CALIBER HR bot.
let bioLiveTicking=false;const bioLiveTimer=setInterval(async()=>{if(bioLiveTicking)return;bioLiveTicking=true;try{await service.biometricLiveTick();}catch(error){console.error('Biometric Live minute failed:',error instanceof Error?error.message:error);}finally{bioLiveTicking=false;}},60_000);bioLiveTimer.unref();
const refreshAssetReminders=()=>assetReminders(pool).catch(()=>console.error('Asset reminder refresh failed'));
await refreshAssetReminders();
const assetReminderTimer=setInterval(refreshAssetReminders,60*60*1000);assetReminderTimer.unref();
// The joining form's Assets step: an employee made Active gets the assets chosen there, once (assets.mjs), every minute.
let joiningAssetsGiving=false;const joiningAssetTimer=setInterval(async()=>{if(joiningAssetsGiving)return;joiningAssetsGiving=true;try{await issueJoiningAssets(pool);}catch{console.error('Joining assets failed');}finally{joiningAssetsGiving=false;}},60*1000);joiningAssetTimer.unref();
// The second bank account of a joining form is taken into Bank accounts as Inactive once the employee is Active (bank-accounts.mjs), every minute.
let joiningBanksAdding=false;const joiningBankTimer=setInterval(async()=>{if(joiningBanksAdding)return;joiningBanksAdding=true;try{await service.joiningBankAccounts();}catch{console.error('Joining bank accounts failed');}finally{joiningBanksAdding=false;}},60*1000);joiningBankTimer.unref();
// A cleared trial candidate who joined through the normal joining form is linked to the trial by Aadhaar (trial-joining.mjs), every minute.
let trialsLinking=false;const linkTrials=async()=>{if(trialsLinking)return;trialsLinking=true;try{await linkJoinedTrials(pool);}catch{console.error('Linking joined trial candidates failed');}finally{trialsLinking=false;}};
void linkTrials();const trialLinkTimer=setInterval(linkTrials,60*1000);trialLinkTimer.unref();
if(process.env.HR_VERIFY_DATABASE==='true')await verifyDatabase(pool);
// HR's own copy of the roster, salary and other income records (roster-copy.mjs), refreshed every hour from Pulse-II.
// On a connection of its own: the API's pool gives up after a few seconds.
const recordCopy=createRosterCopy({connect:async()=>{const client=new pg.Client({...pool.options,password:pool.options.password,statement_timeout:undefined,query_timeout:undefined});client.on('error',()=>console.error('Record copy connection error'));await client.connect();return client;}});
const refreshRecordCopy=()=>{void recordCopy.run();};
setTimeout(refreshRecordCopy,2*60*1000).unref();setInterval(refreshRecordCopy,60*60*1000).unref();
// Employee documents: the index that finds one employee's document (employee-documents.mjs), built after start.
const documentIndexCheck={status:'building'};
void buildEmployeeDocumentIndex(auditConnect).then(result=>Object.assign(documentIndexCheck,result))
  .catch(error=>{console.error('Employee document index failed:',error instanceof Error?error.message:error);Object.assign(documentIndexCheck,{status:'error'});});
const releaseFile = await readFile(new URL('./release.json',import.meta.url),'utf8').catch(error=>{
  if(error.code!=='ENOENT')throw error;
  return '{}';
});
// Read-only check for the one-time Telegram test. Stop reporting at the end of this release window.
const otpDelivery = {};
if(process.env.WEBSITE_SITE_NAME==='hr-api-cmll-783' && JSON.parse(releaseFile).commit &&
   Date.now()>=Date.parse('2026-12-29T13:25:00Z') && Date.now()<Date.parse('2026-12-29T16:00:00Z')){
  otpDelivery.status='checking';
  void import('./otp-delivery-check.mjs').then(m=>m.checkOtpDelivery(pool,otpDelivery))
    .catch(()=>{otpDelivery.status='error';});
}
const server = createApi({ query: sql => pool.query(sql), service, authenticate,
  startupChecks:{get otpDelivery(){return otpDelivery.status && Date.now()<Date.parse('2026-12-29T16:00:00Z') ? otpDelivery : undefined;},recordCopy:recordCopy.status,auditTrail:auditTrailCheck,employeeDocuments:documentIndexCheck,employeeMaster:employeeMasterCheck,requestSites:requestSitesCheck,employee18535:{status:'ok',...employeeStatusCorrection},majriNonHpc:majriNonHpcCheck},
  allowedOrigin: process.env.FRONTEND_ORIGIN, release:JSON.parse(releaseFile).commit });
server.listen(Number(process.env.PORT || 8080), '0.0.0.0');
void applyMajriNonHpcSalaryMigration(pool).then(migration=>{
  Object.assign(majriNonHpcCheck,{status:'ok',...migration});
  if(migration.applied) console.log(`Majri OB Non-HPC salary migration updated ${migration.updated} employees.`);
}).catch(error=>{
  const message=error instanceof Error?error.message:String(error);
  console.error('Majri OB Non-HPC salary migration failed:',message);
  Object.assign(majriNonHpcCheck,{status:'error',message:message.slice(0,240)});
});
// Requests saved before the column (or whose save could not work out a site) are filled in small batches after
// start, and checked again every 10 minutes; until then they use the full site test.
let requestSitesFilling=false;
const fillRequestSites=async()=>{if(requestSitesCheck.status!=='ok'||requestSitesFilling)return;requestSitesFilling=true;
  try{const filled=await backfillRequestSites(pool);if(filled)console.log(`Request site column filled for ${filled} requests.`);Object.assign(requestSitesCheck,{lastFilled:filled,filledAt:new Date().toISOString()});}
  catch(error){console.error('Request site fill failed:',error instanceof Error?error.message:error);}
  finally{requestSitesFilling=false;}};
void fillRequestSites();
const requestSitesTimer=setInterval(fillRequestSites,10*60*1000);requestSitesTimer.unref();
// Audit Trail: its indexes after start, then every minute the seals, the safety-net lines and the Directors' alerts.
if(auditTrailCheck.status==='ok')void buildAuditIndexes(auditConnect).then(()=>Object.assign(auditTrailCheck,{indexes:'ok'}))
  .catch(error=>{console.error('Audit Trail indexes failed:',error instanceof Error?error.message:error);Object.assign(auditTrailCheck,{indexes:'error'});});
let auditJobRunning=false;
const auditTimer=setInterval(async()=>{if(auditJobRunning||auditTrailCheck.status!=='ok')return;auditJobRunning=true;try{await service.auditTrailJob();}catch{console.error('Audit Trail job failed');}finally{auditJobRunning=false;}},60_000);auditTimer.unref();
void approveNovemberOd(pool).then(result=>console.log(`November OD approval: ${result.applied?'approved':'already approved'} ${result.code}.`)).catch(error=>console.error('November OD approval failed:',error instanceof Error?error.message:error));
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(async () => { await pool.end(); process.exit(0); }));
}
