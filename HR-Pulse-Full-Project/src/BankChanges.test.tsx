import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import BankChanges,{changeLines,type BankChange} from './BankChanges';

/* Owner, 30 Dec 2026: "add a list of all changes of bank across employees". */
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
const grant='a'.repeat(43);
const change=(more:Partial<BankChange>):BankChange=>({id:'c1',at:'30-12-2026, 11:40',day:'2026-12-30',person:'p1',code:'CMLL90001',name:'RAMESH YADAV',site:'Majri OB',gone:false,
  oldBank:'State Bank of India',oldAccount:'39996200001',oldIfsc:'SBIN0003360',newBank:'Bank of Baroda',newAccount:'25480100009876',newIfsc:'BARB0SINGRA',newBranch:'Singrauli',
  from:'Jan 2027 salary',how:'Make Active (OTP)',reason:'Old account closed',by:'Majri HR',approvedBy:['Manohar Sheshrao Deoke','Virat Singh'],...more});
const all=[change({}),
  change({id:'c2',at:'29-12-2026, 09:05',day:'2026-12-29',person:'p2',code:'CMLL90002',name:'SUNIL BAIGA',site:'Sasti OB',oldBank:'',oldAccount:'',oldIfsc:'',newBank:'Canara Bank',newAccount:'20334455667',
    newIfsc:'CNRB0001234',newBranch:'Wani',from:'The next salary sheet saved',reason:'First bank of the employee',by:'Sasti HR',approvedBy:['Virat Singh']}),
  change({id:'c3',at:'28-12-2026, 16:30',day:'2026-12-28',person:'',code:'CMLL90003',name:'MAHESH SAHU',site:'Majri OB',oldBank:'Union Bank',oldAccount:'30111222333',oldIfsc:'UBIN0548341',
    newBank:'Union Bank',newAccount:'30999888777',from:'Found on 28-12-2026',how:'Outside Bank accounts',reason:'Found on the Employee Master (changed outside Bank accounts)',by:'',approvedBy:[]})];
function server(list=all){
  const asked:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{asked.push(String(url));
    return Response.json({changes:String(url).includes('from=2027')?[]:list,from:'',to:'',more:false,max:2000,allSites:true});}));
  return asked;
}

it('lists every change newest first with the old and new bank, who asked and whose OTPs; a line opens that employee\'s Bank accounts',async()=>{
  const asked=server(),onOpen=vi.fn();
  render(<BankChanges grant={grant} onClose={()=>{}} onOpen={onOpen}/>);
  const table=await screen.findByRole('table',{name:'Bank changes'});
  expect(asked[0]).toMatch(/bank-accounts\?changes=1$/);
  expect(within(table).getAllByRole('columnheader').map(cell=>cell.textContent)).toEqual(['Sr.','Changed on','Employee','Site','Old bank','New bank','Salary from','Reason','Asked by · approved by']);
  const rows=within(table).getAllByRole('row').slice(1);
  expect(rows.map(row=>within(row).getAllByRole('cell')[2].textContent)).toEqual(['RAMESH YADAVCMLL90001','SUNIL BAIGACMLL90002','MAHESH SAHUCMLL90003']);
  expect(rows[0]).toHaveTextContent(/State Bank of India39996200001 · SBIN0003360/);expect(rows[0]).toHaveTextContent(/OTP: Manohar Sheshrao Deoke, Virat Singh/);
  expect(rows[1]).toHaveTextContent('No bank on record');
  expect(rows[2]).toHaveTextContent('Outside Bank accounts');
  expect(screen.getByRole('status',{name:'Bank changes count'})).toHaveTextContent('3 changes of 3 employees');
  fireEvent.click(within(rows[0]).getByRole('button',{name:'Bank accounts of RAMESH YADAV'}));
  expect(onOpen).toHaveBeenCalledWith({id:'p1',name:'RAMESH YADAV'});
  // A person no longer on the Employee Master has no window to open.
  expect(within(rows[2]).queryByRole('button')).toBeNull();
});

