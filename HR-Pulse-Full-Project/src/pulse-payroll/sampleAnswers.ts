/* Made-up answers of Pulse-II for the Payroll Dashboard: for the tests only, never used by the page. */
const SITES=['Sasti OC','Majri OC','Dhoptala OC (2nd)','Gauri Pauni OC','Dudhichua OC','Jayant OC'];
const key=(site:string)=>site.toLowerCase();
const steps=(done:number)=>Array.from({length:13},(_,i)=>({sr:i+1,state:i<done?'done':i<done+2?'work':i===5?'optional':'none',title:'',text:i<done?'Complete.':'',stops:i===2&&done<2?['3 days are not locked by the Directors.']:[],by:i<done?'ANITA RAO':'',at:i<done?'2027-01-01T06:00:00Z':'',page:i===0?'attendance-approval':i<3?'final-attendance-roster':'salary-processing'}));
const stands={sr:1,title:'Trip card attendance (drivers and operators)',state:'work'};
const tracker=(site:string,i:number)=>({site,region:i<4?'WCL':'NCL',steps:steps(i===1?3:0),standsAt:stands,waitingWith:'HR (mark Roster 1 final)',stops:[],lastMovementAt:'2027-01-02T05:04:00Z',signedIn:3,people:8,signedInNames:['ANITA RAO','SUNIL KALE','MEENA JOSHI'],problems24h:i%2});
const status=(site:string,i:number)=>({site,siteKey:key(site),daysLocked:31-i*3,daysWindow:31,daysWaiting:i?`${i*3} at Site HR`:'none',roster:i===1?'locked for salary 01-01 11:30 · ANITA RAO':'not final',rosterLocked:i===1,salary:i===1?'SC-0012 HPC · With RHR for review':'not saved',sheets:i===1?1:0,people:120+i*40,withScheme:110+i*40,notOnMaster:i*3,noBank:i,waitingWith:'HR (mark Roster 1 final)'});
export function sampleAnswer(path:string,params:URLSearchParams):unknown{
 const month=params.get('month')||'2026-12',site=params.get('site')||'';
 if(path==='/payroll-dashboard/status'){
  const sites=SITES.map(status),sum=(name:'daysLocked'|'people'|'withScheme'|'notOnMaster'|'noBank')=>sites.reduce((n,one)=>n+one[name],0);
  return {month,asOf:'2027-01-02T06:46:00Z',window:{from:month+'-01',until:month+'-31',daysInMonth:31,daysInWindow:31},hrWarning:'',sites,
   total:{site:'All 6 sites',daysLocked:sum('daysLocked'),daysWindow:186,daysWaiting:'45 waiting',roster:'1 locked',salary:'1 sheet, 1 site',people:sum('people'),withScheme:sum('withScheme'),notOnMaster:sum('notOnMaster'),noBank:sum('noBank'),waitingWith:''}};
 }
 if(path==='/payroll-dashboard/site'){
  if(params.get('list')==='days')return {boxes:Array.from({length:31},(_,i)=>({date:`${month}-${String(i+1).padStart(2,'0')}`,state:i<28?'locked':'waiting',label:i<28?'Locked':'Site HR',level:i<28?5:1,batches:3,shifts:['A','B','C'],lockedAt:i<28?'2027-01-01T05:00:00Z':'',lockedBy:i<28?'R. MEHTA':'',counted:'yes',countedLabel:'Yes',different:''})),holders:[{level:1,label:'Site HR',days:3,names:['ANITA RAO']}],registerRead:true};
  return {people:[{employeeId:'CMLL90001',number:'90001',name:'TEST DRIVER ONE',designation:'Tipper Driver',department:'Driver',missing:'Skill category'}]};
 }
 if(path==='/salary/tracker')return {month,monthLabel:'December 2026',readAt:'2027-01-02T06:46:00Z',range:{},sites:SITES.map(tracker)};
 if(path==='/salary/tracker/site')return {month,readAt:'2027-01-02T06:46:00Z',site,line:tracker(site,0),steps:steps(1),days:[],problems:[{id:1,at:'2027-01-01T08:00:00Z',login:'anita',name:'ANITA RAO',what:'Mark Roster 1 final',message:'3 days are still waiting for the Directors.',siteNamed:true}],
  actions:[{login:'anita',name:'ANITA RAO',what:'Approved · 30-12-2026',at:'2027-01-01T07:00:00Z'}],people:[{login:'anita',name:'ANITA RAO',roles:['Site HR'],signedIn:true,lastSeenAt:'2027-01-02T06:40:00Z',lastAction:{what:'Approved · 30-12-2026',at:'2027-01-01T07:00:00Z'},problems:1,turn:true}]};
 if(path==='/payroll-dashboard/exceptions')return {month,asOf:'2027-01-02T06:46:00Z',groups:[{key:'reopened',label:'Days reopened'},{key:'sent',label:'Sent back'}],standing:[],sites:SITES.map((name,i)=>({site:name,siteKey:key(name),counts:{reopened:i,sent:1,all:i+1}})),total:{site:'All 6 sites',siteKey:'*',total:true,counts:{reopened:15,sent:6,all:21}}};
 if(path==='/payroll-dashboard/exceptions/site')return {lines:[{date:month+'-04',payrollSr:'1',what:'The day was reopened by OTP.',by:'R. MEHTA',at:'2026-12-08T08:00:00Z',reason:'A card was missing',opensDay:true}]};
 if(path==='/payroll-dashboard/ot-difference/sites')return {sites:SITES};
 if(path==='/payroll-dashboard/ot-difference')return {site,month,locked:false,readAt:'2027-01-02T06:46:00Z',summary:{twoOrMore:14,cardOt:14,givenOt:12,difference:2,dates:2,people:1,byReason:{}},lines:[]};
 return null;
}
