import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import EmployeeMasterRegister from './EmployeeMasterRegister';
import {deleteWords} from './EmployeeDelete';

/* Delete permanently in Employee Master (owner, 21 Dec 2026): tick boxes and Delete only for the RHR who may delete, each
   employee shown with what is erased or why not, one OTP sent to the owners, and nothing deleted before it is entered.
   The people below are made up. */
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

const sites=[{code:'WCL-MAJRI',label:'Majri OB'}];
const people=[
  {id:'e-1',name:'Alpha Driver',employeeId:'CMLL9001',site:'Majri OB',designation:'Volvo Driver',status:'ACTIVE'},
  {id:'e-2',name:'Beta Loan',employeeId:'CMLL9002',site:'Majri OB',designation:'Helper',status:'ACTIVE'},
  {id:'e-3',name:'Gamma Left',employeeId:'CMLL9003',site:'Majri OB',designation:'Fitter',status:'LEFT'},
  {id:'t-1',name:'Trial Person',employeeId:'TF/2026-27/014',site:'Majri OB',status:'Trial – under approval',source:'trial'},
];
const owners=[{name:'Manish Chadda',onBot:true},{name:'Mohit Chadda',onBot:true},{name:'Rohit Karade',onBot:false}];
const line=(id:string)=>{const person=people.find(one=>one.id===id)!;return {id,code:person.employeeId,name:person.name,site:person.site,designation:person.designation,status:person.status,what:'Employee Master line'};};

function server({canDelete=true,waiting=[] as unknown[]}={}){
  const gone=new Set<string>(),posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(input:string,options?:RequestInit)=>{
    const url=String(input);
    if(url.endsWith('/api/employee-delete')&&options?.method==='POST'){
      const body=JSON.parse(String(options.body));posts.push(body);
      if(body.action==='check')return Response.json({max:30,minutes:15,sentTo:owners,rows:(body.ids as string[]).map(id=>id==='e-2'?{...line(id),ok:false,reason:'Still open: 1 loan or advance with ₹27,000 still to recover: recover or foreclose it first.'}:{...line(id),ok:true})});
      if(body.action==='request')return Response.json({refused:[],batch:{id:'b-1',reason:body.reason,sentTo:owners.map(owner=>owner.name),requestedBy:'Virat Singh',expires:'2026-12-21T13:15:00.000Z',triesLeft:5,notOnBot:['Rohit Karade'],rows:(body.ids as string[]).map(line)}});
      if(body.action==='verify'){
        if(body.otp!=='482913')return Response.json({error:'Wrong OTP. 4 attempts left.'},{status:400});
        gone.add('e-1');
        return Response.json({deleted:[{code:'CMLL9001',name:'Alpha Driver',site:'Majri OB',erased:['Employee Master line']}],refused:[{code:'CMLL9003',name:'Gamma Left',reason:'The employee was changed after the OTP was asked. Tick and ask again.'}]});
      }
      if(body.action==='cancel')return Response.json({cancelled:true});
    }
    if(url.endsWith('/api/employee-delete'))return Response.json({batches:waiting,max:30});
    const rows=people.filter(person=>!gone.has(person.id));
    return Response.json({rows,total:rows.length,pageSize:50,sites,canImport:false,canDelete});
  }));
  return {posts};
}

it('shows no tick box and no Delete to a login that may not delete',async()=>{
  const {posts}=server({canDelete:false});
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Alpha Driver');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('button',{name:/Delete/})).toBeNull();
  expect(posts).toEqual([]);
  expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url])=>String(url).endsWith('/api/employee-delete'))).toBe(false);
});

