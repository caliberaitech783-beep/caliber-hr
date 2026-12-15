import {fireEvent,render,screen,waitFor} from '@testing-library/react';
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
