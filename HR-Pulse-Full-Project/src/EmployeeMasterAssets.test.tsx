import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import EmployeeMasterRegister from './EmployeeMasterRegister';

/* Employee Master › Assets (owner, 15 Dec 2026: "mujhe user ko laptop, desktop ya mobile dena hai....ye sabhi asset
   details employee master me chahiye"). */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const sites=[{code:'WCL-MAJRI',label:'Majri OB'}];
const laptop={id:'a1',tag:'LAP-0001',version:4,status:'Assigned',categoryId:'c-lap',category:'Laptop',serial:'SN-77',siteId:'s1',number:'9876',
  holder:{code:'CMLL9876',name:'Ramesh Kumar',siteCode:'WCL-MAJRI',site:'Majri OB'},name:'Laptop',makeModel:'Dell Latitude 5420',condition:'Good',
  issuedOn:'2026-12-10',issuedBy:'hr.user',expectedReturn:'',custom:{},lost:false,recoveryAmount:null};
const boot={role:'HR',categories:[{id:'c-tls',name:'Tools',prefix:'TLS',data:{serialMandatory:false,fields:[]}},{id:'c-mob',name:'Mobile',prefix:'MOB',data:{serialMandatory:true,fields:[]}},
  {id:'c-lap',name:'Laptop',prefix:'LAP',data:{serialMandatory:true,fields:[]}}],lookups:[{kind:'condition',name:'New'},{kind:'condition',name:'Good'}]};

function stub(given:unknown[]){
  let held=[laptop];
  const fetchMock=vi.fn(async(url:string,options?:RequestInit)=>{
    if(url.includes('asset-management/held'))return Response.json({assets:held});
    if(url.includes('asset-management/bootstrap'))return Response.json(boot);
    if(url.includes('asset-management/person'))return Response.json({holder:{number:'9876',code:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB',active:true},
      assets:held,stock:[{id:'m1',tag:'MOB-0003',version:2,category_id:'c-mob',serial:'IMEI-1',name:'Mobile',make_model:'Samsung A15',condition:'New'}]});
    if(url.includes('asset-management/give')){const body=JSON.parse(String(options?.body));given.push(body);
      held=[...held,{...laptop,id:'m1',tag:'MOB-0003',category:'Mobile',categoryId:'c-mob',serial:'IMEI-1',makeModel:'Samsung A15'}];return Response.json({ok:true,tag:'MOB-0003'});}
    return Response.json({rows:[{id:'r1',employeeId:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB'},{id:'r2',employeeId:'CMLL1234',name:'Sita Devi',site:'Majri OB'}],total:2,pageSize:50,sites,canImport:false});
  });
  vi.stubGlobal('fetch',fetchMock);
}

it('shows each employee\'s laptop, desktop and mobile on the Assets section and gives a mobile from stock',async()=>{
  const given:unknown[]=[];stub(given);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  const table=await screen.findByRole('region',{name:'Employee assets'});
  const ramesh=within(table).getByText('Ramesh Kumar').closest('tr')!;
  expect(ramesh).toHaveTextContent('LAP-0001 · Dell Latitude 5420 · SN SN-77 · since 10-12-2026');
  expect(within(table).getByText('Sita Devi').closest('tr')).not.toHaveTextContent('LAP-');

  fireEvent.click(within(ramesh).getByRole('button',{name:'Assets of Ramesh Kumar'}));
  const panel=await screen.findByRole('dialog',{name:'Assets'});
  expect(await within(panel).findByText('Dell Latitude 5420')).toBeVisible();
  fireEvent.click(within(panel).getByRole('button',{name:/Give an asset/}));
  const form=within(panel).getByRole('form',{name:'Give an asset'});
  // Laptop, Desktop and Mobile come before the other kinds.
  const type=within(form).getByLabelText('Asset type') as HTMLSelectElement;
  expect([...type.options].map(o=>o.text)).toEqual(['Laptop','Mobile','Tools']);
  fireEvent.change(type,{target:{value:'c-mob'}});
  fireEvent.change(within(form).getByLabelText('Asset in stock'),{target:{value:'m1'}});
  fireEvent.click(within(form).getByRole('button',{name:'Give mobile'}));
  expect(await screen.findByText('Mobile MOB-0003 given to Ramesh Kumar (CMLL9876).')).toBeVisible();
  expect(given).toEqual([{employeeId:'CMLL9876',assetId:'m1',version:2,expectedReturn:'',notes:''}]);
  await waitFor(()=>expect(within(screen.getByRole('region',{name:'Employee assets'})).getByText('Ramesh Kumar').closest('tr')).toHaveTextContent('MOB-0003 · Samsung A15 · IMEI / SN IMEI-1'));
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
