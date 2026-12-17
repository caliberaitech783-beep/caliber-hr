import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {useRef} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import JoiningAssets from './JoiningAssets';

/* The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo"). */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();localStorage.clear();sessionStorage.clear();});

function Form(){const form=useRef<HTMLFormElement>(null);
  return <form ref={form} aria-label="Joining"><input name="Employee Code" defaultValue="CMLL22520" readOnly/><JoiningAssets form={form} active/></form>;}

it('offers the stock, shows the asset chosen and stops a tag not in stock',async()=>{
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  const fetchMock=vi.fn(async(url:string)=>{
    expect(url).toMatch(/asset-management\/stock\?employee=CMLL22520$/);
    return Response.json({stock:[{tag:'LAP-0004',serial:'SN-9',category:'Laptop',name:'Laptop',makeModel:'Dell Latitude 5420',condition:'New',site:'Majri OB'},
      {tag:'MOB-0002',serial:'3569',category:'Mobile',name:'Mobile',makeModel:'Samsung A15',condition:'New',site:'Majri OB'}]});
  });
  vi.stubGlobal('fetch',fetchMock);
  render(<Form/>);
  const tag=screen.getByLabelText('Asset 1 (tag)') as HTMLInputElement;
  const types=await screen.findByLabelText('Asset type 1');
  await waitFor(()=>expect([...(types as HTMLSelectElement).options].map(o=>o.text)).toEqual(['Any type','Laptop','Mobile']));
  fireEvent.input(tag,{target:{value:'lap-0004'}});
  expect(await screen.findByText('LAP-0004 · Laptop · Dell Latitude 5420 · SN SN-9 · New · Majri OB',{selector:'p'})).toBeVisible();
  expect(tag.validity.valid).toBe(true);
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
    if(/asset-management\/register$/.test(url)){posts.push(JSON.parse(String(init?.body)));return Response.json({id:'a1',tag:'LAP-0007'});}
    throw new Error('unexpected '+url);
  }));
  const form=()=>{const ref=useRef<HTMLFormElement>(null);return <form ref={ref} aria-label="Joining"><input name="Employee Code" defaultValue="CMLL22520" readOnly/><input type="hidden" name="Site" value="Nagpur Corporate Office"/><JoiningAssets form={ref} active/></form>;};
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
  await waitFor(()=>expect(tag.validity.valid).toBe(true));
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
