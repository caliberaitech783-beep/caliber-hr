import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {useRef} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import JoiningAssets from './JoiningAssets';

// Photos are made smaller in a canvas, which the test browser does not have.
vi.mock('./assetForm',async(original)=>({...(await original<typeof import('./assetForm')>()),
  shrinkPhoto:async(file:File)=>({name:file.name,data:'AAAA',preview:'data:image/jpeg;base64,AAAA',size:3})}));

/* The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo"). */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();localStorage.clear();sessionStorage.clear();});

function Form(){const form=useRef<HTMLFormElement>(null);
  return <form ref={form} aria-label="Joining"><input name="Employee Code" defaultValue="CMLL22520" readOnly/><JoiningAssets form={form} active/></form>;}

it('offers the stock, shows the asset chosen and stops a tag not in stock',async()=>{
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  const fetchMock=vi.fn(async(url:string)=>{
    expect(url).toMatch(/asset-management\/stock\?employee=CMLL22520$/);
    return Response.json({stock:[{id:'a4',version:2,tag:'LAP-0004',serial:'SN-9',category:'Laptop',name:'Laptop',makeModel:'Dell Latitude 5420',condition:'New',site:'Majri OB',
        details:{code:'CMLL22520',name:'',savedOn:'',savedBy:'hr',purpose:'Daily work',condition:'New',marks:'',accessories:[{name:'Laptop bag',serial:''}],photos:[{id:'p1',label:'Front',name:'a.jpg',size:3},{id:'p2',label:'Back',name:'b.jpg',size:3}]}},
      {id:'m2',version:1,tag:'MOB-0002',serial:'3569',category:'Mobile',name:'Mobile',makeModel:'Samsung A15',condition:'New',site:'Majri OB',details:null}]});
  });
  vi.stubGlobal('fetch',fetchMock);
  render(<Form/>);
  const tag=screen.getByLabelText('Asset 1 (tag)') as HTMLInputElement;
  const types=await screen.findByLabelText('Asset type 1');
  await waitFor(()=>expect([...(types as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Any type','Laptop','Mobile']));
  fireEvent.input(tag,{target:{value:'lap-0004'}});
  expect(await screen.findByText('LAP-0004 · Laptop · Dell Latitude 5420 · SN SN-9 · New · Majri OB',{selector:'p'})).toBeVisible();
  expect(tag.validity.valid).toBe(true);
  expect(screen.getByText('Details saved: 1 accessory, 2 photos, New')).toBeVisible();
  // An asset whose details are not saved stops Save & Continue.
  const third=screen.getByLabelText('Asset 3 (tag)') as HTMLInputElement;
  fireEvent.input(third,{target:{value:'MOB-0002'}});
  await waitFor(()=>expect(third.validationMessage).toBe('Fill and save the details of MOB-0002: press Asset details on line 3.'));
  fireEvent.input(third,{target:{value:''}});
  const second=screen.getByLabelText('Asset 2 (tag)') as HTMLInputElement;
  fireEvent.input(second,{target:{value:'LAP-0004'}});
  await waitFor(()=>expect(second.validationMessage).toBe('This asset is already on another line.'));
  fireEvent.input(second,{target:{value:'XYZ-1'}});
  await waitFor(()=>expect(second.validationMessage).toBe('This asset is not in stock: choose one from the list.'));
  expect(screen.getByText('Not in stock',{selector:'p'})).toBeVisible();
  // The tags and remarks are saved with the form by name.
  expect(new FormData(screen.getByRole('form',{name:'Joining'}) as HTMLFormElement).get('Asset 1')).toBe('lap-0004');
});

it('enters a new asset when nothing is in stock and chooses it on the line (owner, 17 Dec 2026)',async()=>{
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  const posts:any[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    if(/asset-management\/stock/.test(url))return Response.json({stock:[]});
    if(/asset-management\/bootstrap$/.test(url))return Response.json({role:'HR',categories:[{id:'c-lap',name:'Laptop',data:{serialMandatory:true}},{id:'c-mob',name:'Mobile',data:{}}],
      locations:[{id:'s-ngp',code:'CMLL-CO',name:'Nagpur Corporate Office'},{id:'s-maj',code:'WCL-MAJRI',name:'Majri OB'}],lookups:[{kind:'condition',name:'Good'},{kind:'condition',name:'New'}]});
    if(/asset-management\/register$/.test(url)){posts.push(JSON.parse(String(init?.body)));return Response.json({id:'11111111-1111-1111-1111-111111111111',tag:'LAP-0007'});}
    if(/asset-management\/joining-details\/11111111-1111-1111-1111-111111111111$/.test(url)){const body=JSON.parse(String(init?.body));posts.push(body);
      return Response.json({ok:true,version:2,details:{code:'CMLL22520',name:'New Joiner',savedOn:'',savedBy:'hr',purpose:body.purpose,condition:body.condition,marks:'',accessories:body.accessories,photos:[{id:'p1',label:'Front',name:'a.jpg',size:3},{id:'p2',label:'Back',name:'b.jpg',size:3}]}});}
    if(/ident-check/.test(url))return Response.json({});
    throw new Error('unexpected '+url);
  }));
  const form=()=>{const ref=useRef<HTMLFormElement>(null);return <form ref={ref} aria-label="Joining"><input name="Employee Code" defaultValue="CMLL22520" readOnly/><input name="Full Name *" defaultValue="New Joiner" readOnly/><input type="hidden" name="Site" value="Nagpur Corporate Office"/><JoiningAssets form={ref} active/></form>;};
  const Form2=form;render(<Form2/>);
  expect(await screen.findByText(/No asset is in stock at your sites/)).toBeVisible();
  fireEvent.click(screen.getAllByRole('button',{name:'New asset'})[0]);
  const panel=await screen.findByRole('group',{name:'New asset for line 1'});
  // The form's site is chosen by itself; the laptop needs its serial.
  await waitFor(()=>expect((within(panel).getByLabelText('Site *') as HTMLSelectElement).value).toBe('s-ngp'));
  fireEvent.change(within(panel).getByLabelText('Make / model'),{target:{value:'Dell Latitude 5420'}});
  fireEvent.change(within(panel).getByLabelText('Cost (₹) *'),{target:{value:'52000'}});
  fireEvent.click(within(panel).getByRole('button',{name:'Add to stock and choose'}));
  expect(await within(panel).findByRole('alert')).toHaveTextContent('Enter the serial number.');
  expect(posts).toHaveLength(0);
  fireEvent.change(within(panel).getByLabelText('Serial number *'),{target:{value:'5CD123XYZ'}});
  fireEvent.click(within(panel).getByRole('button',{name:'Add to stock and choose'}));
  expect(await screen.findByRole('status')).toHaveTextContent('LAP-0007 (Laptop · Dell Latitude 5420) is in stock at Nagpur Corporate Office and chosen on line 1.');
  expect(posts[0]).toMatchObject({categoryId:'c-lap',siteId:'s-ngp',name:'Dell Latitude 5420',makeModel:'Dell Latitude 5420',serial:'5CD123XYZ',condition:'New',purchaseCost:'52000'});
  const tag=screen.getByLabelText('Asset 1 (tag)') as HTMLInputElement;
  expect(tag.value).toBe('LAP-0007');
  // Its full asset form opens; the line waits until its details are saved.
  const details=await screen.findByRole('group',{name:'Details of LAP-0007'});
  await waitFor(()=>expect(tag.validationMessage).toBe('Fill and save the details of LAP-0007: press Asset details on line 1.'));
  const save=within(details).getByRole('button',{name:'Save the asset’s details'});
  expect(save).toBeDisabled();
  fireEvent.change(within(details).getByRole('textbox',{name:/^Make/}),{target:{value:'Dell'}});
  fireEvent.change(within(details).getByRole('textbox',{name:/^Model/}),{target:{value:'Latitude 5420'}});
  fireEvent.change(within(details).getByRole('textbox',{name:/^Computer name/}),{target:{value:'CMLL-NGP-07'}});
  fireEvent.change(within(details).getByRole('textbox',{name:/^Wi.Fi MAC/}),{target:{value:'3C:22:FB:9A:41:07'}});
  const photoInputs=within(details).getAllByLabelText(/^Photo: /);
  fireEvent.change(photoInputs[0],{target:{files:[new File(['x'],'a.jpg',{type:'image/jpeg'})]}});
  await waitFor(()=>expect(within(details).getAllByLabelText(/^Photo: /)).toHaveLength(3));
  fireEvent.change(within(details).getAllByLabelText(/^Photo: /)[0],{target:{files:[new File(['y'],'b.jpg',{type:'image/jpeg'})]}});
  await waitFor(()=>expect(save).toBeEnabled());
  fireEvent.click(save);
  expect(await screen.findByRole('status')).toHaveTextContent('The details of LAP-0007 are saved.');
  expect(posts[1]).toMatchObject({version:1,employee:'CMLL22520',name:'New Joiner',serial:'5CD123XYZ',condition:'New',purpose:'Daily work',
    ident:{make:'Dell',model:'Latitude 5420',computerName:'CMLL-NGP-07',wifiMac:'3C:22:FB:9A:41:07'}});
  expect(posts[1].photos).toHaveLength(2);
  await waitFor(()=>expect(tag.validity.valid).toBe(true));
  expect(screen.getByText(/^Details saved: /)).toBeVisible();
  expect(screen.getByText(/LAP-0007 · Laptop · Dell Latitude 5420 · SN 5CD123XYZ · New · Nagpur Corporate Office/,{selector:'p'})).toBeVisible();
  // The new asset's boxes have no name, so only the tag is saved with the joining form.
  expect(new FormData(screen.getByRole('form',{name:'Joining'}) as HTMLFormElement).get('Asset 1')).toBe('LAP-0007');
});

it('does not offer a new asset to a login whose asset role gives from stock only',async()=>{
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>/stock/.test(url)?Response.json({stock:[]}):Response.json({role:'Manager',categories:[{id:'c',name:'Laptop',data:{}}],locations:[],lookups:[]})));
  render(<Form/>);
  fireEvent.click((await screen.findAllByRole('button',{name:'New asset'}))[0]);
  expect(await screen.findByText(/Your asset role gives from stock only/)).toBeVisible();
  expect(screen.queryByRole('button',{name:'Add to stock and choose'})).toBeNull();
  expect(screen.queryAllByRole('button',{name:'New asset'})).toHaveLength(0);
});
