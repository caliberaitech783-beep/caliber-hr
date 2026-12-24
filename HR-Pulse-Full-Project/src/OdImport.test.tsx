import {describe,it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {odSheetLines,odExportRows,OD_EXPORT_HEADINGS,OD_TEMPLATE_HEADINGS} from './odExcel';
import type {RecordRow} from './api';

const api=vi.fn();
vi.mock('./api',async original=>({...(await original<typeof import('./api')>()),api:(...args:unknown[])=>api(...args)}));
const downloadExcel=vi.fn();
vi.mock('./excelFiles',async original=>({...(await original<typeof import('./excelFiles')>()),downloadExcel:(...args:unknown[])=>downloadExcel(...args)}));
const sheet=vi.fn();
vi.mock('./odExcel',async original=>({...(await original<typeof import('./odExcel')>()),readOdSheet:(...args:unknown[])=>sheet(...args)}));

describe('reading an OD sheet',()=>{
  it('finds the headings by name, skips blank lines and numbers lines as Excel does',()=>{
    const lines=odSheetLines([['OD import'],['Emp Code','Name','From Date','To Date','Place to visit','Purpose','Site','Extra'],['CMLL0101','Ramesh','01-12-2026','2026-12-02','Nagpur','Medical','Majri OB','x'],['','','','','',''],[' 500 ','','2026-12-05','','HO','Audit']]);
    expect(lines).toEqual([
      expect.objectContaining({line:3,employeeId:'CMLL0101',employeeName:'Ramesh',fromDate:'01-12-2026',toDate:'2026-12-02',visitLocation:'Nagpur',purpose:'Medical',site:'Majri OB'}),
      expect.objectContaining({line:5,employeeId:'500',fromDate:'2026-12-05',toDate:'',visitLocation:'HO',purpose:'Audit'}),
    ]);
    expect(()=>odSheetLines([['Name','From date']])).toThrow(/no Employee ID heading/);
    expect(()=>odSheetLines([['Employee ID','From date','Purpose']])).toThrow(/no Place to visit heading/);
    expect(odSheetLines([OD_TEMPLATE_HEADINGS])).toEqual([]);
  });

  it('exports each OD with readable names and its approval steps',async()=>{
    const row={id:'1',kind:'outDutyRequests',code:'OD12/2026',name:'Ramesh',status:'PENDING',version:2,updated_at:'2026-12-01T05:00:00Z',
      data:{employeeId:'reg-1',empCode:'CMPL101',name:'Ramesh Yadav',companyId:'c1',siteId:'s1',department:'Operations',designation:'Dumper Operator',outDutyDate:'2026-12-02',toDate:'2026-12-03',visitLocation:'Nagpur',purpose:'Medical',authorityName:'R. Kumar',authoritySignature:'S. Rao'},
      progress:{state:'PENDING',stage:1,steps:[{label:'HOD (concerned)',at:'2026-12-01T06:00:00Z'},{label:'Regional HR'}]}} as unknown as RecordRow;
    const byId=new Map([['c1',{id:'c1',kind:'companies',code:'CMLL',name:'Caliber Mining and Logistics Limited'}],['s1',{id:'s1',kind:'sites',code:'MAJ',name:'Majri OB'}]]);
    const [line]=odExportRows([row],byId);
    expect(Object.keys(line)).toEqual(OD_EXPORT_HEADINGS);
    const {excelBuffer}=await import('./excelFiles');
    const {read,utils}=await import('xlsx');
    const bytes=await excelBuffer(OD_EXPORT_HEADINGS,[line]);
    const book=read(new Uint8Array(bytes),{type:'array'});
    const [headers,values]=utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1});
    const column=headers.indexOf('Place to visit')+1;
    expect(headers[column]).toBe('Purpose of out duty');
    expect(values[column]).toBe('Medical');
    expect(line).toMatchObject({'OD reference':'OD12/2026','Employee ID':'CMPL101','Employee name':'Ramesh Yadav','Company':'Caliber Mining and Logistics Limited','Site':'Majri OB','Duty type':'On duty','From date':'02-12-2026','To date':'03-12-2026','Reporting to':'S. Rao','Status':'PENDING','Approval':'Pending · step 3 of 3'});
    expect(line['Approval steps']).toMatch(/^Submitted ✓ → HOD \(concerned\) ✓ .+ → Regional HR \(waiting\)$/);
  });
});

