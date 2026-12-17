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

it('gives several assets at once with Add another asset, from stock and new, in one request',async()=>{
  const given:unknown[]=[];stub(given);
  vi.mocked(fetch).mockImplementation(async(url:RequestInfo|URL,options?:RequestInit)=>{const u=String(url);
    if(u.includes('asset-management/held'))return Response.json({assets:[laptop]});
    if(u.includes('asset-management/bootstrap'))return Response.json(boot);
    if(u.includes('asset-management/person'))return Response.json({holder:{number:'9876',code:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB',active:true},assets:[laptop],
      stock:[{id:'m1',tag:'MOB-0003',version:2,category_id:'c-mob',serial:'IMEI-1',name:'Mobile',make_model:'Samsung A15',condition:'New'},
        {id:'m2',tag:'MOB-0004',version:5,category_id:'c-mob',serial:'IMEI-2',name:'Mobile',make_model:'Redmi 13',condition:'New'}]});
    if(u.includes('asset-management/give')){given.push(JSON.parse(String(options?.body)));return Response.json({ok:true,tag:'MOB-0003',given:[{tag:'MOB-0003'},{tag:'MOB-0004'},{tag:'TLS-0001'}]});}
    return Response.json({rows:[{id:'r1',employeeId:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB'}],total:1,pageSize:50,sites,canImport:false});});
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  fireEvent.click(await screen.findByRole('button',{name:'Assets of Ramesh Kumar'}));
  const panel=await screen.findByRole('dialog',{name:'Assets'});
  fireEvent.click(await within(panel).findByRole('button',{name:/Give an asset/}));
  const form=within(panel).getByRole('form',{name:'Give an asset'});
  const line=(n:number)=>within(form).getByRole('group',{name:`Asset ${n}`});
  fireEvent.change(within(line(1)).getByLabelText('Asset type'),{target:{value:'c-mob'}});
  fireEvent.change(within(line(1)).getByLabelText('Asset in stock'),{target:{value:'m1'}});
  fireEvent.click(within(form).getByRole('button',{name:/Add another asset/}));
  fireEvent.change(within(line(2)).getByLabelText('Asset type'),{target:{value:'c-mob'}});
  // A mobile chosen on line 1 is not offered again on line 2.
  expect([...(within(line(2)).getByLabelText('Asset in stock') as HTMLSelectElement).options].map(o=>o.value)).toEqual(['','m2']);
  fireEvent.change(within(line(2)).getByLabelText('Asset in stock'),{target:{value:'m2'}});
  fireEvent.click(within(form).getByRole('button',{name:/Add another asset/}));
  fireEvent.change(within(line(3)).getByLabelText('Asset type'),{target:{value:'c-tls'}});
  fireEvent.click(within(line(3)).getByRole('button',{name:'New asset'}));
  fireEvent.change(within(line(3)).getByLabelText('Purchase cost (₹)'),{target:{value:'450'}});
  fireEvent.click(within(form).getByRole('button',{name:/Add another asset/}));
  fireEvent.click(within(line(4)).getByRole('button',{name:'Remove asset 4'}));
  fireEvent.click(within(form).getByRole('button',{name:'Give 3 assets'}));
  expect(await screen.findByText('3 assets (MOB-0003, MOB-0004, TLS-0001) given to Ramesh Kumar (CMLL9876).')).toBeVisible();
  expect(given).toHaveLength(1);
  const body=given[0] as {employeeId:string;items:{assetId?:string;version?:number;asset?:{categoryId:string;purchaseCost:string}}[]};
  expect(body.employeeId).toBe('CMLL9876');
  expect(body.items.slice(0,2)).toEqual([{assetId:'m1',version:2},{assetId:'m2',version:5}]);
  expect(body.items[2].asset).toMatchObject({categoryId:'c-tls',purchaseCost:'450',name:'Tools'});
});

it('lists only the employees who hold an asset when asked'
,async()=>{
  stub([]);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  fireEvent.click(await screen.findByRole('button',{name:'Only those with assets (1)'}));
  const table=screen.getByRole('region',{name:'Employee assets'});
  expect(within(table).getByText('Ramesh Kumar')).toBeVisible();
  expect(within(table).queryByText('Sita Devi')).toBeNull();
  expect(screen.queryByRole('group',{name:'Employee pages'})).toBeNull();
});

/* Smart search and filters (owner, 17 Dec 2026: "here i need the search option and filter option to smart serach and
   smart print"). */
const phone={...laptop,designation:'Driver',id:'m9',tag:'MOB-0009',category:'Mobile',categoryId:'c-mob',serial:'IMEI-55',makeModel:'Samsung A15',condition:'New',
  number:'1234',holder:{code:'CMLL1234',name:'Sita Devi',siteCode:'WCL-MAJRI',site:'Majri OB'},issuedOn:'2026-12-14',lost:true,recoveryAmount:500};
function stubTwo(){
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if(url.includes('asset-management/held'))return Response.json({assets:[{...laptop,designation:'Supervisor',holder:{...laptop.holder,site:'Sasti OB',siteCode:'WCL-SASTI'}},phone]});
    return Response.json({rows:[{id:'r1',employeeId:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB'},{id:'r2',employeeId:'CMLL1234',name:'Sita Devi',site:'Majri OB'}],total:2,pageSize:50,sites,canImport:false});
  }));
}

it('finds assets by any words, an employee ID written another way, and by type, status and issue date',async()=>{
  stubTwo();
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Assets$/}));
  const bar=await screen.findByRole('search',{name:'Search and filter assets'});
  const rows=()=>within(screen.getByRole('region',{name:'Employee assets'})).getAllByRole('row').slice(1).map(r=>r.textContent);
  await waitFor(()=>expect(within(bar).getByLabelText('Asset type')).toHaveTextContent('Mobile (1)'));

  // Words in any order, across fields.
  fireEvent.change(within(bar).getByLabelText('Search assets'),{target:{value:'samsung imei-55'}});
  expect(screen.getByRole('button',{name:/Only those with assets/})).toHaveAttribute('aria-pressed','true');
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('Sita Devi');
  expect(screen.getByText(/assets? with/)).toHaveTextContent('1 asset with 1 employee');
  // CMPL 9876 is CMLL9876.
  fireEvent.change(within(bar).getByLabelText('Search assets'),{target:{value:'CMPL09876'}});
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('Ramesh Kumar');
  fireEvent.change(within(bar).getByLabelText('Search assets'),{target:{value:''}});

  fireEvent.change(within(bar).getByLabelText('Status'),{target:{value:'lost'}});
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('MOB-0009');
  fireEvent.change(within(bar).getByLabelText('Status'),{target:{value:''}});
  fireEvent.change(within(bar).getByLabelText('Asset type'),{target:{value:'Laptop'}});
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('LAP-0001');
  fireEvent.change(within(bar).getByLabelText('Asset type'),{target:{value:''}});
  fireEvent.change(within(bar).getByLabelText('Issued from'),{target:{value:'2026-12-12'}});
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('Sita Devi');

  fireEvent.change(within(bar).getByLabelText('Issued from'),{target:{value:''}});

  // Site wise and designation wise (owner, 17 Dec 2026).
  expect(within(bar).getByLabelText('Site')).toHaveTextContent('Sasti OB (1)');
  fireEvent.change(within(bar).getByLabelText('Site'),{target:{value:'Sasti OB'}});
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('Ramesh Kumar');
  fireEvent.change(within(bar).getByLabelText('Site'),{target:{value:''}});
  fireEvent.change(within(bar).getByLabelText('Designation'),{target:{value:'Driver'}});
  expect(rows()).toHaveLength(1);expect(rows()[0]).toContain('Sita Devi');
  expect(screen.getByText(/assets? with/)).toHaveTextContent('Driver');
  fireEvent.change(within(bar).getByLabelText('Search assets'),{target:{value:'supervisor'}});
  expect(screen.getByText('No asset matches the search and filters.')).toBeVisible();

  fireEvent.click(within(bar).getByRole('button',{name:/Clear filters/}));
  expect(rows()).toHaveLength(2);

  // All employees takes the filters away.
  fireEvent.change(within(bar).getByLabelText('Condition'),{target:{value:'Good'}});
  expect(rows()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button',{name:'All employees'}));
  expect((within(bar).getByLabelText('Condition') as HTMLSelectElement).value).toBe('');
  expect(rows()).toHaveLength(2);
});
