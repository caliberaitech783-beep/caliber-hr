import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ShiftMaster,{blueprintShifts,hoursText,shiftMinutes,uncovered} from './ShiftMaster';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('matches site-specific blueprint times without assigning unknown sites a schedule',()=>{
 expect(blueprintShifts({code:'CMLL-HO',name:'Chandrapur HO'}).map(r=>[r.startTime,r.endTime])).toEqual([['10:00','19:00']]);
 expect(blueprintShifts({code:'WCL-MAJRI',name:'Majri OB'})[2]).toMatchObject({startTime:'20:00',endTime:'04:00',nightShift:'Yes'});
 expect(blueprintShifts({code:'NCL-DUDE',name:'Dudhichua OB East'})[0].startTime).toBe('05:00');
 expect(blueprintShifts({code:'OTHER',name:'Unknown site'})).toEqual([]);
});
it('works out a shift length across midnight and the hours no shift covers',()=>{
 expect(shiftMinutes({startTime:'21:00',endTime:'05:00'})).toBe(480);
 expect(shiftMinutes({startTime:'06:00',endTime:'06:00'})).toBe(0);
 expect(hoursText(510)).toBe('8 h 30 min');
 expect(uncovered([{startTime:'04:00',endTime:'12:00'},{startTime:'12:00',endTime:'20:00'}])).toEqual([[0,240],[1200,1440]]);
 expect(uncovered([{startTime:'05:00',endTime:'13:00'},{startTime:'13:00',endTime:'21:00'},{startTime:'21:00',endTime:'05:00'}])).toEqual([]);
});

/* The rebuilt page (owner, 12 Dec 2026): suggestion box, side panel for Add and Edit, All sites. */
const grant='g'.repeat(43);
const sites=[{id:'s1',kind:'sites',code:'WCL-MAJRI',name:'Majri OC'},{id:'s2',kind:'sites',code:'TS',name:'Test Site'}];
const shift=(id:string,siteId:string,shiftCode:string,startTime:string,endTime:string)=>({id,kind:'shifts',code:`X:${shiftCode}`,name:'Shift '+shiftCode,data:{siteId,shiftCode,startTime,endTime,graceMinutes:30,halfDayHours:4,fullDayHours:8,overtimeAfterHours:8,weeklyOff:'',nightShift:'No'},status:'ACTIVE',version:3,updated_at:''});
function serve(rows:unknown[]){
 const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,method:init?.method||'GET',body});return Response.json(url.includes('/lookups')?sites:url.includes('records/shifts?')?{rows,total:rows.length}:{});}));
 return calls;
}
const module={title:'Shifts',menu:'Shift Management',fields:[],canWrite:true};

it('shows the blueprint timings as a suggestion, not as rows, and saves them with one click',async()=>{
 const calls=serve([shift('1','s1','A','04:00','12:00')]);
 render(<ShiftMaster grant={grant} module={module}/>);
 const region=await screen.findByRole('region',{name:'Site shifts'});
 await waitFor(()=>expect(within(region).getAllByRole('row')).toHaveLength(2));
 expect(screen.getByText('1 active shift')).toBeTruthy();
 expect(screen.getByText('16 h not covered')).toBeTruthy();
 expect(screen.getByText(/B 12:00–20:00\s+·\s+C 20:00–04:00/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Use these timings'}));
 await waitFor(()=>expect(calls.filter(c=>c.method==='POST')).toHaveLength(2));
 expect(calls.filter(c=>c.method==='POST').map(c=>c.body)).toMatchObject([{code:'WCL-MAJRI:B',shiftCode:'B',siteId:'s1',startTime:'12:00',endTime:'20:00',nightShift:'No'},{code:'WCL-MAJRI:C',startTime:'20:00',endTime:'04:00',nightShift:'Yes',graceMinutes:30,fullDayHours:8}]);
});

it('edits a shift in the side panel with its version, warns of an overlap and marks a night shift by itself',async()=>{
 const calls=serve([shift('1','s1','A','04:00','12:00'),shift('2','s1','B','12:00','20:00')]);
 render(<ShiftMaster grant={grant} module={module}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Edit shift B'}));
 const panel=screen.getByRole('dialog',{name:'Edit shift B'});
 expect((within(panel).getByLabelText('Code') as HTMLInputElement).disabled).toBe(true);
 fireEvent.change(within(panel).getByLabelText('Start'),{target:{value:'11:00'}});
 fireEvent.change(within(panel).getByLabelText('End'),{target:{value:'03:00'}});
 expect(within(panel).getByRole('status').textContent).toMatch(/Duration 16 h · Night shift, ends the next day.*Overlaps Shift A \(04:00–12:00\)/);
 fireEvent.click(within(panel).getByRole('button',{name:'Save changes'}));
 await waitFor(()=>expect(calls.some(c=>c.method==='PUT')).toBe(true));
 const put=calls.find(c=>c.method==='PUT')!;
 expect(put.url).toMatch(/records\/shifts\/2$/);
 expect(put.body).toMatchObject({version:3,code:'X:B',shiftCode:'B',startTime:'11:00',endTime:'03:00',nightShift:'Yes'});
 await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
});

it('refuses a code the site already has, and a view-only login gets no Add, Edit, Remove or Use',async()=>{
 const calls=serve([shift('1','s1','A','04:00','12:00')]);
 const view=render(<ShiftMaster grant={grant} module={module}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Add shift'}));
 const panel=screen.getByRole('dialog',{name:'Add shift'});
 fireEvent.change(within(panel).getByLabelText('Code'),{target:{value:'a'}});
 fireEvent.change(within(panel).getByLabelText('Name'),{target:{value:'Again'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Save shift'}));
 expect((await within(panel).findByRole('alert')).textContent).toMatch(/Shift A is already saved for Majri OC/);
 expect(calls.some(c=>c.method==='POST')).toBe(false);
 view.unmount();
 render(<ShiftMaster grant={grant} module={{...module,canWrite:false}}/>);
 await screen.findByText('1 active shift');
 for(const name of ['Add shift','Edit shift A','Remove shift A','Use these timings','Copy from another site'])expect(screen.queryByRole('button',{name})).toBeNull();
});

it('lists every site with the sites without a shift first, and opens one',async()=>{
 serve([shift('1','s1','A','04:00','12:00')]);
 render(<ShiftMaster grant={grant} module={module}/>);
 await screen.findByText('1 active shift');
 fireEvent.click(screen.getByRole('button',{name:'All sites'}));
 const rows=within(screen.getByRole('region',{name:'All sites'})).getAllByRole('row').slice(1);
 expect(rows.map(r=>r.querySelector('strong')!.textContent)).toEqual(['Test Site','Majri OC']);
 expect(within(rows[0]).getByText('None')).toBeTruthy();
 expect(within(rows[1]).getByText('8 h')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Open Test Site'}));
 expect((screen.getByLabelText('Site / office') as HTMLSelectElement).value).toBe('s2');
 expect(screen.getByText('0 active shifts')).toBeTruthy();
});
