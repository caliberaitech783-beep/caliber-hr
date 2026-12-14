import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import RectificationOtpMaster from './RectificationOtpMaster';
import TelegramHierarchy from './TelegramHierarchy';

afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const DIRECTORS=[{name:'Mohit Chadda',username:'mohitchadda'},{name:'Manish Chadda',username:'manishchadda'},{name:'Rahul Chadda',username:'rahulchadda'},{name:'Rohit Karade',username:'rohitkarade'},{name:'Anoop',username:'anoop'}];

function server(canWrite=true){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 let rows=[{site:'Dhoptala OC',officeHr:[] as string[],directors:DIRECTORS,source:'hierarchy',updatedBy:'',updatedAt:''},
  {site:'Majri OC',officeHr:['sanketdeshkar'],directors:DIRECTORS,source:'hierarchy',updatedBy:'',updatedAt:''}];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.endsWith('attendance/dat/otp-routes')&&init?.method==='POST'){
   rows=rows.map(r=>r.site!==body.site?r:{...r,officeHr:String(body.officeHr).split(',').map(s=>s.trim()).filter(Boolean),directors:DIRECTORS.filter(d=>body.directors.includes(d.username)),source:'saved',updatedBy:'admin',updatedAt:'2026-11-29T12:00:00Z'});
   return Response.json({});}
  if(url.endsWith('attendance/dat/otp-routes'))return Response.json({rows,directors:DIRECTORS,canWrite});
  if(url.endsWith('telegram/account'))return Response.json({configured:false,connected:false});
  if(url.endsWith('telegram/hierarchies'))return Response.json({sites:[],accounts:[],employees:[],deliveries:[]});
  return Response.json([]);
 }));
 return calls;
}

it('lists every site, fills the Hierarchy Office HR, and saves Office HR and Directors for a site',async()=>{
 const calls=server();
 render(<RectificationOtpMaster grant={grant}/>);
 const table=await screen.findByRole('table',{name:'Rectification OTP route by site'});
 expect(screen.getByText('1 of 2 sites have an Office HR.')).toBeTruthy();
 expect((within(table).getByLabelText('Office HR for Majri OC') as HTMLInputElement).value).toBe('sanketdeshkar');
 expect(within(table).getAllByText('From Trial Hierarchy, not saved here')).toHaveLength(2);
 expect(within(table).getAllByText('Not set')).toHaveLength(1);
 fireEvent.change(within(table).getByLabelText('Office HR for Dhoptala OC'),{target:{value:'nikhilbisen, damini'}});
 fireEvent.click(within(table).getByLabelText('Manish Chadda for Dhoptala OC'));
 fireEvent.click(within(table).getByRole('button',{name:'Save Dhoptala OC'}));
 expect(await screen.findByText('Dhoptala OC: saved.')).toBeTruthy();
 expect(calls.find(c=>c.body)!.body).toEqual({site:'Dhoptala OC',officeHr:'nikhilbisen, damini',directors:['mohitchadda','rahulchadda','rohitkarade','anoop']});
 expect(await within(table).findByText(/Saved by admin/)).toBeTruthy();
 // At least one Director per site.
 for(const name of ['Mohit','Rahul'])fireEvent.click(within(table).getByLabelText(`${name} Chadda for Dhoptala OC`));
 fireEvent.click(within(table).getByLabelText('Rohit Karade for Dhoptala OC'));
 fireEvent.click(within(table).getByLabelText('Anoop for Dhoptala OC'));
 fireEvent.click(within(table).getByRole('button',{name:'Save Dhoptala OC'}));
 expect(await screen.findByText('Choose at least one Director for Dhoptala OC.')).toBeTruthy();
});

it('a site login reads the routes without changing them; the tab is in Telegram Hierarchy',async()=>{
 server(false);
 render(<TelegramHierarchy grant={grant}/>);
 fireEvent.click(screen.getByRole('button',{name:'Rectification OTP'}));
 const table=await screen.findByRole('table',{name:'Rectification OTP route by site'});
 expect(within(table).queryByRole('textbox')).toBeNull();
 expect(within(table).queryByRole('button')).toBeNull();
 expect(within(table).getByText('sanketdeshkar')).toBeTruthy();
 expect(within(table).getAllByRole('checkbox').every(c=>(c as HTMLInputElement).disabled)).toBe(true);
});