describe('Import OD requests',()=>{
  beforeEach(()=>{api.mockReset();downloadExcel.mockReset();sheet.mockReset();});
  const read=[{line:2,employeeId:'CMLL0101',fromDate:'2026-12-02'},{line:3,employeeId:'999',fromDate:'2026-12-02'},{line:4,employeeId:'500',fromDate:'2026-12-04'}];
  const placed=[
    {line:2,ok:true,employeeCode:'CMPL101',employeeName:'Ramesh Yadav',site:'Majri OB',department:'Operations',designation:'Dumper Operator',dutyType:'On duty',fromDate:'2026-12-02',toDate:'2026-12-03',visitLocation:'Nagpur',purpose:'Medical',authorityName:'',reportingTo:'S. Rao',route:'HOD (concerned) → Regional HR'},
    {line:3,ok:false,reason:'Employee ID 999 is not in Employee Master in your sites (or has left)',employeeCode:'999',employeeName:'',site:''},
    {line:4,ok:true,employeeCode:'CMLL0500',employeeName:'Anil Joined',site:'Majri OB',department:'Admin',designation:'Clerk',dutyType:'On duty',fromDate:'2026-12-04',toDate:'2026-12-04',visitLocation:'HO',purpose:'Audit',authorityName:'',reportingTo:'',route:'HOD (concerned) → Regional HR'},
  ];

  it('checks the file on the server, lists what cannot be placed, and sends only the ticked lines to be submitted',async()=>{
    const {default:OdImport}=await import('./OdImport');
    sheet.mockResolvedValue(read);
    api.mockResolvedValueOnce({lines:placed}).mockResolvedValueOnce({submitted:1,codes:['OD5/2026'],drafts:[],held:[]});
    const notice=vi.fn(),done=vi.fn();
    render(<OdImport grant="g" notice={notice} done={done} siteId="s1" siteName="Majri OC"/>);
    expect(screen.getByRole('heading',{name:'Bulk import OD requests · Majri OC'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Download template/}));
    expect(downloadExcel).toHaveBeenCalledWith('od-requests-template.xlsx',OD_TEMPLATE_HEADINGS,[]);
    fireEvent.change(screen.getByLabelText('Choose OD Excel'),{target:{files:[new File(['x'],'od.xlsx')]}});
    const dialog=await screen.findByRole('dialog',{name:'Import with filter: OD requests'});
    expect(api).toHaveBeenCalledWith('g','od-import','POST',{siteId:'s1',lines:read},60000);
    expect(within(dialog).getByText(/1 line cannot be imported/)).toBeTruthy();
    expect(within(dialog).getByText(/is not in Employee Master/)).toBeTruthy();
    expect(within(dialog).getByText('Ramesh Yadav')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox',{name:/Import 4 CMLL0500/}));
    fireEvent.click(within(dialog).getByRole('button',{name:'Import 1 OD request'}));
    await waitFor(()=>expect(done).toHaveBeenCalled());
    expect(api).toHaveBeenLastCalledWith('g','od-import','POST',{apply:true,siteId:'s1',lines:[read[0]]},300000);
    expect(notice).toHaveBeenCalledWith('1 OD request submitted for approval; 1 left out by the filters');
  });

  it('says why when no line can be imported, and lists drafts the route refused',async()=>{
    const {default:OdImport}=await import('./OdImport');
    sheet.mockResolvedValue([read[1]]);
    api.mockResolvedValueOnce({lines:[placed[1]]});
    render(<OdImport grant="g" notice={()=>{}} done={()=>{}} siteId="s1" siteName="Majri OC"/>);
    fireEvent.change(screen.getByLabelText('Choose OD Excel'),{target:{files:[new File(['x'],'od.xlsx')]}});
    expect((await screen.findByRole('alert')).textContent).toMatch(/None of the 1 lines can be imported: Employee ID 999/);
    expect(screen.queryByRole('dialog')).toBeNull();

    sheet.mockResolvedValue([read[0]]);
    api.mockResolvedValueOnce({lines:[placed[0]]}).mockResolvedValueOnce({submitted:0,codes:[],drafts:[{line:2,code:'OD6/2026',reason:'Configure the HOD (concerned)'}],held:[]});
    fireEvent.change(screen.getByLabelText('Choose OD Excel'),{target:{files:[new File(['x'],'od.xlsx')]}});
    fireEvent.click(await screen.findByRole('button',{name:'Import 1 OD request'}));
    expect(await screen.findByText(/OD6\/2026 kept as a draft, not submitted: Configure the HOD/)).toBeTruthy();
  });
});
