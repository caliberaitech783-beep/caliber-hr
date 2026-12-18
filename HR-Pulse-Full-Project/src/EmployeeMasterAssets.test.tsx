import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import EmployeeMasterRegister from './EmployeeMasterRegister';
import {assetRows} from './EmployeeMasterAssets';

/* Employee Master › Assets (owner, 15 Dec 2026: "mujhe user ko laptop, desktop ya mobile dena hai....ye sabhi asset
   details employee master me chahiye"), rebuilt with the employee asset form (owner, 17 Dec 2026: "replace the asset tab
   in employee master with this and make smart search and smart print and all other options"). */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const sites=[{code:'WCL-MAJRI',label:'Majri OB'}];
const handover={id:'h1',on:'2026-12-10',by:'hr.user',purpose:'Daily work',condition:'Good',marks:'',accessories:[{name:'Charger (adapter)',serial:'CH-1'},{name:'Laptop bag',serial:''}],
  photos:[{id:'p1',label:'Front (lid)',name:'a.jpg',size:10}],checked:true,signed:null};
const laptop={id:'a1',tag:'LAP-0001',version:4,status:'Assigned',categoryId:'c-lap',category:'Laptop',serial:'SN-77',siteId:'s1',number:'9876',
  holder:{code:'CMLL9876',name:'Ramesh Kumar',siteCode:'WCL-MAJRI',site:'Majri OB'},name:'Laptop',makeModel:'Dell Latitude 5420',condition:'Good',
  issuedOn:'2026-12-10',issuedBy:'hr.user',expectedReturn:'',custom:{},lost:false,recoveryAmount:null,
  ident:{computerName:'CMLL-MJR-LT001',wifiMac:'3C:22:FB:9A:41:07'} as Record<string,string>,handover};
const boot={role:'HR',categories:[{id:'c-tls',name:'Tools',prefix:'TLS',data:{serialMandatory:false,fields:[]}},{id:'c-mob',name:'Mobile',prefix:'MOB',data:{serialMandatory:true,fields:[]}},
  {id:'c-lap',name:'Laptop',prefix:'LAP',data:{serialMandatory:true,fields:[]}}],lookups:[{kind:'condition',name:'New'},{kind:'condition',name:'Good'}]};
const mobile={id:'m1',tag:'MOB-0003',version:2,category_id:'c-mob',serial:'R58X21',name:'Mobile',make_model:'Samsung A15',condition:'New',
  ident:{make:'Samsung',model:'Galaxy A15'},purchase_date:'2026-12-02',purchase_cost:'27999',vendor:'Mobile World',invoice:'MW/1290',warranty:'2027-12-01'};