it('ticks many, shows who can be deleted and who cannot, and deletes only after the owners\' OTP',async()=>{
  const {posts}=server();
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Alpha Driver');
  // A trial line is never ticked or deleted here.
  expect(screen.queryByRole('checkbox',{name:'Tick Trial Person to delete'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Delete Trial Person permanently'})).toBeNull();
  fireEvent.click(screen.getByRole('checkbox',{name:'Tick every employee on this page'}));
  const bar=screen.getByRole('status',{name:'Ticked to delete'});
  expect(bar).toHaveTextContent('3 ticked');
  expect(posts).toEqual([]);
  fireEvent.click(within(bar).getByRole('button',{name:'Delete 3 permanently'}));
  const box=screen.getByRole('dialog',{name:'Delete permanently'});
  await within(box).findByText('1 employee cannot be deleted now');
  expect(posts).toEqual([{action:'check',ids:['e-1','e-2','e-3']}]);
  expect(within(within(box).getByRole('region',{name:'What is erased'})).getAllByRole('row').slice(1).map(row=>row.textContent)).toEqual(['1CMLL9001Alpha DriverMajri OBVolvo DriverACTIVEEmployee Master line','2CMLL9003Gamma LeftMajri OBFitterLEFTEmployee Master line']);
  expect(within(box).getByRole('region',{name:'Why not'})).toHaveTextContent('1 loan or advance with ₹27,000 still to recover');
  expect(box).toHaveTextContent('It cannot be undone.');
  expect(box).toHaveTextContent('Not on the bot now, so not reached: Rohit Karade.');
  // No OTP is asked without a reason.
  const send=within(box).getByRole('button',{name:'Send OTP for 2 employees'});
  fireEvent.click(send);
  expect(await within(box).findByRole('alert')).toHaveTextContent('Choose or write why these employees are deleted.');
  expect(posts).toHaveLength(1);
  fireEvent.change(within(box).getByLabelText('Why they are deleted'),{target:{value:'Other (type it)'}});
  fireEvent.change(within(box).getByLabelText('Reason'),{target:{value:'Entered twice by mistake'}});
  fireEvent.click(send);
  const otpBox=await within(box).findByRole('group',{name:'Enter the delete OTP'});
  // Only the employees that can be deleted are sent for the OTP.
  expect(posts.at(-1)).toEqual({action:'request',ids:['e-1','e-3'],reason:'Entered twice by mistake'});
  expect(otpBox).toHaveTextContent('OTP sent on CMLLHRBOT to Manish Chadda / Mohit Chadda / Rohit Karade');
  expect(otpBox).toHaveTextContent('Reason: Entered twice by mistake');
  // A wrong OTP is said and emptied from the box; nobody is deleted.
  const otp=within(otpBox).getByLabelText('Delete OTP') as HTMLInputElement;
  fireEvent.change(otp,{target:{value:'11a1111'}});
  expect(otp.value).toBe('111111');
  fireEvent.click(within(otpBox).getByRole('button',{name:'Verify OTP and delete 2'}));
  expect(await within(box).findByRole('alert')).toHaveTextContent('Wrong OTP. 4 attempts left.');
  await waitFor(()=>expect(otp.value).toBe(''));
  expect(screen.getByRole('button',{name:'Edit details for Alpha Driver',hidden:true})).toBeInTheDocument();
  fireEvent.change(otp,{target:{value:'482913'}});
  fireEvent.click(within(otpBox).getByRole('button',{name:'Verify OTP and delete 2'}));
  expect(await screen.findByText('CMLL9001 Alpha Driver was deleted permanently from Employee Master. Not deleted: CMLL9003 Gamma Left: The employee was changed after the OTP was asked. Tick and ask again.')).toBeVisible();
  expect(posts.at(-1)).toEqual({action:'verify',batch:'b-1',otp:'482913'});
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(()=>expect(screen.queryByText('Alpha Driver')).toBeNull());
  expect(screen.queryByRole('status',{name:'Ticked to delete'})).toBeNull();
});

it('deletes one employee from the Delete button of the line, and Cancel this request deletes nobody',async()=>{
  const {posts}=server();
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Delete Alpha Driver permanently'}));
  const box=screen.getByRole('dialog',{name:'Delete permanently'});
  fireEvent.change(await within(box).findByLabelText('Why they are deleted'),{target:{value:'Duplicate line'}});
  fireEvent.click(within(box).getByRole('button',{name:'Send OTP for 1 employee'}));
  fireEvent.click(await within(box).findByRole('button',{name:'Cancel this request'}));
  expect(await screen.findByText('The delete request was cancelled. Nobody was deleted.')).toBeVisible();
  expect(posts.map(post=>post.action)).toEqual(['check','request','cancel']);
  expect(posts[1]).toEqual({action:'request',ids:['e-1'],reason:'Duplicate line'});
  expect(screen.getByText('Alpha Driver')).toBeVisible();
});

it('an OTP asked earlier is still there after the page is opened again',async()=>{
  const {posts}=server({waiting:[{id:'b-9',reason:'Wrong entry',sentTo:['Manish Chadda','Mohit Chadda','Rohit Karade'],requestedBy:'Virat Singh',expires:'2026-12-21T13:15:00.000Z',triesLeft:3,rows:[line('e-1')]}]});
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Enter OTP'}));
  const box=screen.getByRole('dialog',{name:'Delete permanently'});
  expect(within(box).getByRole('group',{name:'Enter the delete OTP'})).toHaveTextContent('3 tries left');
  expect(within(box).getByRole('region',{name:'What is erased'})).toHaveTextContent('CMLL9001');
  expect(posts).toEqual([]);
});

it('says in words what the OTP did',()=>{
  expect(deleteWords({deleted:[],refused:[{code:'CMLL1',name:'A B',reason:'Still open: a transfer.'}]})).toBe('Nobody was deleted. Not deleted: CMLL1 A B: Still open: a transfer.');
  expect(deleteWords({deleted:[{code:'CMLL1',name:'A B',site:'S',erased:[]},{code:'CMLL2',name:'C D',site:'S',erased:[]}],refused:[]})).toBe('2 employees were deleted permanently from Employee Master: CMLL1 A B, CMLL2 C D.');
});
