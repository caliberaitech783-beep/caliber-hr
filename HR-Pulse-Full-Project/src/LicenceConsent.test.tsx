import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {ConsentCell,type Consent} from './LicenceConsent';

/* The signed licence check consent of a driver already in Employee Master (owner, 23 Dec 2026). The people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const png=()=>new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3])],'consent.png',{type:'image/png'});
function cell(consent?:Consent){
  const saved=vi.fn();
  render(<table><tbody><tr><ConsentCell grant={grant} person="p1" name="RAMESH YADAV" consent={consent} onSaved={saved}/></tr></tbody></table>);
  return saved;
}

it('a driver with no consent uploads the signed form with the date signed',async()=>{
  const calls:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{const body=JSON.parse(String(init?.body||'{}'));calls.push(body);
    return Response.json({person:'p1',consent:{source:'UPLOAD',signed:body.signed,signedLabel:'20-12-2026',by:'Sasti HR',at:'2026-12-23T06:00:00Z'}});}));
  const saved=cell();
  expect(screen.getByText('Not on record')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Upload the licence check consent of RAMESH YADAV'}));
  const box=screen.getByRole('dialog',{name:'Licence check consent of RAMESH YADAV'});
  fireEvent.click(within(box).getByRole('button',{name:'Save consent'}));
  expect(within(box).getByRole('alert').textContent).toMatch(/Add the signed consent form/);
  expect(calls).toHaveLength(0);
  fireEvent.change(within(box).getByLabelText('Date signed'),{target:{value:'2026-12-20'}});
  fireEvent.change(within(box).getByLabelText('Signed consent form'),{target:{files:[png()]}});
  await within(box).findByText(/consent\.png · 1 KB/);
  fireEvent.click(within(box).getByRole('button',{name:'Save consent'}));
  await waitFor(()=>expect(saved).toHaveBeenCalled());
  expect(calls[0]).toMatchObject({action:'consent',person:'p1',signed:'2026-12-20',file:{name:'consent.png',data:'iVBORw0KGgoBAgM='}});
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('a consent on record shows its date, opens the file, and one from the joining form is not replaced here',()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})));
  cell({source:'UPLOAD',signed:'2026-12-20',signedLabel:'20-12-2026',by:'Sasti HR',at:''});
  expect(screen.getByText(/Signed 20-12-2026/)).toBeTruthy();
  expect(screen.getByRole('button',{name:'View'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Replace the licence check consent of RAMESH YADAV'})).toBeTruthy();
});

it('a consent uploaded with the joining form is shown, with no upload here',()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})));
  cell({source:'JOINING',signed:'',signedLabel:'',by:'',at:''});
  expect(screen.getByText('With the joining form')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Upload|Replace/})).toBeNull();
});