function stub(calls:{path:string;body?:unknown}[],{start=[laptop],kept=[] as unknown[]}={}){
  let held=start;
  const fetchMock=vi.fn(async(url:string,options?:RequestInit)=>{
    const path=url.slice(url.indexOf('/api/')+5),body=options?.body?JSON.parse(String(options.body)):undefined;calls.push({path,body});
    if(path.startsWith('asset-management/held'))return Response.json({assets:held});
    if(path.startsWith('asset-management/joining-kept'))return Response.json({kept});
    if(path.startsWith('asset-management/handover-check/')){held=held.map(a=>({...a,handover:a.handover&&{...a.handover,checked:true}}));return Response.json({ok:true,version:5});}
    if(path.startsWith('asset-management/bootstrap'))return Response.json(boot);
    if(path.startsWith('asset-management/person'))return Response.json({holder:{number:'9876',code:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB',active:true},assets:held,stock:[mobile]});
    if(path.startsWith('asset-management/ident-check'))return Response.json(path.includes('356938035643809')?{on:{tag:'MOB-0001',with:'CMLL1234 · Sita Devi'}}:{});
    if(path.startsWith('asset-management/give')){held=[...held,{...laptop,id:'m1',tag:'MOB-0003',category:'Mobile',categoryId:'c-mob',serial:'R58X21',makeModel:'Samsung Galaxy A15',ident:{imei1:'490154203237518'},handover:{...handover,id:'h2'}}];return Response.json({ok:true,id:'m1',tag:'MOB-0003'});}
    if(path.startsWith('asset-management/sheet/'))return Response.json({asset:{...held.find(a=>path.endsWith(a.id))!,site:'Majri OB'},purchase:{date:'2026-12-02',cost:27999,vendor:'',invoice:'',warranty:''},lastReturn:null,files:[],history:[]});
    if(path.startsWith('asset-management/identify'))return Response.json({assets:[{...laptop,site:'Majri OB',history:[{action:'Issue',by:'hr.user',at:'2026-12-10T05:30:00Z',to:{code:'CMLL9876',name:'Ramesh Kumar'},from:null,notes:'',condition:'Good',missing:[],recovery:null,photos:1}]}]});
    if(path.startsWith('asset-management/move/'))return Response.json({ok:true});
    return Response.json({rows:[{id:'r1',employeeId:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB'},{id:'r2',employeeId:'CMLL1234',name:'Sita Devi',site:'Majri OB'}],total:2,pageSize:50,sites,canImport:false});
  });
  vi.stubGlobal('fetch',fetchMock);
}
const jpeg=(name:string)=>new File([new Uint8Array([0xff,0xd8,0xff,0xe0,1,2,3])],name,{type:'image/jpeg'});

it('gives a mobile from stock with the asset form: identification, accessories, photos and the employee\'s check',async()=>{
  const calls:{path:string;body?:unknown}[]=[];stub(calls);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  const table=await screen.findByRole('region',{name:'Employee assets'});
  const ramesh=within(table).getByText('Ramesh Kumar').closest('tr')!;
  expect(ramesh).toHaveTextContent('LAP-0001 · Dell Latitude 5420 · SN SN-77 · since 10-12-2026');
  expect(ramesh).toHaveTextContent('sheet not signed');

  fireEvent.click(within(ramesh).getByRole('button',{name:'Assets of Ramesh Kumar'}));
  const panel=await screen.findByRole('dialog',{name:'Assets'});
  fireEvent.click(await within(panel).findByRole('button',{name:/Give an asset/}));
  const form=await screen.findByRole('form',{name:'Employee asset form'});
  expect(within(form).getByLabelText('Employee ID')).toHaveValue('CMLL9876');
  expect(await within(form).findByText('Ramesh Kumar')).toBeVisible();
  // Laptop, Desktop and Mobile come before the other kinds; the type with stock is chosen and its numbers filled in.
  const types=await within(form).findByRole('group',{name:'Asset type'});
  await waitFor(()=>expect(within(form).getByRole('button',{name:/^Mobile/})).toHaveAttribute('aria-pressed','true'));
  expect(within(types).getAllByRole('button').map(b=>b.textContent)).toEqual(['Laptop','Mobile 1','Tools']);
  expect(within(form).getByLabelText(/^Asset in stock/)).toHaveValue('m1');
  expect(within(form).getByLabelText(/^Make/)).toHaveValue('Samsung');
  expect(within(form).getByLabelText(/^Serial number/)).toHaveValue('R58X21');
  const save=within(form).getByRole('button',{name:'Save and give the asset'});
  expect(save).toBeDisabled();

  const imei=within(form).getByLabelText(/^IMEI 1/);
  fireEvent.change(imei,{target:{value:'490154203237519'}});
  expect(within(form).getByText('Not a real IMEI: check the figures')).toBeVisible();
  fireEvent.change(imei,{target:{value:'356938035643809'}});fireEvent.blur(imei);
  expect(await within(form).findByText('Already on MOB-0001 (CMLL1234 · Sita Devi)')).toBeVisible();
  fireEvent.change(imei,{target:{value:'4901 5420 3237 518'}});fireEvent.blur(imei);
  expect(await within(form).findByText('Not on any other asset')).toBeVisible();

  fireEvent.click(within(form).getByLabelText('Earphones'));
  fireEvent.change(within(form).getByLabelText('Photo: Front'),{target:{files:[jpeg('front.jpg')]}});
  fireEvent.change(within(form).getByLabelText('Photo: Back'),{target:{files:[jpeg('back.jpg')]}});
  await within(form).findByAltText('Back');
  fireEvent.click(within(form).getByLabelText(/The employee checked the asset/));
  await waitFor(()=>expect(save).toBeEnabled());
  fireEvent.click(save);

  expect(await screen.findByText(/Mobile MOB-0003 given to Ramesh Kumar \(CMLL9876\)\./)).toBeVisible();
  const give=calls.find(c=>c.path==='asset-management/give')!.body as Record<string,unknown>;
  expect(give).toMatchObject({employeeId:'CMLL9876',assetId:'m1',version:2,serial:'R58X21',condition:'New',purpose:'Daily work',checked:true,
    ident:{make:'Samsung',model:'Galaxy A15',imei1:'4901 5420 3237 518'},
    accessories:[{name:'Charger',serial:''},{name:'Cable',serial:''},{name:'Back cover',serial:''},{name:'Screen guard',serial:''},{name:'Earphones',serial:''}]});
  expect((give.photos as {label:string;data:string}[]).map(p=>[p.label,p.data])).toEqual([['Front','/9j/4AECAw=='],['Back','/9j/4AECAw==']]);
  // The identity sheet opens for the new asset.
  const sheet=await screen.findByRole('dialog',{name:'Asset identity sheet'});
  expect((await within(sheet).findAllByText('MOB-0003')).length).toBeGreaterThan(0);expect(within(sheet).getByText('Samsung Galaxy A15')).toBeVisible();
  expect(within(sheet).getByRole('img',{name:'QR of MOB-0003'})).toBeInTheDocument();
});

it('finds an asset by a part of its MAC address and marks the part found',async()=>{
  const calls:{path:string;body?:unknown}[]=[];stub(calls);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  fireEvent.click(await screen.findByRole('button',{name:'Identify an asset'}));
  fireEvent.change(await screen.findByLabelText('Identify an asset'),{target:{value:'3c22fb'}});
  const hit=await screen.findByRole('article',{name:'LAP-0001'});
  expect(within(hit).getByText('3C:22:FB',{selector:'mark'})).toBeVisible();
  expect(hit).toHaveTextContent('Held by CMLL9876 · Ramesh Kumar');
  expect(calls.some(c=>c.path==='asset-management/identify?q=3c22fb')).toBe(true);
});

it('takes back an asset and notes the accessory that did not come back',async()=>{
  const calls:{path:string;body?:unknown}[]=[];stub(calls);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  const table=await screen.findByRole('region',{name:'Employee assets'});
  fireEvent.click(within(table).getByRole('button',{name:'Assets of Ramesh Kumar'}));
  const panel=await screen.findByRole('dialog',{name:'Assets'});
  fireEvent.click(await within(panel).findByRole('button',{name:'Take back LAP-0001'}));
  const form=within(panel).getByRole('form',{name:'Take back LAP-0001'});
  fireEvent.click(within(form).getByLabelText('Laptop bag'));
  expect(within(form).getByText(/Missing: Laptop bag/)).toBeVisible();
  fireEvent.change(within(form).getByLabelText('Amount to recover (₹)'),{target:{value:'800'}});
  fireEvent.click(within(form).getByRole('button',{name:'Confirm take back'}));
  expect(await screen.findByText(/taken back from Ramesh Kumar \(CMLL9876\); missing: Laptop bag\./)).toBeVisible();
  expect(calls.find(c=>c.path==='asset-management/move/a1')!.body).toMatchObject({action:'Return',version:4,accessoriesBack:['Charger (adapter)'],recovery:'800'});
});

it('lists only the employees who hold an asset when asked',async()=>{
  stub([]);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  fireEvent.click(await screen.findByRole('button',{name:'Only those with assets (1)'}));
  const table=screen.getByRole('region',{name:'Employee assets'});
  expect(within(table).getByText('Ramesh Kumar')).toBeVisible();
  expect(within(table).queryByText('Sita Devi')).toBeNull();
  expect(screen.queryByRole('group',{name:'Employee pages'})).toBeNull();
});

it('prints every number of an asset on its Smart Print line',()=>{
  const [line]=assetRows([laptop]);
  expect(line).toMatchObject({tag:'LAP-0001',serial:'SN-77',computerName:'CMLL-MJR-LT001',mac:'3C:22:FB:9A:41:07',accessories:'Charger (adapter) (SN CH-1), Laptop bag',photos:'1',signed:'Pending',status:'With the employee'});
});

// The joining form's assets (owner, 17 Dec 2026: "whoever's asset is added in add new employee should reflect in Asset").
it('lists the assets kept for joining forms, and confirms the handover of one given at joining',async()=>{
  const calls:{path:string;body?:unknown}[]=[];
  stub(calls,{start:[{...laptop,handover:{...handover,checked:false}}],
    kept:[{id:'k1',tag:'MOB-0008',status:'Available',category:'Mobile',name:'Mobile',makeModel:'Samsung A15',serial:'R58',site:'Majri OB',code:'CMLL22530',employee:'New Joiner',formStatus:'PENDING',details:true,photos:2,accessories:['Charger (adapter)']},
      {id:'k2',tag:'LAP-0009',status:'Available',category:'Laptop',name:'Laptop',makeModel:'',serial:'',site:'Majri OB',code:'CMLL22531',employee:'Other Joiner',formStatus:'DRAFT',details:false,photos:0,accessories:[]}]});
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  const head=await screen.findByRole('button',{name:/Kept for new employees · 2/});
  expect(head).toHaveTextContent('1 without details');
  fireEvent.click(head);
  const kept=screen.getByRole('region',{name:'Assets kept for joining forms'});
  const first=within(kept).getByText('MOB-0008').closest('tr')!;
  expect(first).toHaveTextContent('New Joiner');expect(first).toHaveTextContent('CMLL22530');expect(first).toHaveTextContent('Saved · 2 photos');
  expect(within(kept).getByText('LAP-0009').closest('tr')!).toHaveTextContent('Not filled');

  const table=screen.getByRole('region',{name:'Employee assets'});
  const ramesh=within(table).getByText('Ramesh Kumar').closest('tr')!;
  expect(ramesh).toHaveTextContent('handover not confirmed');
  fireEvent.click(within(ramesh).getByRole('button',{name:'Assets of Ramesh Kumar'}));
  const panel=await screen.findByRole('dialog',{name:'Assets'});
  fireEvent.click(await within(panel).findByRole('button',{name:'Confirm handover of LAP-0001'}));
  const confirm=within(panel).getByRole('form',{name:'Confirm handover of LAP-0001'});
  const button=within(confirm).getByRole('button',{name:'Confirm handover'});
  expect(button).toBeDisabled();
  fireEvent.click(within(confirm).getByRole('checkbox'));
  fireEvent.click(button);
  expect(await screen.findByText(/The handover of LAP-0001 to Ramesh Kumar \(CMLL9876\) is confirmed/)).toBeVisible();
  expect(calls.find(c=>c.path==='asset-management/handover-check/a1')?.body).toEqual({version:4,checked:true});
  await waitFor(()=>expect(within(panel).queryByRole('button',{name:'Confirm handover of LAP-0001'})).toBeNull());
});
