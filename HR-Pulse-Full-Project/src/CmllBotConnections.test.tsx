import {render,screen,within} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import CmllBotConnections from './CmllBotConnections';

afterEach(()=>vi.unstubAllGlobals());

/* 25 Dec 2026: a person on the bot under another username than the route's stayed "Not connected" with nothing to say why. */
test('a Not connected row names the look-alike username that is on the bot, and the list of such usernames is shown',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify(String(url).includes('cmll-connections')
  ?{configured:true,deliveries:[],people:[{actor:'manoharsheshraodeoke',roles:['Joining · Site HR · Majri OB'],connected:false,maybe:['manohardeoke']},{actor:'manishchadda',roles:['Leave · Directors (OTP)'],connected:true}],
    unlisted:[{actor:'manohardeoke',name:'Manohar Deoke',linkedAt:'2026-12-25T07:10:00.000Z'}]}
  :{mtConfigured:true,mtConnected:true,mtName:'CMLL HR'}),{headers:{'Content-Type':'application/json'}})));
 render(<CmllBotConnections grant="g"/>);
 const row=(await screen.findByText('manoharsheshraodeoke')).closest('tr')!;
 expect(within(row).getByText('Not connected')).toBeInTheDocument();
 expect(within(row).getByText('manohardeoke')).toBeInTheDocument();
 const other=within(screen.getByRole('table',{name:'Connected under another username'}));
 expect(other.getByText('Manohar Deoke')).toBeInTheDocument();
 expect(other.getByText('25-12-2026, 12:40')).toBeInTheDocument();
});
