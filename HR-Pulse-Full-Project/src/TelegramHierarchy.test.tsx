import {it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import TelegramHierarchy from './TelegramHierarchy';
import {api} from './api';
vi.mock('./api',()=>({api:vi.fn()}));
it('Telegram Hierarchy page keeps the original Site HR → Regional HR route',async()=>{
 const data={sites:[{id:'site',name:'Jayant OB',code:'NCL-JAYANT',version:1,data:{siteHr:'amitsingh',regionalHr:'vinodpinjarkar',directors:['manishchadda','mohitchadda','rahulchadda'],enabled:true}}],accounts:[],employees:[],deliveries:[]};
 vi.mocked(api).mockImplementation(async(_grant,path)=>path==='telegram/account'?{connected:false,configured:true,botUsername:'LeaveRequestt_Bot'}:path==='telegram/hierarchies'?data:{saved:true});
 render(<TelegramHierarchy grant="test"/>);
 await screen.findByText('Jayant OB');fireEvent.change(screen.getByLabelText('Site'),{target:{value:'site'}});
 expect(screen.getByLabelText('Site HR — comma-separated Pulse usernames')).toHaveProperty('value','amitsingh');
 fireEvent.change(screen.getByLabelText('Regional HR — comma-separated Pulse usernames'),{target:{value:'newhr'}});
 fireEvent.click(screen.getByRole('button',{name:'Save hierarchy'}));
 await waitFor(()=>expect(api).toHaveBeenCalledWith('test','telegram/hierarchies','POST',expect.objectContaining({siteId:'site',regionalHr:'newhr',version:1})));
});

it('Approval Master leave editor saves the office leave route: HOD → Directors (OTP) → Regional HR',async()=>{
 const data={sites:[{id:'site',name:'Corporate Office',code:'CMLL-CO',version:1,data:{siteHr:'amitsingh',regionalHr:'vinodpinjarkar',directors:['manishchadda'],enabled:true}}],accounts:[],employees:[],deliveries:[],departments:['Operations']};
 vi.mocked(api).mockImplementation(async(_grant,path)=>path==='telegram/account'?{connected:false,configured:true,botUsername:'LeaveRequestt_Bot'}:path==='telegram/hierarchies'?data:{saved:true});
 render(<TelegramHierarchy grant="test" leaveOnly/>);
 fireEvent.click(await screen.findByRole('button',{name:/Nagpur Corporate Office/}));
 expect(screen.getByRole('list',{name:'Leave approval route'}).textContent).toBe('Employee raises leaveHOD (concerned)Directors – OTPRegional HR – final');
 expect(screen.queryByLabelText('HR Manager — initiates leave requests (one Pulse username)')).toBeNull();
 expect(screen.queryByLabelText('PM Sir — comma-separated Pulse usernames')).toBeNull();
 fireEvent.change(screen.getByLabelText('HOD for Operations'),{target:{value:'ops.hod'}});
 fireEvent.click(screen.getByRole('button',{name:'Save leave flow'}));
 await waitFor(()=>expect(api).toHaveBeenCalledWith('test','telegram/hierarchies','POST',expect.objectContaining({siteId:'site',hods:{Operations:'ops.hod'},regionalHr:'vinodpinjarkar',version:1})));
});

it.each(['NCL-JAYANT','WCL-MAJRI'])('%s site OD replaces the HOD fields and saves both new assignments',async code=>{
 const od={type:'site',enabled:true,hrManager:'sitehr',regionalHr:'regional',hods:{Operations:'hod'}};
 const data={sites:[{id:'site',name:'Test site',code,version:2,data:{od}}],accounts:[],employees:[],deliveries:[]};
 vi.mocked(api).mockImplementation(async(_grant,path)=>path==='telegram/hierarchies'?data:{saved:true});
 render(<TelegramHierarchy grant="test" leaveOnly kind="od"/>);
 const pm=await screen.findByLabelText(/Project Manager — Pulse/);
 expect(screen.getByRole('list',{name:'OD approval route'}).textContent).toBe('Site HR initiatesProject ManagerOffice HRRegional HR');
 expect(screen.queryByLabelText('HOD for Operations')).toBeNull();
 fireEvent.change(pm,{target:{value:'pm'}});
 fireEvent.change(screen.getByLabelText(/Office HR — Pulse/),{target:{value:'office'}});
 fireEvent.click(screen.getByRole('button',{name:'Save OD flow'}));
 await waitFor(()=>expect(api).toHaveBeenCalledWith('test','telegram/od-hierarchies','POST',expect.objectContaining({siteId:'site',pm:'pm',officeHr:'office',enabled:true})));
 fireEvent.click(screen.getByRole('button',{name:'Office flow (Corporate / HO)'}));
 expect(screen.getByLabelText('HOD for Operations')).toBeTruthy();
});

it.each(['NCL-DUDE','WCL-LALPETH'])('%s Leave can switch from HOD and OTP independently of OD',async code=>{
 const od={type:'site',enabled:true,hrManager:'odhr',pm:'odpm',officeHr:'odoffice',regionalHr:'odregional'};
 const data={sites:[{id:'east',name:'Test site',code,version:4,data:{od,regionalHr:'regional',enabled:true,directors:['old'],hods:{Operations:'hod'}}}],accounts:[],employees:[],deliveries:[]};
 vi.mocked(api).mockImplementation(async(_grant,path)=>path==='telegram/hierarchies'?data:{saved:true});
 render(<TelegramHierarchy grant="test" leaveOnly/>);
 const hr=await screen.findByLabelText(/Site HR — initiates leave/);
 expect(screen.getByRole('list',{name:'Leave approval route'}).textContent).toBe('Site HR initiatesProject ManagerOffice HRRegional HR');
 expect(screen.queryByLabelText('HOD for Operations')).toBeNull();
 expect(screen.queryByLabelText(/Directors —/)).toBeNull();
 expect(screen.getByText(/existing HOD route is active/)).toBeTruthy();
 expect(hr).toHaveProperty('value','');
 fireEvent.change(hr,{target:{value:'sitehr'}});
 fireEvent.change(screen.getByLabelText(/Project Manager — Pulse/),{target:{value:'pm'}});
 fireEvent.change(screen.getByLabelText(/Office HR — Pulse/),{target:{value:'office'}});
 fireEvent.click(screen.getByRole('button',{name:'Save leave flow'}));
 await waitFor(()=>expect(api).toHaveBeenCalledWith('test','telegram/hierarchies','POST',expect.objectContaining({siteId:'east',version:4,hrManager:'sitehr',pm:'pm',officeHr:'office',regionalHr:'regional',enabled:true})));
});
