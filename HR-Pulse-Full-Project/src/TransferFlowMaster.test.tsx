import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import ApprovalMaster from './ApprovalMaster';

/* Approval Master › Employee Transfer, site wise (owner, 28 Dec 2026): every location has its own five steps. The
   usernames are made up, but for the Regional HR and the Directors. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const grant='a'.repeat(43);
const DIR=['mohitchadda','manishchadda','rahulchadda'];
const FROM={siteHr:'Trial Hierarchy: HR Manager',pm:'Trial Hierarchy: Project Manager',officeHr:'Rectification OTP: Office HR',rhr:'Regional HR of NCL',directors:'The Directors'};
const row=(id:string,code:string,name:string,region:string,route:Record<string,string[]>,source:string,extra={})=>({id,code,name,region,offered:true,people:0,route,from:source==='saved'?{siteHr:'saved',pm:'saved',officeHr:'saved',rhr:'saved',directors:'saved'}:FROM,source,ready:Object.values(route).every(list=>list.length),updatedBy:source==='saved'?'hrhead':'',updatedAt:null,...extra});
const sites=[
 row('1','CMLL-HO','Chandrapur HO','',{siteHr:[],pm:[],officeHr:[],rhr:[],directors:DIR},'suggested'),
 row('2','NCL-JAYANT','Jayant OB East','NCL',{siteHr:['jayant.hr'],pm:['jayant.pm'],officeHr:['ncl.office'],rhr:['vinodpinjarkar'],directors:DIR},'suggested'),
 row('3','NCL-JAYANT-W','Jayant OB West','NCL',{siteHr:['jayant.hr'],pm:['jayant.pm'],officeHr:['ncl.office'],rhr:['vinodpinjarkar'],directors:DIR},'suggested'),
 row('4','WCL-MAJRI','Majri OC','WCL',{siteHr:['majri.hr','majri.hr2'],pm:['majri.pm'],officeHr:['majri.office'],rhr:['viratsingh'],directors:['manishchadda']},'saved'),
 row('5','WCL-SASTI','Sasti OC','WCL',{siteHr:['sasti.hr'],pm:['sasti.pm'],officeHr:['old.office'],rhr:['viratsingh'],directors:DIR},'suggested'),
 row('6','KSR','KSR FREIGHT CARRIERS','',{siteHr:[],pm:[],officeHr:[],rhr:[],directors:DIR},'suggested',{offered:false,people:3}),
 row('7','CHADDA','CHADDA TRADING CO.','',{siteHr:[],pm:[],officeHr:[],rhr:[],directors:DIR},'suggested',{offered:false,people:0}),
];
function open(canWrite=true,enabled=true){
 const posts:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  if(String(url).includes('transfer-flows')){
   if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({saved:true});}
   return Response.json({canWrite,enabled,sites});
  }
  return Response.json({});
 }));
 render(<ApprovalMaster grant={grant}/>);
 fireEvent.click(screen.getByRole('button',{name:'Employee Transfer'}));
 return posts;
}
it('lists the locations once each with their own five steps, and saves one site',async()=>{
 const posts=open();
 const list=within(await screen.findByRole('navigation',{name:'Locations'}));
 /* the offered locations by their final names, Jayant once; a line outside them only when it holds employees */
 expect(list.getAllByRole('button').map(b=>b.textContent)).toEqual(['Jayant OBSuggested','Majri OBReady','Sasti OBSuggested','Chandrapur HONot set','KSR FREIGHT CARRIERSNot set']);
 const counts=within(screen.getByRole('group',{name:'Locations by status'}));
 expect(counts.getByRole('button',{name:/All locations/})).toHaveTextContent('5');
 expect(counts.getByRole('button',{name:/^Ready/})).toHaveTextContent('1');
 expect(counts.getByRole('button',{name:/Suggested, not saved/})).toHaveTextContent('2');
 /* the first location opens: a suggested line, each step saying where it came from */
 const jayant=within(screen.getByRole('region',{name:'Transfer approvers of Jayant OB'}));
 expect(jayant.getByLabelText('Regional HR of Jayant OB')).toHaveValue('vinodpinjarkar');
 expect(jayant.getByText('Suggested: Regional HR of NCL')).toBeInTheDocument();
 expect(jayant.getByRole('button',{name:'Save this site'})).toBeEnabled();
 /* a saved site: nothing to save until something changes */
 fireEvent.click(list.getByRole('button',{name:/Majri OB/}));
 const majri=within(screen.getByRole('region',{name:'Transfer approvers of Majri OB'}));
 expect(majri.getByLabelText('Director of Majri OB')).toHaveValue('manishchadda');
 expect(majri.getByRole('button',{name:'Save this site'})).toBeDisabled();
 fireEvent.change(majri.getByLabelText('Office HR of Majri OB'),{target:{value:'majri.office, second.office'}});
 expect(majri.getByText('Changed, not saved')).toBeInTheDocument();
 fireEvent.click(majri.getByRole('button',{name:'Save this site'}));
 await waitFor(()=>expect(posts).toEqual([{scope:'site',code:'WCL-MAJRI',siteHr:'majri.hr, majri.hr2',pm:'majri.pm',officeHr:'majri.office, second.office',rhr:'viratsingh',directors:'manishchadda'}]));
 expect(await screen.findByText('Majri OB: approvers saved.')).toBeInTheDocument();
 /* a step with nobody: not saved */
 fireEvent.click(list.getByRole('button',{name:/Chandrapur HO/}));
 const office=within(screen.getByRole('region',{name:'Transfer approvers of Chandrapur HO'}));
 expect(office.getAllByText('Nobody set')).toHaveLength(4);
 expect(office.getByRole('button',{name:'Save this site'})).toBeDisabled();
});
it('"Try it" shows the route for the login that raises the transfer, by the rule of 28 December',async()=>{
 open();
 const list=within(await screen.findByRole('navigation',{name:'Locations'}));
 fireEvent.click(list.getByRole('button',{name:/Majri OB/}));
 const box=within(screen.getByRole('region',{name:'Try a transfer from this site'}));
 const route=()=>box.getByRole('list',{name:'Route of this transfer'}).textContent;
 expect(route()).toBe('Site HR: majri.hr, majri.hr2PM: majri.pmOffice HR: majri.officeRegional HR: viratsinghDirector: manishchadda');
 /* a Site HR of the site raises it: the Site HR step is done */
 fireEvent.change(box.getByLabelText('Raised by'),{target:{value:'majri.hr'}});
 expect(route()).toBe('Site HR ✓ majri.hr raised itPM: majri.pmOffice HR: majri.officeRegional HR: viratsinghDirector: manishchadda');
 /* the only PM raises it: refused */
 fireEvent.change(box.getByLabelText('Raised by'),{target:{value:'majri.pm'}});
 expect(box.getByRole('alert')).toHaveTextContent('You are the only approver at the PM (from location) step');
 /* a site with a step empty: cannot be submitted, naming the steps */
 fireEvent.click(list.getByRole('button',{name:/Chandrapur HO/}));
 expect(within(screen.getByRole('region',{name:'Try a transfer from this site'})).getByRole('alert')).toHaveTextContent('Set Site HR, PM, Office HR, Regional HR for Chandrapur HO');
});
it('copies a line, puts the region\'s three steps on the other sites, and shows every site in one table',async()=>{
 const posts=open();
 const list=within(await screen.findByRole('navigation',{name:'Locations'}));
 fireEvent.click(list.getByRole('button',{name:/Majri OB/}));
 fireEvent.click(screen.getByRole('button',{name:'Use Office HR, Regional HR, Director for every WCL site'}));
 expect(screen.getByRole('status')).toHaveTextContent('put on 1 other WCL site. Each still needs its Save.');
 fireEvent.click(list.getByRole('button',{name:/Sasti OB/}));
 const sasti=within(screen.getByRole('region',{name:'Transfer approvers of Sasti OB'}));
 expect(sasti.getByLabelText('Office HR of Sasti OB')).toHaveValue('majri.office');
 expect(sasti.getByLabelText('Site HR of Sasti OB')).toHaveValue('sasti.hr');
 expect(sasti.getByLabelText('Director of Sasti OB')).toHaveValue('manishchadda');
 fireEvent.click(sasti.getByRole('button',{name:'Undo changes'}));
 expect(sasti.getByLabelText('Office HR of Sasti OB')).toHaveValue('old.office');
 fireEvent.change(sasti.getByLabelText('Copy the line from another site'),{target:{value:'WCL-MAJRI'}});
 expect(sasti.getByLabelText('Site HR of Sasti OB')).toHaveValue('majri.hr, majri.hr2');
 expect(posts).toEqual([]);
 fireEvent.click(screen.getByRole('button',{name:'All sites (table)'}));
 const table=within(screen.getByRole('table',{name:'Transfer approvers by site'}));
 expect(table.getAllByRole('row')).toHaveLength(6);
 expect(table.getByRole('row',{name:/Jayant OB/})).toHaveTextContent('Jayant OBNCLjayant.hrjayant.pmncl.officevinodpinjarkarmohitchadda, manishchadda, rahulchaddaSuggested—');
 fireEvent.click(table.getByRole('button',{name:'Open Majri OB'}));
 expect(screen.getByRole('region',{name:'Transfer approvers of Majri OB'})).toBeInTheDocument();
});
it('the switch is one for all sites',async()=>{
 const posts=open();
 const on=await screen.findByRole('checkbox',{name:'Transfer routing is on'});
 fireEvent.click(on);
 await waitFor(()=>expect(posts).toEqual([{scope:'switch',enabled:false}]));
});
it('a login that is not head office reads the lines and changes nothing',async()=>{
 open(false,false);
 expect(await screen.findByRole('checkbox',{name:'Transfer routing is off'})).toBeDisabled();
 expect(screen.getByLabelText('Site HR of Jayant OB')).toBeDisabled();
 expect(screen.getByRole('button',{name:'Save this site'})).toBeDisabled();
 expect(within(screen.getByRole('region',{name:'Try a transfer from this site'})).getByRole('alert')).toHaveTextContent('Transfer routing is off');
 expect(screen.getByText(/Editing needs a head office login/)).toBeInTheDocument();
});