it('search, Site and Show narrow the list on the screen; From and To are asked of the server',async()=>{
  const asked=server();
  render(<BankChanges grant={grant} onClose={()=>{}} onOpen={()=>{}}/>);
  await screen.findByRole('table',{name:'Bank changes'});
  const count=()=>screen.getByRole('status',{name:'Bank changes count'});
  fireEvent.change(screen.getByLabelText('Search'),{target:{value:'canara wani'}});
  expect(count()).toHaveTextContent('1 change of 1 employee · 3 in all for these dates');
  fireEvent.change(screen.getByLabelText('Search'),{target:{value:''}});
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'Majri OB'}});
  expect(count()).toHaveTextContent('2 changes of 2 employees');
  fireEvent.change(screen.getByLabelText('Show'),{target:{value:'outside'}});
  expect(count()).toHaveTextContent('1 change of 1 employee');expect(screen.getByRole('table',{name:'Bank changes'})).toHaveTextContent('MAHESH SAHU');
  fireEvent.change(screen.getByLabelText('Show'),{target:{value:'otp'}});
  expect(screen.getByRole('table',{name:'Bank changes'})).toHaveTextContent('RAMESH YADAV');
  fireEvent.change(screen.getByLabelText('From'),{target:{value:'2027-01-01'}});
  fireEvent.change(screen.getByLabelText('To'),{target:{value:'2027-01-31'}});
  fireEvent.click(screen.getByRole('button',{name:'Show'}));
  await screen.findByText('No bank was changed in these dates.');
  expect(asked[1]).toMatch(/changes=1&from=2027-01-01&to=2027-01-31$/);
  fireEvent.click(screen.getByRole('button',{name:'All dates'}));
  await screen.findByRole('table',{name:'Bank changes'});
});

it('has Actions and Print/Export over the lines shown; Smart Print lists them; Escape closes Smart Print first, then the window',async()=>{
  server();const onClose=vi.fn();
  render(<BankChanges grant={grant} onClose={onClose} onOpen={()=>{}}/>);
  await screen.findByRole('table',{name:'Bank changes'});
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'Majri OB'}});
  const bar=screen.getByRole('toolbar',{name:'Bank changes actions'});
  expect(bar).toHaveTextContent(/2\s*of\s*3\s*records/);
  fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
  const print=await screen.findByRole('dialog',{name:/Smart Print/});
  await waitFor(()=>expect(print).toHaveTextContent(/RAMESH\s*YADAV/));
  expect(print).toHaveTextContent(/MAHESH\s*SAHU/);expect(print).not.toHaveTextContent(/SUNIL\s*BAIGA/);
  fireEvent.keyDown(print,{key:'Escape'});
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:/Smart Print/})).toBeNull());
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(document,{key:'Escape'});
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('the printed lines carry every detail, and say when there was no bank before',()=>{
  expect(changeLines([all[1]])).toEqual([{at:'29-12-2026, 09:05',code:'CMLL90002',name:'SUNIL BAIGA',site:'Sasti OB',oldBank:'No bank on record',oldAccount:'',oldIfsc:'',newBank:'Canara Bank',
    newAccount:'20334455667',newIfsc:'CNRB0001234',newBranch:'Wani',from:'The next salary sheet saved',how:'Make Active (OTP)',reason:'First bank of the employee',by:'Sasti HR',approvedBy:'Virat Singh'}]);
});

it('says so when no bank has been changed yet, and when the list cannot be read',async()=>{
  server([]);
  const {unmount}=render(<BankChanges grant={grant} onClose={()=>{}} onOpen={()=>{}}/>);
  await screen.findByText(/No bank has been changed yet/);
  unmount();
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'Edit on Employee Master is needed to see the changes of bank.'},{status:403})));
  render(<BankChanges grant={grant} onClose={()=>{}} onOpen={()=>{}}/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Edit on Employee Master is needed');
});
