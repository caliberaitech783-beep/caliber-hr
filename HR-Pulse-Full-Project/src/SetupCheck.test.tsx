import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {SetupCheck} from './PersonFormWaiting';

/* Site HR set-up check (owner, 23 Dec 2026: "check how many are not connected … check with their user id linked").
   Stand-in answers; the numbers are made up. */
afterEach(()=>vi.unstubAllGlobals());
const base={role:'Site HR',employeeId:'CMLL1',site:'Majri OB',others:[],missing:[],sitesOk:true,edit:{ok:null,text:'Not set in User Access'},problems:[]};

it('reads the check live and shows each problem, with the counts on top',async()=>{
  const calls:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{calls.push(url);return Response.json({checked:'23-12-2026, 11:30',ready:1,notConnected:1,noLogin:1,noEdit:0,noSite:0,noMobile:1,rows:[
    {...base,name:'Ready Person',username:'readyperson',login:{seen:'22-12-2026, 10:00',name:'Ready Person',scope:'site',sites:'Majri OB'},telegram:true,mobile:'9000000001'},
    {...base,name:'Other Person',username:'otherperson',login:null,others:[{login:'other.person',name:'Other Person',telegram:true}],telegram:false,sitesOk:false,mobile:'',
      problems:['Login "otherperson" has not signed in to HR Pulse; maybe other.person','Not connected to CMLLHRBOT: OTPs will not reach this person','No mobile on the Employee Master for CMLL1']}]});}));
  render(<SetupCheck grant={'a'.repeat(43)}/>);
  fireEvent.click(screen.getByRole('button',{name:'Site HR set-up check'}));
  expect(await screen.findByRole('status')).toHaveTextContent('1 of 2 ready · not connected to CMLLHRBOT: 1 · not signed in to HR Pulse: 1');
  expect(calls[0]).toContain('/api/person-form?check=1');
  const other=screen.getByRole('row',{name:/Other Person/});
  expect(within(other).getByText('Not connected')).toBeInTheDocument();
  expect(other).toHaveTextContent('maybe other.person (Other Person), connected');
  expect(other).toHaveTextContent('Not on Employee Master');
  expect(screen.getByRole('row',{name:/Ready Person/})).toHaveTextContent('Ready');
  expect(screen.getByRole('button',{name:'Check again'})).toBeInTheDocument();
});

it('says why when the login may not run it',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'The set-up check is for the RHRs and logins of every site.'},{status:403})));
  render(<SetupCheck grant={'a'.repeat(43)}/>);
  fireEvent.click(screen.getByRole('button',{name:'Site HR set-up check'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('RHRs and logins of every site');
});
