import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import DatIdLink from './DatIdLink';

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const ankit={registerId:'reg-ankit',code:'CMLL16242',name:'ANKIT KUMAR PATEL',site:'Gauri Pauni OB 2nd',designation:'HELPER',department:'HSD',workingHours:'12',status:'ACTIVE'};
const other={registerId:'reg-other',code:'CMPL16242',name:'SOMEONE ELSE',site:'Sasti OB',designation:'DRIVER',department:'DRIVER',workingHours:'8',status:'ACTIVE'};

function server(canRequest=true,lines=[ankit,other]){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.includes('dat/rectification/link/otp'))return Response.json({id:'11111111-2222-4333-8444-555555555555',expires:'2026-12-06T09:00:00Z',sentTo:['Mohit Chadda'],code:'CMLL16242',name:'ANKIT KUMAR PATEL'});
  if(url.includes('dat/rectification/link/verify'))return Response.json({biometricId:'16242',code:'CMLL16242',name:'ANKIT KUMAR PATEL'});
  if(url.includes('dat/rectification/link'))return Response.json({site:'Gauri Pauni OB 2nd',biometricId:'16242',key:'16242',lines,link:null,
   approval:{canRequest,officeHr:['damini'],directors:[{name:'Mohit Chadda',username:'mohitchadda'},{name:'Rahul Chadda',username:'rahulchadda'}],pending:null}});
  return Response.json({});
 }));
 return calls;
}

it("links an ID on two Employee Master lines to the chosen line with the Directors' OTP", async()=>{
 const calls=server(),linked=vi.fn(async()=>{});
 render(<DatIdLink grant={grant} site="Gauri Pauni OB 2nd" biometricId="16242" onClose={()=>{}} onLinked={linked}/>);
 const lines=await screen.findByRole('table',{name:'Employee Master lines of 16242'});
 expect(within(lines).getByText('Sasti OB')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Request link OTP'}));
 expect((await screen.findByRole('alert')).textContent).toBe('Choose the Employee Master line this ID belongs to.');
 fireEvent.click(screen.getByRole('radio',{name:'Link to CMLL16242 ANKIT KUMAR PATEL at Gauri Pauni OB 2nd'}));
 fireEvent.click(screen.getByRole('checkbox',{name:'Rahul Chadda'}));
 fireEvent.click(screen.getByRole('button',{name:'Request link OTP'}));
 const enter=await screen.findByRole('group',{name:"Enter the Directors' link OTP"});
 expect(calls.find(c=>c.url.includes('link/otp'))!.body).toEqual({site:'Gauri Pauni OB 2nd',biometricId:'16242',registerId:'reg-ankit',directors:['mohitchadda']});
 expect(enter.textContent).toContain('16242 → CMLL16242 ANKIT KUMAR PATEL');
 fireEvent.change(screen.getByRole('textbox',{name:"Directors' link OTP"}),{target:{value:'123456'}});
 fireEvent.click(screen.getByRole('button',{name:'Verify and link'}));
 await waitFor(()=>expect(linked).toHaveBeenCalledWith(expect.stringContaining('machine ID 16242 is now CMLL16242 ANKIT KUMAR PATEL at Gauri Pauni OB 2nd')));
 expect(calls.find(c=>c.url.includes('link/verify'))!.body).toEqual({site:'Gauri Pauni OB 2nd',id:'11111111-2222-4333-8444-555555555555',otp:'123456'});
});

it('a login that may not link sees the lines and who can', async()=>{
 server(false);
 render(<DatIdLink grant={grant} site="Gauri Pauni OB 2nd" biometricId="16242" onClose={()=>{}} onLinked={async()=>{}}/>);
 expect((await screen.findByRole('status')).textContent).toContain('Only the Office HR of Gauri Pauni OB 2nd (damini) or an HR administrator');
 expect(screen.queryByRole('button',{name:'Request link OTP'})).toBeNull();
 expect((screen.getAllByRole('radio')[0] as HTMLInputElement).disabled).toBe(true);
});

it('Cancel this request stops the waiting OTP and takes the OTP box away', async()=>{
 const calls=server();
 render(<DatIdLink grant={grant} site="Gauri Pauni OB 2nd" biometricId="16242" onClose={()=>{}} onLinked={async()=>{}}/>);
 await screen.findByRole('table',{name:'Employee Master lines of 16242'});
 fireEvent.click(screen.getByRole('radio',{name:'Link to CMLL16242 ANKIT KUMAR PATEL at Gauri Pauni OB 2nd'}));
 fireEvent.click(screen.getByRole('button',{name:'Request link OTP'}));
 await screen.findByRole('group',{name:"Enter the Directors' link OTP"});
 fireEvent.click(screen.getByRole('button',{name:'Cancel this request'}));
 await waitFor(()=>expect(screen.queryByRole('group',{name:"Enter the Directors' link OTP"})).toBeNull());
 expect(calls.find(c=>c.url.includes('dat/rectification/cancel'))!.body).toEqual({site:'Gauri Pauni OB 2nd',id:'11111111-2222-4333-8444-555555555555'});
 expect(screen.getByRole('button',{name:'Request link OTP'})).toBeTruthy();
});

it.each([
 {lines:[],message:/No Employee Master record matches/},
 {lines:[ankit],message:/No link OTP is needed/},
])('does not offer a link request when the ID no longer has multiple matches',async({lines,message})=>{
 const calls=server(true,lines);
 render(<DatIdLink grant={grant} site="Gauri Pauni OB 2nd" biometricId="16242" onClose={()=>{}} onLinked={async()=>{}}/>);
 expect(await screen.findByText(message)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Request link OTP'})).toBeNull();
 expect(screen.queryByRole('table')).toBeNull();
 expect(calls).toHaveLength(1);
});
