import {render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import LicenceWarning from './LicenceWarning';

beforeEach(()=>sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile:{actor:'site.hr'}})));
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();});
const answer=(body:unknown)=>vi.stubGlobal('fetch',vi.fn(async()=>Response.json(body)));

it('warns when the joining takes the site over its licensed workers, and says it can still be submitted',async()=>{
  answer({known:true,site:'Jayant OB',active:2000,over:true,ended:false,licence:{number:'CLRA/NCL/22/118',workers:2000,validTo:'2027-01-20'}});
  render(<LicenceWarning site="Jayant OB"/>);
  const note=await screen.findByRole('status');
  expect(note).toHaveTextContent('Jayant OB has 2,000 active workers and its licence CLRA/NCL/22/118 allows 2,000; this joining makes 2,001.');
  expect(note).toHaveTextContent('The joining can still be submitted');
  expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('compliance/licence?site=Jayant%20OB');
});

it('warns when the licence has ended',async()=>{
  answer({known:true,site:'Majri OC',active:10,over:false,ended:true,licence:{number:'CLRA/2',workers:500,validTo:'2026-12-01'}});
  render(<LicenceWarning site="Majri OC"/>);
  expect(await screen.findByRole('status')).toHaveTextContent('The licence CLRA/2 ended on 01-12-2026.');
});

it('says nothing within the licence, with no licence saved, or when the check fails',async()=>{
  for(const body of [{known:true,site:'A',active:10,over:false,ended:false,licence:{number:'L',workers:500,validTo:'2027-12-01'}},{known:true,site:'A',licence:null},{known:false}]){
    answer(body);const {unmount}=render(<LicenceWarning site="A"/>);
    await waitFor(()=>expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();unmount();
  }
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('{"error":"down"}',{status:500})));
  render(<LicenceWarning site="A"/>);
  await waitFor(()=>expect(fetch).toHaveBeenCalled());
  expect(screen.queryByRole('status')).toBeNull();
});
