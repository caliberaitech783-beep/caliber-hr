import {describe,it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {leaveSheetLines,LEAVE_TEMPLATE_HEADINGS} from './leaveExcel';

const api=vi.fn();
vi.mock('./api',async original=>({...(await original<typeof import('./api')>()),api:(...args:unknown[])=>api(...args)}));
const downloadExcel=vi.fn();
vi.mock('./excelFiles',async original=>({...(await original<typeof import('./excelFiles')>()),downloadExcel:(...args:unknown[])=>downloadExcel(...args)}));
const sheet=vi.fn();
vi.mock('./leaveExcel',async original=>({...(await original<typeof import('./leaveExcel')>()),readLeaveSheet:(...args:unknown[])=>sheet(...args)}));

describe('reading a leave sheet',()=>{
  it("reads a site's leave sheet by its headings and retains every supplied Excel field",()=>{
    const lines=leaveSheetLines([
      ['SL. No','FORM A NO','EMPLOYEE ID','D.O.J','EMPLOYEE\'S NAME','FATHER\'S NAME','DESIGNATION','DEPARTMENT','Leave From Date',' to Date','Approved Leave'],
      [1,6,'CMPL1203','2023-12-19','BINOD KUMAR PANDEY','BHULAN PANDEY','TIME KEEPER','MANWAY','2026-11-02','2026-11-11',10],
      ['','','','','','','','','','',''],
    ]);
    expect(lines).toEqual([{line:2,employeeId:'CMPL1203',employeeName:'BINOD KUMAR PANDEY',company:'',site:'',leaveType:'',period:'',fromDate:'2026-11-02',toDate:'2026-11-11',days:'10',halfDay:'',reason:'',chargeHandedOverTo:'',department:'MANWAY',designation:'TIME KEEPER',fields:{
      'SL. No':'1','FORM A NO':'6','EMPLOYEE ID':'CMPL1203','D.O.J':'2023-12-19',"EMPLOYEE'S NAME":'BINOD KUMAR PANDEY',"FATHER'S NAME":'BHULAN PANDEY',
      DESIGNATION:'TIME KEEPER',DEPARTMENT:'MANWAY','Leave From Date':'2026-11-02','to Date':'2026-11-11','Approved Leave':'10',
    }}]);
    expect(()=>leaveSheetLines([['Name','From date']])).toThrow(/no Employee ID heading/);
    expect(()=>leaveSheetLines([['Employee ID','Name']])).toThrow(/no Leave From Date heading/);
    expect(leaveSheetLines([LEAVE_TEMPLATE_HEADINGS])).toEqual([]);
  });
});

describe('Import approved leave',()=>{
  beforeEach(()=>{api.mockReset();downloadExcel.mockReset();sheet.mockReset();});
  const read=[{line:2,employeeId:'CMPL1203',fromDate:'2026-11-02',toDate:'2026-11-11',days:'10'},{line:3,employeeId:'999',fromDate:'2026-11-02'},{line:4,employeeId:'CMPL1155',fromDate:'2026-11-04',toDate:'2026-11-11',days:'8'}];
  const placed=[
    {line:2,ok:true,employeeCode:'CMPL1203',employeeName:'Binod Kumar Pandey',site:'Majri OB',department:'Manway',designation:'Time Keeper',fromDate:'2026-11-02',toDate:'2026-11-11',days:10},
    {line:3,ok:false,reason:'Employee ID 999 is not in Employee Master in your sites (or has left)',employeeCode:'999',employeeName:'',site:''},
    {line:4,ok:true,employeeCode:'CMPL1155',employeeName:'Vinay Singh',site:'Majri OB',department:'Maintenance',designation:'Drill Supervisor',fromDate:'2026-11-04',toDate:'2026-11-11',days:8},
  ];

  it('checks the file on the server, lists what cannot be placed, and saves only the ticked lines with the file name',async()=>{
    const {default:ApprovedLeaveImport}=await import('./ApprovedLeaveImport');
    sheet.mockResolvedValue(read);
    api.mockResolvedValueOnce({lines:placed}).mockResolvedValueOnce({imported:1,codes:['LR-1'],held:[]});
    const notice=vi.fn(),done=vi.fn();
    render(<ApprovedLeaveImport grant="g" notice={notice} done={done}/>);
    fireEvent.click(screen.getByRole('button',{name:/Download template/}));
    expect(downloadExcel).toHaveBeenCalledWith('approved-leave-template.xlsx',LEAVE_TEMPLATE_HEADINGS,[]);
    fireEvent.change(screen.getByLabelText('Choose approved leave Excel'),{target:{files:[new File(['x'],'Leave Details Majri OB Nov-26.xlsx')]}});
    const dialog=await screen.findByRole('dialog',{name:'Import with filter: Approved leave'});
    expect(api).toHaveBeenCalledWith('g','leave-import','POST',{lines:read},60000);
    expect(within(dialog).getByText(/is not in Employee Master/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox',{name:/Import 4 CMPL1155/}));
    fireEvent.click(within(dialog).getByRole('button',{name:'Import 1 leave'}));
    await waitFor(()=>expect(done).toHaveBeenCalled());
    expect(api).toHaveBeenLastCalledWith('g','leave-import','POST',{apply:true,fileName:'Leave Details Majri OB Nov-26.xlsx',lines:[read[0]]},300000);
    expect(notice).toHaveBeenCalledWith('1 approved leave imported, paid as working days; 1 left out by the filters');
  });

  it('says so and saves nothing when the server holds a chosen line',async()=>{
    const {default:ApprovedLeaveImport}=await import('./ApprovedLeaveImport');
    sheet.mockResolvedValue([read[0]]);
    api.mockResolvedValueOnce({lines:[placed[0]]}).mockResolvedValueOnce({imported:0,codes:[],held:[{line:2,reason:'Already has leave LR-9 (APPROVED) on these dates'}]});
    const done=vi.fn();
    render(<ApprovedLeaveImport grant="g" notice={()=>{}} done={done}/>);
    fireEvent.change(screen.getByLabelText('Choose approved leave Excel'),{target:{files:[new File(['x'],'l.xlsx')]}});
    fireEvent.click(await screen.findByRole('button',{name:'Import 1 leave'}));
    expect((await screen.findAllByText(/Already has leave LR-9/)).length).toBeGreaterThan(0);
    expect(done).not.toHaveBeenCalled();
  });
});
