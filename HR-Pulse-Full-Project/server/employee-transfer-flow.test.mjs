import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTransferLine,transferLine,transferSteps,transferWorkflow,requesterTransferSteps,transferRegion,transferTold,createTransferFlows,followCurrentLine,followTransferLines} from './employee-transfer-flow.mjs';
import {nextApproval} from './joining-hierarchy.mjs';
/* Owner, 28 Dec 2026: every location has its own five steps. The usernames below are made up, but for the Regional HR
   and the Directors, which the software itself names. */
const DIRECTORS=['mohitchadda','manishchadda','rahulchadda'];
const LINE={siteHr:'Site.HR, site.two',pm:'pm.sir',officeHr:'office.one office.two',rhr:'rhr.head',directors:'mohit,manish'};
test('transfer route: Site HR → PM → Office HR → Regional HR → Director (any one), from the site\'s own line',()=>{
 const line=validateTransferLine({...LINE,siteHr:'site.hr'});
 assert.deepEqual(line,{siteHr:['site.hr'],pm:['pm.sir'],officeHr:['office.one','office.two'],rhr:['rhr.head'],directors:['mohit','manish']});
 const steps=transferSteps(line);
 assert.deepEqual(steps.map(s=>s.label),['Site HR (from location) — any one','PM (from location) — any one','Office HR — any one','Regional HR Head — any one','Director — final approval, any one']);
 let a={requested_by:'hr.user',stage:0,approval_steps:steps};
 assert.throws(()=>nextApproval(a,'pm.sir','APPROVED'),e=>e.status===403);
 for(const u of ['site.hr','pm.sir','office.two','rhr.head'])a={...a,...nextApproval(a,u,'APPROVED')};
 assert.equal(a.state,'PENDING');assert.equal(nextApproval(a,'manish','APPROVED').state,'APPROVED');
});
test('a line needs every step, and a step with nobody refuses the transfer, naming it and the site',()=>{
 assert.throws(()=>validateTransferLine({...LINE,officeHr:''}),/at least one Pulse username for Office HR/);
 assert.throws(()=>validateTransferLine({...LINE,pm:'pm sir!'}),/PM: "sir!" is not a Pulse username/);
 assert.throws(()=>transferSteps({siteHr:['s'],pm:[],officeHr:['o'],rhr:[],directors:['d']},'Chandrapur HO'),e=>e.status===409&&/Set PM, Regional HR for Chandrapur HO in Approval Master › Employee Transfer/.test(e.message));
});
test('a site nobody saved gets a suggested line; a site saved before keeps its Site HR and PM',()=>{
 assert.deepEqual(['NCL-JAYANT','NCL-DUDW','WCL-MAJRI','WCL-LALPETH','CMLL-HO','CMLL-CO'].map(transferRegion),['NCL','NCL','WCL','WCL','','']);
 /* nothing saved: Trial Hierarchy, Rectification OTP, the region's Regional HR, the three Directors */
 const fresh=transferLine('NCL-JAYANT',null,{siteHr:['Jayant.HR'],pm:['jayant.pm'],officeHr:'ncl.office',commonOfficeHr:'old.office'});
 assert.deepEqual(fresh.route,{siteHr:['jayant.hr'],pm:['jayant.pm'],officeHr:['ncl.office'],rhr:['vinodpinjarkar'],directors:DIRECTORS});
 assert.deepEqual([fresh.source,fresh.ready,fresh.from.rhr,fresh.from.siteHr],['suggested',true,'Regional HR of NCL','Trial Hierarchy: HR Manager']);
 /* saved before (Site HR and PM only): they stay, Office HR starts as the one of before, Regional HR by region */
 const before=transferLine('NCL-JAYANT',{siteHr:'old.hr',pm:'old.pm'},{siteHr:['jayant.hr'],officeHr:'ncl.office',commonOfficeHr:'old.office'});
 assert.deepEqual(before.route,{siteHr:['old.hr'],pm:['old.pm'],officeHr:['old.office'],rhr:['vinodpinjarkar'],directors:DIRECTORS});
 assert.equal(before.source,'suggested');
 assert.deepEqual(transferLine('WCL-LALPETH',{siteHr:'a',pm:'b'},{}).route.rhr,['viratsingh']);
 /* all five saved: the site's own line, whatever the region says */
 const saved=transferLine('NCL-JAYANT',validateTransferLine(LINE),{siteHr:['x'],commonOfficeHr:'y'});
 assert.deepEqual([saved.source,saved.ready,saved.route.rhr,saved.route.directors],['saved',true,['rhr.head'],['mohit','manish']]);
 /* an office: no Regional HR is suggested, so it is not ready */
 const office=transferLine('CMLL-HO',null,{});
 assert.deepEqual([office.ready,office.route.rhr,office.route.siteHr,office.route.directors],[false,[],[],DIRECTORS]);
});
/* A stand-in for the tables the flow reads and writes. */
function store({flows=[],hierarchies=[],office=[],sites=[{id:'s-jayant',code:'NCL-JAYANT',name:'Jayant OB'}],lines=[],forms=[],approvals=[]}={}){
 const state={flows:flows.map(f=>({...f})),audit:[],actions:[],approvals:approvals.map(a=>({state:'PENDING',kind:'employeeTransfers',...a}))};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const query=async(sql,params=[])=>{
  if(/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)||sql.includes('pg_advisory_xact_lock'))return {rows:[]};
  if(sql.includes("kind='transferFlows' AND upper(code)=ANY"))return {rows:state.flows.filter(f=>params[0].includes(f.code))};
  if(sql.includes("kind='joiningHierarchies'"))return {rows:hierarchies.filter(h=>params[0].includes(h.code))};
  if(sql.includes('hr_dat_otp_routes'))return {rows:office.filter(o=>params[0].includes(o.site))};
  if(sql.includes('FROM hr_approvals a JOIN hr_records r'))return {rows:state.approvals.filter(a=>a.state==='PENDING'&&a.kind==='employeeTransfers'&&(params[0]===null||a.id===params[0])).map(a=>({id:a.id,recordId:a.recordId,stage:a.stage,requestedBy:a.requestedBy,steps:JSON.parse(JSON.stringify(a.steps)),code:a.code,site:a.site}))};
  if(sql.includes("kind='sites' AND id::text=ANY"))return {rows:sites.filter(s=>params[0].includes(s.id))};
  if(sql.startsWith('UPDATE hr_approvals SET approval_steps')){const a=state.approvals.find(x=>x.id===params[2]&&x.state==='PENDING'&&x.stage===params[3]&&same(x.steps,JSON.parse(params[4])));if(!a)return {rowCount:0};a.steps=JSON.parse(params[0]);a.approvers=JSON.parse(params[1]);return {rowCount:1};}
  if(sql.includes("WHERE id::text=$1 AND kind='sites'"))return {rows:sites.filter(s=>s.id===params[0])};
  if(sql.includes("kind='sites' AND status='ACTIVE'"))return {rows:sites};
  if(sql.includes("kind='sites' AND code=$1"))return {rows:sites.filter(s=>s.code===params[0])};
  if(sql.includes('FROM hr_employee_master_register'))return {rows:lines.filter(l=>params[0].includes(l.site))};
  if(sql.includes("kind='employees'"))return {rows:forms.filter(l=>params[0].includes(l.site))};
  if(sql.includes("kind='transferFlows' AND code=$1 FOR UPDATE"))return {rows:state.flows.filter(f=>f.code===params[0]).map(f=>({id:f.code,data:f.data}))};
  if(sql.startsWith('UPDATE hr_records SET data=$1')){Object.assign(state.flows.find(f=>f.code===params[2]),{data:params[0],updatedBy:params[1]});return {rowCount:1};}
  if(sql.startsWith('INSERT INTO hr_records')){state.flows.push({code:params[0],name:params[1],data:params[2],updatedBy:params[3]});return {rowCount:1};}
  if(sql.startsWith('INSERT INTO hr_audit')){state.actions.push(sql.match(/'([A-Z_]+)'/)[1]);return state.audit.push(params.at(-1)),{rowCount:1};}
  throw new Error('unexpected query: '+sql.slice(0,90));
 };
 return {state,pool:{query,connect:async()=>({query,release(){}})}};
}
const ON={code:'COMMON',data:{enabled:true,officeHr:'old.office',regionalHrHead:'viratsingh',directors:'manishchadda'}};
test('a transfer follows the line of its from location: off, suggested, saved before, saved',async()=>{
 const site='s-jayant';
 assert.equal(await transferWorkflow(store({flows:[{...ON,data:{...ON.data,enabled:false}}]}).pool,site),null);
 assert.equal(await transferWorkflow(store().pool,site),null);
 /* nothing saved for the site and nothing known: refused, naming what is missing */
 await assert.rejects(transferWorkflow(store({flows:[ON]}).pool,site),e=>e.status===409&&/Set Site HR, PM, Office HR for Jayant OB/.test(e.message));
 /* nothing saved, but Trial Hierarchy and Rectification OTP know the site: the suggested line is used as shown */
 const known={hierarchies:[{code:'NCL-JAYANT',data:{steps:[{label:'HR Manager',approvers:['jayant.hr']},{label:'Driver Trainer',approvers:['dt']},{label:'Project Manager',approvers:['jayant.pm']}]}}],office:[{site,office_hr:['ncl.office']}]};
 assert.deepEqual((await transferWorkflow(store({flows:[ON],...known}).pool,site)).data.steps.map(s=>s.approvers),[['jayant.hr'],['jayant.pm'],['ncl.office'],['vinodpinjarkar'],DIRECTORS]);
 /* saved before: its own Site HR and PM, the Office HR of before, and no longer the WCL Regional HR on an NCL site */
 const before=[ON,{code:'NCL-JAYANT',data:{siteHr:'s',pm:'p'}}];
 assert.deepEqual((await transferWorkflow(store({flows:before,...known}).pool,site)).data.steps.map(s=>s.approvers),[['s'],['p'],['old.office'],['vinodpinjarkar'],DIRECTORS]);
 /* saved site wise: exactly the site's line */
 const saved=[ON,{code:'NCL-JAYANT',data:validateTransferLine(LINE)}];
 assert.deepEqual((await transferWorkflow(store({flows:saved,...known}).pool,site)).data.steps.map(s=>s.approvers),[['site.hr','site.two'],['pm.sir'],['office.one','office.two'],['rhr.head'],['mohit','manish']]);
 /* the second Site Master line of a location uses the location's line */
 const gauri=store({flows:[ON,{code:'WCL-GAURI',data:validateTransferLine(LINE)}],sites:[{id:'s-gp',code:'WCL-GAURI-PAUNI',name:'Gauri Pauni OC'}]});
 assert.deepEqual((await transferWorkflow(gauri.pool,'s-gp')).data.steps[3].approvers,['rhr.head']);
});
/* Owner, 28 Dec 2026: "Own submission counts as the Site HR step; a sole later approver is still refused". */
test('a Site HR who raises the transfer has done the Site HR step; a sole later approver is refused',async()=>{
 const steps=transferSteps(validateTransferLine(LINE));
 assert.deepEqual(requesterTransferSteps(steps,'hr.user'),steps);
 const own=requesterTransferSteps(steps,'Site.HR');
 assert.deepEqual(own.map(s=>s.approvers),[['pm.sir'],['office.one','office.two'],['rhr.head'],['mohit','manish']]);
 assert.equal(nextApproval({requested_by:'site.hr',stage:0,approval_steps:own},'pm.sir','APPROVED').state,'PENDING');
 /* on a later step with others: left out, the others approve */
 assert.deepEqual(requesterTransferSteps(steps,'office.one').map(s=>s.approvers),[['site.hr','site.two'],['pm.sir'],['office.two'],['rhr.head'],['mohit','manish']]);
 assert.deepEqual(steps[2].approvers,['office.one','office.two']);
 /* alone on a later step: refused, naming the step */
 assert.throws(()=>requesterTransferSteps(steps,'pm.sir'),e=>e.status===409&&/PM \(from location\) step/.test(e.message));
 assert.throws(()=>requesterTransferSteps(steps,'rhr.head'),e=>e.status===409&&/Regional HR Head step/.test(e.message));
 /* Site HR and also the only PM: the Site HR step is done, the PM step still refuses */
 assert.throws(()=>requesterTransferSteps(transferSteps({siteHr:'s',pm:'s',officeHr:'o',rhr:'r',directors:'d'}),'s'),e=>e.status===409);
 const {pool}=store({flows:[ON,{code:'NCL-JAYANT',data:{siteHr:'s',pm:'p'}}]});
 const mine=(await transferWorkflow(pool,'s-jayant','s')).data.steps;
 assert.equal(mine.length,4);assert.ok(!mine.flatMap(x=>x.approvers).includes('s'));
});
const HEAD={actor:'hr.head',permissions:{hrDesktopAccess:['Master Configuration'],site:null}};
const SITE_LOGIN={actor:'site.hr',permissions:{hrDesktopAccess:['Master Configuration'],site:'s-jayant',adminLevel:'Site'}};
test('the page lists every site with its line, and a head office login saves one site or the switch',async()=>{
 const sites=[{id:'s-jayant',code:'NCL-JAYANT',name:'Jayant OB'},{id:'s-majri',code:'WCL-MAJRI',name:'Majri OC'},{id:'s-ksr',code:'KSR',name:'KSR FREIGHT CARRIERS'}];
 const {state,pool}=store({flows:[ON,{code:'WCL-MAJRI',data:{siteHr:'majri.hr',pm:'majri.pm'}}],sites,lines:[{site:'s-ksr',n:4}],forms:[{site:'s-ksr',n:1}]});
 const flows=createTransferFlows(pool);
 await assert.rejects(flows.transferFlows({actor:'x',permissions:{hrDesktopAccess:[]}}),{status:403});
 const page=await flows.transferFlows(HEAD);
 assert.deepEqual([page.enabled,page.canWrite],[true,true]);
 const by=code=>page.sites.find(s=>s.code===code);
 assert.deepEqual([by('NCL-JAYANT').offered,by('NCL-JAYANT').region,by('NCL-JAYANT').ready,by('NCL-JAYANT').source],[true,'NCL',false,'suggested']);
 assert.deepEqual([by('WCL-MAJRI').ready,by('WCL-MAJRI').source,by('WCL-MAJRI').route.officeHr,by('WCL-MAJRI').route.rhr],[true,'suggested',['old.office'],['viratsingh']]);
 assert.deepEqual([by('KSR').offered,by('KSR').people],[false,5]);
 /* a site login reads, and saves nothing */
 assert.equal((await flows.transferFlows(SITE_LOGIN)).canWrite,false);
 await assert.rejects(flows.saveTransferFlow(SITE_LOGIN,{scope:'site',code:'WCL-MAJRI',...LINE}),{status:403});
 await assert.rejects(flows.saveTransferFlow(HEAD,{scope:'common',officeHr:'x'}),{status:409});
 await assert.rejects(flows.saveTransferFlow(HEAD,{scope:'site',code:'NOPE',...LINE}),{status:404});
 await assert.rejects(flows.saveTransferFlow(HEAD,{scope:'site',code:'WCL-MAJRI',...LINE,rhr:''}),/Regional HR/);
 const saved=await flows.saveTransferFlow(HEAD,{scope:'site',code:'WCL-MAJRI',...LINE});
 assert.deepEqual(saved.route.officeHr,['office.one','office.two']);
 assert.deepEqual(state.audit.at(-1).before,{siteHr:'majri.hr',pm:'majri.pm'});
 const again=(await flows.transferFlows(HEAD)).sites.find(s=>s.code==='WCL-MAJRI');
 assert.deepEqual([again.source,again.updatedBy,again.route.rhr],['saved','hr.head',['rhr.head']]);
 /* the switch keeps what the common line held, and only moves enabled */
 assert.equal((await flows.saveTransferFlow(HEAD,{scope:'switch',enabled:false})).enabled,false);
 assert.deepEqual(state.flows.find(f=>f.code==='COMMON').data,{...ON.data,enabled:false});
 assert.equal(await transferWorkflow(pool,'s-majri'),null);
});
test('a Pulse-II site move tells the Site HR and Regional HR of both sites\' lines',()=>{
 assert.deepEqual(transferTold([{code:'COMMON',data:{regionalHrHead:'regional.hr'}},{code:'WCL-MAJRI',data:{siteHr:'majri.hr',pm:'x'}},{code:'NCL-JAYANT',data:validateTransferLine(LINE)}]),
  ['majri.hr','regional.hr','site.hr','site.two','rhr.head']);
 assert.deepEqual(transferTold([]),[]);
});
/* Owner, 29 Dec 2026: "Yes, replace rule 9. Waiting steps follow the site's current line; approved steps stay as recorded". */
const NOW={siteHr:['site.hr'],pm:['pm.sir'],officeHr:['office.new'],rhr:['rhr.new'],directors:['mohit','manish']};
const OLD=transferSteps({siteHr:['site.hr'],pm:['pm.sir'],officeHr:['old.office'],rhr:['rhr.old'],directors:['manish']});
test('a waiting transfer takes the waiting step and the steps after it from the line as it stands now',()=>{
 /* waiting at Office HR (Site HR and PM approved): those two stay as recorded, the rest follow the line */
 const at3=followCurrentLine(OLD,2,{...NOW,siteHr:['other.hr'],pm:['other.pm']},'hr.user');
 assert.equal(at3.changed,true);
 assert.deepEqual(at3.steps.map(s=>s.approvers),[['site.hr'],['pm.sir'],['office.new'],['rhr.new'],['mohit','manish']]);
 assert.deepEqual(at3.steps.map(s=>s.label),OLD.map(s=>s.label));
 assert.equal(at3.steps[0],OLD[0]);assert.equal(at3.steps[1],OLD[1]);
 assert.deepEqual(OLD[2].approvers,['old.office']);
 /* the new Office HR decides, the one of before no longer does */
 const a={requested_by:'hr.user',stage:2,approval_steps:at3.steps};
 assert.throws(()=>nextApproval(a,'old.office','APPROVED'),e=>e.status===403);
 assert.equal(nextApproval(a,'office.new','APPROVED').stage,3);
 /* the line as it was: nothing changes, the same list in another order included */
 assert.equal(followCurrentLine(at3.steps,2,{...NOW,directors:'manish mohit'},'hr.user').changed,false);
 /* raised by a Site HR (four steps kept, starting at the PM): matched by label, not by position */
 const four=requesterTransferSteps(OLD,'site.hr');
 assert.deepEqual(followCurrentLine(four,1,NOW,'site.hr').steps.map(s=>s.approvers),[['pm.sir'],['office.new'],['rhr.new'],['mohit','manish']]);
 /* nobody approves a transfer they raised: left out of a step with others */
 assert.deepEqual(followCurrentLine(OLD,2,{...NOW,officeHr:'hr.user office.new'},'HR.User').steps[2].approvers,['office.new']);
 /* a step with nobody now (not set, or only the person who raised it) keeps the approvers it was saved with */
 assert.deepEqual(followCurrentLine(OLD,2,{...NOW,officeHr:'hr.user',rhr:''},'hr.user').steps.map(s=>s.approvers).slice(2),[['old.office'],['rhr.old'],['mohit','manish']]);
 /* a step the five do not have is left alone */
 assert.equal(followCurrentLine([{stage:1,label:'Approval',approvers:['x']}],0,NOW,'hr.user').changed,false);
});
test('waiting transfers are moved when a line is saved, before the inbox and before a decision; approved ones never',async()=>{
 const sites=[{id:'s-sasti',code:'WCL-SASTI',name:'Sasti OB'},{id:'s-jayant',code:'NCL-JAYANT',name:'Jayant OB'}];
 const approvals=[
  {id:'a-19',recordId:'r-19',code:'TR0019',site:'s-sasti',stage:2,requestedBy:'vivek',steps:OLD,approvers:OLD.flatMap(s=>s.approvers)},
  {id:'a-20',recordId:'r-20',code:'TR0020',site:'s-jayant',stage:0,requestedBy:'hr.user',steps:OLD,approvers:OLD.flatMap(s=>s.approvers)},
  {id:'a-done',recordId:'r-done',code:'TR0001',site:'s-sasti',stage:5,state:'APPROVED',requestedBy:'hr.user',steps:OLD,approvers:[]},
  {id:'a-leave',recordId:'r-leave',code:'LV1',site:'s-sasti',stage:0,kind:'leaveRequests',requestedBy:'hr.user',steps:OLD,approvers:[]},
 ];
 const {state,pool}=store({flows:[ON,{code:'WCL-SASTI',data:NOW}],sites,approvals});
 const of=id=>state.approvals.find(a=>a.id===id);
 /* one approval only (before a decision) */
 assert.equal(await followTransferLines(pool,{approvalId:'nobody'}),0);
 assert.equal(await followTransferLines(pool,{approvalId:'a-19'}),1);
 assert.deepEqual(of('a-19').steps.map(s=>s.approvers),[['site.hr'],['pm.sir'],['office.new'],['rhr.new'],['mohit','manish']]);
 assert.deepEqual(of('a-19').approvers,['site.hr','pm.sir','office.new','rhr.new','mohit','manish']);
 assert.deepEqual([state.actions.at(-1),state.audit.at(-1).code,state.audit.at(-1).site,state.audit.at(-1).waitingAt],['REROUTE_TRANSFER','TR0019','Sasti OB','Office HR']);
 assert.deepEqual(state.audit.at(-1).steps,[{step:'Office HR',before:['old.office'],after:['office.new']},{step:'Regional HR Head',before:['rhr.old'],after:['rhr.new']},{step:'Director',before:['manish'],after:['mohit','manish']}]);
 /* every waiting transfer: Jayant, which nobody saved, follows its suggested line (the region's Regional HR, the three
    Directors); the steps that line has nobody for keep the approvers they were saved with */
 assert.equal(await followTransferLines(pool),1);
 assert.deepEqual(of('a-20').steps.map(s=>s.approvers),[['site.hr'],['pm.sir'],['old.office'],['vinodpinjarkar'],DIRECTORS]);
 /* a second pass moves nothing and writes nothing */
 const lines=state.audit.length;
 assert.equal(await followTransferLines(pool),0);assert.equal(state.audit.length,lines);
 /* the approved transfer and the leave are as they were */
 for(const id of ['a-done','a-leave'])assert.deepEqual(of(id).steps,OLD);
 /* saving Jayant's line moves its waiting transfer in the same save, and says how many */
 const saved=await createTransferFlows(pool).saveTransferFlow(HEAD,{scope:'site',code:'NCL-JAYANT',...LINE});
 assert.equal(saved.moved,1);
 assert.deepEqual(of('a-20').steps.map(s=>s.approvers),[['site.hr','site.two'],['pm.sir'],['office.one','office.two'],['rhr.head'],['mohit','manish']]);
 assert.deepEqual(state.actions.slice(-2),['CONFIGURE_TRANSFER_FLOW','REROUTE_TRANSFER']);
 assert.deepEqual(of('a-done').steps,OLD);
 /* routing switched off: nothing follows */
 const off=store({flows:[{...ON,data:{...ON.data,enabled:false}},{code:'WCL-SASTI',data:NOW}],sites,approvals});
 assert.equal(await followTransferLines(off.pool),0);
 assert.deepEqual(off.state.approvals[0].steps,OLD);
 /* a decision taken meanwhile wins: the approval moved on a step, so the rewrite of the old step is dropped */
 const race=store({flows:[ON,{code:'WCL-SASTI',data:NOW}],sites,approvals:[approvals[0]]});
 const query=race.pool.query;
 race.pool.query=async(sql,params)=>{if(sql.startsWith('UPDATE hr_approvals'))race.state.approvals[0].stage=3;return query(sql,params);};
 assert.equal(await followTransferLines(race.pool),0);
 assert.deepEqual(race.state.approvals[0].steps,OLD);assert.equal(race.state.audit.length,0);
});
