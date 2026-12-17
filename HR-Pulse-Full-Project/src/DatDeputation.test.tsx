import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import DatDeputation from './DatDeputation';

/* Working at another site (owner, 8 Dec 2026): saved and ended only with the OTP of the home site's PM. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const ID='11111111-2222-4333-8444-555555555555';

function server({canRequest=true,pms=[{username:'ranjitdas',connected:true}]}={}){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 let pending:unknown[]=[],entries:unknown[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.includes('/lookups'))return Response.json([{kind:'sites',name:'Dudhichua OB East'},{kind:'sites',name:'Jayant OB'}]);
  if(url.includes('dat/deputation/employee'))return Response.json({registerId:'reg-ram',code:'CMLL12345',name:'RAM KUMAR',designation:'HELPER',department:'HSD'});
  if(url.includes('dat/deputation/check'))return Response.json({workSite:'Jayant OB',machineId:'738',lines:[{code:'CMLL0738',name:'SITA JAYANT',site:'Jayant OB'}],punches:4});
  if(url.includes('dat/deputation/otp')){pending=[{id:ID,kind:'add',code:'CMLL12345',name:'RAM KUMAR',workSite:'Jayant OB',machineId:'738',from:'2026-12-03',to:'2026-12-10',sentTo:['ranjitdas'],requestedBy:'Damini',expires:'2026-12-08T09:00:00Z'}];return Response.json({id:ID});}
  if(url.includes('dat/deputation/verify')){
   if(body?.otp!=='123456')return Response.json({error:'Wrong OTP (4 attempts left).'},{status:400});
   pending=[];entries=[{id:'e1',code:'CMLL12345',name:'RAM KUMAR',homeSite:'Dudhichua OB East',workSite:'Jayant OB',machineId:'738',from:'2026-12-03',to:'2026-12-10',reason:'Drilling work',status:'ACTIVE',addedBy:'damini (PM\'s OTP)',endedBy:'',endReason:''}];
   return Response.json({kind:'add',code:'CMLL12345',name:'RAM KUMAR',workSite:'Jayant OB',from:'2026-12-03',to:'2026-12-10'});
  }
  if(url.includes('dat/deputation'))return Response.json({site:'Dudhichua OB East',today:'2026-12-08',entries,machineSites:['Jayant OB'],
   approval:{canRequest,officeHr:['damini'],pms,pending}});
  return Response.json({});
 }));
 return calls;
}

it("adds an entry: find the employee, check the machine ID, then the PM's OTP saves it", async()=>{
 const calls=server();
 render(<DatDeputation grant={grant}/>);
 fireEvent.change(await screen.findByRole('combobox',{name:'His own site'}),{target:{value:'Dudhichua OB East'}});
 const form=await screen.findByRole('group',{name:'Add working at another site'});
 fireEvent.change(within(form).getByRole('textbox',{name:'Employee ID'}),{target:{value:'CMLL12345'}});
 fireEvent.click(within(form).getByRole('button',{name:'Find'}));
 expect((await screen.findByLabelText('Employee found')).textContent).toBe('CMLL12345 RAM KUMAR · HELPER');
 fireEvent.change(within(form).getByRole('combobox',{name:'Working at'}),{target:{value:'Jayant OB'}});
 fireEvent.change(within(form).getByRole('textbox',{name:'Machine user ID there'}),{target:{value:'738'}});
 fireEvent.change(within(form).getByLabelText('From date'),{target:{value:'2026-12-03'}});
 fireEvent.change(within(form).getByLabelText('To date'),{target:{value:'2026-12-10'}});
 fireEvent.click(within(form).getByRole('button',{name:'Check machine ID'}));
 expect((await screen.findByLabelText('Machine ID check')).textContent).toContain('it is CMLL0738 SITA JAYANT (Jayant OB): on these dates those punches will count for CMLL12345 RAM KUMAR');
 fireEvent.change(within(form).getByRole('textbox',{name:'Reason'}),{target:{value:'Drilling work'}});
 expect(within(form).getByText('OTP goes to the PM of Dudhichua OB East: ranjitdas')).toBeTruthy();
 fireEvent.click(within(form).getByRole('button',{name:'Request OTP'}));
 const enter=await screen.findByRole('group',{name:"Enter the PM's OTP for CMLL12345"});
 expect(calls.find(c=>c.url.includes('deputation/otp'))!.body).toEqual({site:'Dudhichua OB East',employeeId:'CMLL12345',workSite:'Jayant OB',machineId:'738',from:'2026-12-03',to:'2026-12-10',reason:'Drilling work'});
 const box=within(enter).getByRole('textbox',{name:"PM's OTP for CMLL12345"}) as HTMLInputElement;
 expect(box.getAttribute('autocomplete')).toBe('off');
 fireEvent.change(box,{target:{value:'000000'}});
 fireEvent.click(within(enter).getByRole('button',{name:'Verify and save'}));
 expect((await screen.findByRole('alert')).textContent).toBe('Wrong OTP (4 attempts left).');
 expect(box.value,'a refused OTP is emptied from the box').toBe('');
 fireEvent.change(box,{target:{value:'123456'}});
 fireEvent.click(within(enter).getByRole('button',{name:'Verify and save'}));
 await waitFor(()=>expect(screen.getByRole('status',{name:''}).textContent).toContain('Saved: CMLL12345 RAM KUMAR works at Jayant OB from 03-12-2026 to 10-12-2026'));
 const table=screen.getByRole('table',{name:'Working at another site · Dudhichua OB East'});
 expect(within(table).getByText('In force')).toBeTruthy();
 expect(within(table).getByRole('button',{name:'End early'})).toBeTruthy();
});

it('a site whose PM is not set, or not on the bot, says so and sends nothing', async()=>{
 for(const [pms,words] of [[[],'not set. Set the Project Manager in Approval Master › Hierarchy'],[[{username:'ranjitdas',connected:false}],'ranjitdas (not on CMLLHRBOT)']] as const){
  server({pms:[...pms]});
  const {unmount}=render(<DatDeputation grant={grant}/>);
  fireEvent.change(await screen.findByRole('combobox',{name:'His own site'}),{target:{value:'Dudhichua OB East'}});
  const form=await screen.findByRole('group',{name:'Add working at another site'});
  expect(form.textContent).toContain(words);
  expect((within(form).getByRole('button',{name:'Request OTP'}) as HTMLButtonElement).disabled).toBe(true);
  unmount();
 }
});

it('a login that is not the Office HR sees the entries and who may add them', async()=>{
 server({canRequest:false});
 render(<DatDeputation grant={grant}/>);
 fireEvent.change(await screen.findByRole('combobox',{name:'His own site'}),{target:{value:'Dudhichua OB East'}});
 expect((await screen.findByText(/Only the Office HR of Dudhichua OB East \(damini\)/)).textContent).toContain('or an HR administrator');
 expect(screen.queryByRole('group',{name:'Add working at another site'})).toBeNull();
});

/* Owner, 17 Dec 2026, on CMLL12752 (Diesel Bowser Driver, on trip cards): "Yes, make it optional". */
it('a driver may leave the machine user ID blank: the entry then moves only his trip cards', async()=>{
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 let pending:unknown[]=[],entries:unknown[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.includes('/lookups'))return Response.json([{kind:'sites',name:'Dudhichua OB West'},{kind:'sites',name:'Dudhichua OB East'}]);
  if(url.includes('dat/deputation/employee'))return Response.json({registerId:'reg-m',code:'CMLL12752',name:'MANJESH KUMAR',designation:'DIESEL BOWSER DRIVER',department:'HSD',tripCard:true});
  if(url.includes('dat/deputation/otp')){pending=[{id:ID,kind:'add',code:'CMLL12752',name:'MANJESH KUMAR',workSite:'Dudhichua OB East',machineId:'',from:'2026-12-01',to:'2026-12-10',sentTo:['arunsoni'],requestedBy:'HR',expires:'2026-12-08T09:00:00Z'}];return Response.json({id:ID});}
  if(url.includes('dat/deputation/verify')){
   pending=[];entries=[{id:'e1',code:'CMLL12752',name:'MANJESH KUMAR',homeSite:'Dudhichua OB West',workSite:'Dudhichua OB East',machineId:'',from:'2026-12-01',to:'2026-12-10',reason:'Trip card duty',status:'ACTIVE',addedBy:'hr (PM\'s OTP)',endedBy:'',endReason:''}];
   return Response.json({kind:'add',code:'CMLL12752',name:'MANJESH KUMAR',workSite:'Dudhichua OB East',machineId:'',from:'2026-12-01',to:'2026-12-10'});
  }
  if(url.includes('dat/deputation'))return Response.json({site:'Dudhichua OB West',today:'2026-12-08',entries,machineSites:['Dudhichua OB East'],
   approval:{canRequest:true,officeHr:['hr'],pms:[{username:'arunsoni',connected:true}],pending}});
  return Response.json({});
 }));
 render(<DatDeputation grant={grant}/>);
 fireEvent.change(await screen.findByRole('combobox',{name:'His own site'}),{target:{value:'Dudhichua OB West'}});
 const form=await screen.findByRole('group',{name:'Add working at another site'});
 fireEvent.change(within(form).getByRole('textbox',{name:'Employee ID'}),{target:{value:'CMLL12752'}});
 fireEvent.click(within(form).getByRole('button',{name:'Find'}));
 await screen.findByLabelText('Employee found');
 const machine=within(form).getByRole('textbox',{name:'Machine user ID there (optional)'}) as HTMLInputElement;
 expect(machine.placeholder).toBe('Blank: trip cards only');
 expect(form.textContent).toContain('CMLL12752 is a driver / operator: leave it blank when he works there on trip cards only');
 fireEvent.change(within(form).getByRole('combobox',{name:'Working at'}),{target:{value:'Dudhichua OB East'}});
 fireEvent.change(within(form).getByLabelText('From date'),{target:{value:'2026-12-01'}});
 fireEvent.change(within(form).getByLabelText('To date'),{target:{value:'2026-12-10'}});
 fireEvent.change(within(form).getByRole('textbox',{name:'Reason'}),{target:{value:'Trip card duty at Dudhichua OB East'}});
 fireEvent.click(within(form).getByRole('button',{name:'Request OTP'}));
 const enter=await screen.findByRole('group',{name:"Enter the PM's OTP for CMLL12752"});
 expect(enter.textContent).toContain('trip cards only, no machine ID');
 expect(calls.find(c=>c.url.includes('deputation/otp'))!.body!.machineId).toBe('');
 fireEvent.change(within(enter).getByRole('textbox',{name:"PM's OTP for CMLL12752"}),{target:{value:'123456'}});
 fireEvent.click(within(enter).getByRole('button',{name:'Verify and save'}));
 await waitFor(()=>expect(screen.getByRole('status',{name:''}).textContent).toContain('His trip card duties there count at Dudhichua OB West on those dates'));
 const table=screen.getByRole('table',{name:'Working at another site · Dudhichua OB West'});
 expect(within(table).getByText('None (trip cards only)')).toBeTruthy();
});
