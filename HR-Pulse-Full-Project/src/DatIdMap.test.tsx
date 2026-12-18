import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {parseMapRows} from './datIdMapExcel';

/* Machine ID map (owner, 16 Dec 2026): the owner's file "MAJRI OB A FORM NO BIOMATRIC ID.xlsx", read as it is. */
const FILE=[
 ['SR ','Machine Punching ID','NEW EMP ID','MACHINE NO.','LOCATION','Name','Designation','REMARK'],
 [1,2329,'CMLL16979','JNP2234600571','Old Camp General MAJRI OB','ARSH SIDDIQI','AUTO ELECTRICIAN HELPER','A FORM'],
 [3,'CMPL2613','CMLL22829','JNP2242100752','New Camp Office General MAJRI OB','CHANDAN KUMAR','TIPPER HELPER','A FORM'],
 [8,'CMPL9832','CMLL21808','JNP2234600571','Old Camp General MAJRI OB','NIJAMUDDEEN','ELECTRICIAN','Re Joining'],
 ['','','','','','','',''],
];
const lines=[{row:2,biometricId:'2329',employeeId:'CMLL16979'},{row:3,biometricId:'CMPL2613',employeeId:'CMLL22829'},{row:4,biometricId:'CMPL9832',employeeId:'CMLL21808'}];

vi.mock('./datIdMapExcel',async real=>({...(await real<typeof import('./datIdMapExcel')>()),readMapExcel:async()=>lines}));
const {default:DatIdMap}=await import('./DatIdMap');

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const approval={canRequest:true,officeHr:['damini'],directors:[{name:'Mohit Chadda',username:'mohitchadda'},{name:'Rahul Chadda',username:'rahulchadda'}],pending:null};
const checked=[
 {row:2,biometricId:'2329',employeeId:'CMLL16979',key:'2329',registerId:'r1',code:'CMLL16979',name:'ARSH SIDDIQI',designation:'AUTO ELECTRICIAN HELPER',status:'ACTIVE',
  readAs:[{code:'CMLL2329',name:'OTHER PERSON',site:'Sasti OC',status:'ACTIVE'}],current:null,state:'new',problem:''},
 {row:3,biometricId:'CMPL2613',employeeId:'CMLL22829',key:'2613',registerId:'',code:'',name:'',designation:'',status:'',readAs:[],current:null,state:'error',problem:'CMLL22829 is not in Employee Master at Majri OC. Add the employee there first.'},
 {row:4,biometricId:'CMPL9832',employeeId:'CMLL21808',key:'9832',registerId:'r2',code:'CMLL21808',name:'NIJAMUDDEEN',designation:'ELECTRICIAN',status:'ACTIVE',
  readAs:[{code:'CMPL9832',name:'NIJAMUDDEEN',site:'Majri OC',status:'LEFT'}],current:null,state:'new',problem:''}];

function server(){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.includes('map/check'))return Response.json({site:'Majri OC',lines:checked,maps:[],approval});
  if(url.includes('map/otp'))return Response.json({id:'11111111-2222-4333-8444-555555555555',expires:'2026-12-16T09:00:00Z',sentTo:['Mohit Chadda'],
   add:[{biometricId:'2329',code:'CMLL16979',name:'ARSH SIDDIQI'},{biometricId:'CMPL9832',code:'CMLL21808',name:'NIJAMUDDEEN'}],remove:[]});
  if(url.includes('map/verify'))return Response.json({added:2,removed:0});
  if(url.includes('rectification/maps'))return Response.json({site:'Majri OC',maps:[],approval});
  return Response.json({});
 }));
 return calls;
}

it('reads the owner\'s file by its headings: Machine Punching ID and NEW EMP ID, blank lines left out', ()=>{
 expect(parseMapRows(FILE as unknown[][])).toEqual(lines);
 expect(()=>parseMapRows([['Name','Designation'],['A','B']])).toThrow(/Machine Punching ID/);
});

it("checks the file, leaves out a line that cannot be mapped, and saves the rest with one Directors' OTP", async()=>{
 const calls=server(),saved=vi.fn(async()=>{});
 render(<DatIdMap grant={grant} site="Majri OC" onClose={()=>{}} onSaved={saved}/>);
 await screen.findByText('No machine ID is mapped at Majri OC yet.');
 fireEvent.change(screen.getByLabelText('Upload machine ID map Excel'),{target:{files:[new File(['x'],'MAJRI OB A FORM NO BIOMATRIC ID.xlsx')]}});
 const table=await screen.findByRole('table',{name:'Machine ID map lines'});
 expect(within(table).getByText('CMLL2329 OTHER PERSON · Sasti OC (ACTIVE)')).toBeTruthy();
 expect(within(table).getByText(/not in Employee Master at Majri OC/)).toBeTruthy();
 expect(screen.getByText(/3 lines · 2 to save · 0 mapped already · 1 cannot be mapped \(left out\)/)).toBeTruthy();
 expect(screen.getByText(/read now as another person/)).toBeTruthy();
 fireEvent.click(screen.getByRole('checkbox',{name:'Rahul Chadda'}));
 fireEvent.click(screen.getByRole('button',{name:'Request OTP for 2 maps'}));
 const enter=await screen.findByRole('group',{name:"Enter the Directors' map OTP"});
 expect(calls.find(c=>c.url.includes('map/otp'))!.body).toEqual({site:'Majri OC',lines:[{row:2,biometricId:'2329',employeeId:'CMLL16979'},{row:4,biometricId:'CMPL9832',employeeId:'CMLL21808'}],remove:[],directors:['mohitchadda']});
 expect(enter.textContent).toContain('2329 → CMLL16979, CMPL9832 → CMLL21808');
 fireEvent.change(screen.getByRole('textbox',{name:"Directors' map OTP"}),{target:{value:'123456'}});
 fireEvent.click(screen.getByRole('button',{name:'Verify and save the map'}));
 await waitFor(()=>expect(saved).toHaveBeenCalledWith(expect.stringContaining('2 machine IDs mapped at Majri OC')));
 expect(calls.find(c=>c.url.includes('map/verify'))!.body).toEqual({site:'Majri OC',id:'11111111-2222-4333-8444-555555555555',otp:'123456'});
});
