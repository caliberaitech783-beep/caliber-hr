import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {utils,write} from 'xlsx';
import EmployeeMasterRegister from './EmployeeMasterRegister';
import WorkingHoursImport from './WorkingHoursImport';

afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function hourWiseFile() {
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([['SL. No','EMPLOYEE ID','AADHAR NO',"EMPLOYEE'S NAME",'Shift Time'],
    [1,'CMPL1408',925100000000,'FIRST MAN','12 hrs'],[2,'CMPL1203',960800000000,'SECOND MAN','8 hrs']]),'MAJRI OB');
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([['SL.NO','EMO ID','CMLL ID','NAME','Shift Hours'],
    [1,20287,'CMLL20287','THIRD MAN','11 Hrs Day'],[2,0,'LEFT','GONE MAN','8 Hrs Day & Night']]),'GOURI POUNI OB');
  const bytes = write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
  const file = new File([bytes],'ALL SITES HOUR WISE FILE.xlsx');
  Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
  return file;
}

it('shows what the hour-wise Excel will change, then updates Working Hours only on Update',async()=>{
  const posts:{apply:boolean;rows:Record<string,unknown>[]}[] = [];
  const answer = (applied:boolean)=>({applied,rows:3,people:3,updated:2,same:0,registerLines:2,joinedEmployees:0,
    held:{notFound:1,twoLines:0,twoHours:0},listLimit:300,nameDiffers:1,
    nameDiffersList:[{employeeId:'CMPL1203',name:'SECOND MAN',sheet:'MAJRI OB',row:3,hours:'8 hours',detail:'Employee Master: SECAND MAN'}],
    lists:{notFound:[{employeeId:'CMLL20287',name:'THIRD MAN',sheet:'GOURI POUNI OB',row:2,hours:'11 hours',detail:''}],twoLines:[],twoHours:[]}});
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (url.endsWith('/employee-master-working-hours')) {
      const input = JSON.parse(String(options?.body));
      posts.push(input);
      if(input.requestOtp)return Response.json({approvalId:'batch',sentTo:['Manish Chadda'],expires:new Date(Date.now()+900000).toISOString()});
      return Response.json(answer(input.apply));
    }
    return Response.json({rows:[{id:'employee-1',name:'FIRST MAN',employeeId:'CMLL1408',site:'Majri OB',workingHours:'12 hours'}],total:1,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:true});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(within(screen.getByLabelText('Employee Master detail sections')).getByRole('button',{name:/Job & Posting Details/}));
  expect(await screen.findByRole('columnheader',{name:'WORKING HOURS'})).toBeInTheDocument();
  expect(screen.getByRole('cell',{name:'12 hours'})).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Update Working Hours from Excel'),{target:{files:[hourWiseFile()]}});
  const dialog = await screen.findByRole('dialog',{name:'Update Working Hours'},{timeout:10000});
  // Only the Employee ID, the name and the hours left the browser, and nothing was saved yet.
  expect(posts).toEqual([{apply:false,file:'ALL SITES HOUR WISE FILE.xlsx',siteCode:'WCL-MAJRI',rows:[
    {sheet:'MAJRI OB',row:2,employeeId:'CMPL1408',name:'FIRST MAN',hours:'12 hours'},
    {sheet:'MAJRI OB',row:3,employeeId:'CMPL1203',name:'SECOND MAN',hours:'8 hours'},
    {sheet:'GOURI POUNI OB',row:2,employeeId:'CMLL20287',name:'THIRD MAN',hours:'11 hours'}]}]);
  expect(dialog).toHaveTextContent('New IDs are added using the Excel work details and selected site.');
  expect(dialog).toHaveTextContent('New Employee IDs held for review: 1');
  expect(dialog).toHaveTextContent('Rows of the file left out: 1');
  // A name written differently is updated by Employee ID and only listed.
  expect(dialog).toHaveTextContent('Updated by Employee ID, name written differently: 1');
  expect(dialog).toHaveTextContent('Employee Master: SECAND MAN');
  expect(dialog).not.toHaveTextContent('A different name on this Employee ID');
  fireEvent.click(within(dialog).getByRole('button',{name:'Send Director OTP'}));
  const code=await within(dialog).findByLabelText('Director OTP');
  expect(posts.at(-1)).toMatchObject({apply:false,requestOtp:true});
  fireEvent.change(code,{target:{value:'123456'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Verify & apply'}));
  await waitFor(()=>expect(posts).toHaveLength(3));
  expect(posts[2].apply).toBe(true);
  expect(posts[2].rows).toEqual(posts[0].rows);
  expect(await screen.findByText(/Working Hours updated for 2 employees\. 0 new employees added\. 0 already had the same hours\./)).toBeInTheDocument();
},20000);

it('previews additions after choosing a site and enables apply when no existing hours need updating',async()=>{
  const posts:{apply:boolean;siteCode:string;rows:unknown[]}[]=[],done=vi.fn();
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    const input=JSON.parse(String(options?.body));posts.push(input);
      if(input.requestOtp)return Response.json({approvalId:'batch',sentTo:['Manish Chadda'],expires:new Date(Date.now()+900000).toISOString()});
    return Response.json({applied:input.apply,rows:3,people:3,updated:0,same:2,added:input.siteCode?1:0,duplicates:0,
      held:{notFound:input.siteCode?0:1,twoLines:0,twoHours:0},lists:{notFound:[],twoLines:[],twoHours:[]},listLimit:300,
      siteOptions:[{code:'WCL-MAJRI',label:'Majri OB'},{code:'WCL-SASTI',label:'Sasti OB'}],
      addedList:input.siteCode?[{employeeId:'CMLL20287',name:'THIRD MAN',site:'Majri OB',hours:'11 hours'}]:[]});
  }));
  render(<WorkingHoursImport grant="test" onDone={done}/>);
  fireEvent.change(screen.getByLabelText('Update Working Hours from Excel'),{target:{files:[hourWiseFile()]}});
  const dialog=await screen.findByRole('dialog',{name:'Update Working Hours'});
  expect(within(dialog).getByRole('button',{name:'Apply 0 updates and 0 additions'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Site for new employees'),{target:{value:'WCL-MAJRI'}});
  const apply=await screen.findByRole('button',{name:'Apply 0 updates and 1 addition'});
  expect(apply).toBeEnabled();expect(posts.every(post=>!post.apply)).toBe(true);
  expect(dialog).toHaveTextContent('CMLL20287 · THIRD MAN · Majri OB · 11 hours');
  fireEvent.click(apply);
  await waitFor(()=>expect(done).toHaveBeenCalledWith(expect.stringContaining('1 new employee added')));
  expect(posts.at(-1)?.siteCode).toBe('WCL-MAJRI');expect(posts.at(-1)?.apply).toBe(true);
  expect(posts.at(-1)?.rows).toEqual(posts[0].rows);
});

it('imports working hours with filter: only the chosen Employee IDs are checked and applied, each with all its lines',async()=>{
  const posts:{apply:boolean;rows:{employeeId:string;sheet:string}[]}[] = [];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (url.endsWith('/employee-master-working-hours')) {
      const input = JSON.parse(String(options?.body));
      posts.push(input);
      if(input.requestOtp)return Response.json({approvalId:'batch',sentTo:['Manish Chadda'],expires:new Date(Date.now()+900000).toISOString()});
      return Response.json({applied:input.apply,rows:input.rows.length,people:input.rows.length,updated:input.rows.length,same:0,registerLines:1,joinedEmployees:0,
        held:{notFound:0,twoLines:0,twoHours:0},listLimit:300,lists:{notFound:[],twoLines:[],twoHours:[]}});
    }
    return Response.json({rows:[],total:0,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:true});
  }));
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([['EMPLOYEE ID',"EMPLOYEE'S NAME",'Shift Time'],
    ['CMPL1408','FIRST MAN','12 hrs'],['CMPL1203','SECOND MAN','8 hrs']]),'MAJRI OB');
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([['EMPLOYEE ID','NAME','Shift Hours'],
    ['CMLL1408','FIRST MAN','12 hrs'],['CMLL20287','THIRD MAN','11 hrs']]),'GOURI POUNI OB');
  const bytes = write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
  const file = Object.assign(new File([bytes],'hours.xlsx'),{arrayBuffer:async()=>bytes});
  const done = vi.fn();
  render(<WorkingHoursImport grant={'a'.repeat(43)} siteCode="WCL-MAJRI" onDone={done}/>);
  fireEvent.change(screen.getByLabelText('Update Working Hours from Excel'),{target:{files:[file]}});
  const dialog = await screen.findByRole('dialog',{name:'Update Working Hours'},{timeout:10000});
  expect(posts).toHaveLength(1);
  expect(within(dialog).getByText(/3 Employee IDs chosen · 4 of 4 lines shown/)).toBeInTheDocument();

  // Search the Majri sheet: its two IDs are chosen, and CMLL1408 on the Gouri sheet comes with CMPL1408.
  fireEvent.change(within(dialog).getByRole('searchbox'),{target:{value:'majri'}});
  expect(within(dialog).getByText(/2 Employee IDs chosen · 2 of 4 lines shown/)).toBeInTheDocument();
  expect(within(dialog).getByRole('button',{name:/Send Director OTP/})).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('checkbox',{name:'Apply CMPL1203 SECOND MAN'}));
  fireEvent.click(within(dialog).getByRole('button',{name:'Check chosen lines'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({apply:false});
  expect(posts[1].rows.map(row=>`${row.sheet} ${row.employeeId}`)).toEqual(['MAJRI OB CMPL1408','GOURI POUNI OB CMLL1408']);

  fireEvent.click(await within(dialog).findByRole('button',{name:'Send Director OTP'}));
  const code=await within(dialog).findByLabelText('Director OTP');
  expect(posts.at(-1)).toMatchObject({apply:false,requestOtp:true});
  fireEvent.change(code,{target:{value:'123456'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Verify & apply'}));
  await waitFor(()=>expect(posts).toHaveLength(4));
  expect(posts[3].apply).toBe(true);
  expect(posts[3].rows).toEqual(posts[1].rows);
  await waitFor(()=>expect(done).toHaveBeenCalledWith(expect.stringContaining('2 Employee IDs were left out by the filters.')));
},20000);

// The one Import of Employee Master (owner, 23 Dec 2026): a sheet with no Employee ID heading is handed to this reader.
it('opens the hour-wise sheet that the one Import handed over, and says so on the page',async()=>{
  const posts:{url:string;body:Record<string,unknown>}[] = [];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='POST') {
      const body = JSON.parse(String(options.body));
      posts.push({url,body});
      if (url.endsWith('/employee-master-working-hours')) return Response.json({applied:false,rows:1,people:1,updated:1,same:0,registerLines:1,joinedEmployees:0,
        held:{notFound:0,twoLines:0,twoHours:0},listLimit:300,nameDiffers:0,nameDiffersList:[],lists:{notFound:[],twoLines:[],twoHours:[]}});
      return Response.json({canPoint:false,headings:[]});
    }
    return Response.json({rows:[{id:'employee-1',name:'THIRD MAN',employeeId:'CMLL20287',site:'Majri OB'}],total:1,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:true});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('THIRD MAN');
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  const box = within(screen.getByRole('dialog',{name:'Import employees from Excel'}));
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([['SL.NO','EMO ID','CMLL ID','NAME','Shift Hours'],[1,20287,'CMLL20287','THIRD MAN','11 Hrs Day']]),'GOURI POUNI OB');
  const bytes = write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
  fireEvent.change(box.getByLabelText('Excel file of employees'),{target:{files:[Object.assign(new File([bytes],'hours.xlsx'),{arrayBuffer:async()=>bytes})]}});
  await box.findByText(/Read as an/);
  fireEvent.click(box.getByRole('button',{name:'Next'}));
  expect(await screen.findByRole('dialog',{name:'Update Working Hours'},{timeout:10000})).toBeVisible();
  expect(screen.getByText('Read as an hour-wise sheet: only the Working Hours of each Employee ID are read.')).toBeInTheDocument();
  const sent = posts.find(post=>post.url.endsWith('/employee-master-working-hours'))!;
  expect(sent.body).toMatchObject({apply:false,rows:[{employeeId:'CMLL20287'}]});
},20000);
