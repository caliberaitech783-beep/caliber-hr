import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {utils,write} from 'xlsx';
import {Records} from './Modules';
afterEach(()=>vi.unstubAllGlobals());
it('loads an Excel template, shows its lines with filters and submits only the lines shown and ticked',async()=>{
 let submitted:unknown;
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  if(options?.method==='POST'){submitted=JSON.parse(String(options.body));return Response.json({imported:1});}
  return Response.json(url.endsWith('/lookups')?[]:{rows:[],total:0,page:1,pageSize:50});
 }));
 const module={title:'Leave Types',menu:'Master Configuration',canWrite:true,fields:[{key:'code',label:'Code',type:'text'},{key:'name',label:'Name',type:'text'}]};
 render(<Records grant="test" kind="leaveTypes" module={module} notice={()=>{}}/>);
 await screen.findByText('No records found');
 fireEvent.click(screen.getByRole('button',{name:'Import Excel'}));
 const input=screen.getByLabelText('Choose Excel');expect(input).toHaveAttribute('accept',expect.stringContaining('.xlsx'));
 const workbook=utils.book_new();utils.book_append_sheet(workbook,utils.aoa_to_sheet([['Code','Name'],['EL','Earned Leave'],['CL','Casual Leave']]),'Data');
 const bytes=write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer,file=new File([bytes],'leave-types.xlsx');
 Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
 fireEvent.change(input,{target:{files:[file]}});
 const preview=await screen.findByRole('dialog',{name:'Import with filter: Leave Types'});expect(submitted).toBeUndefined();
 expect(within(preview).getAllByRole('columnheader').map(header=>header.textContent)).toEqual(['Import','Code','Name']);
 fireEvent.change(within(preview).getByRole('searchbox'),{target:{value:'leave'}});
 fireEvent.click(within(preview).getByRole('checkbox',{name:'Import CL Casual Leave'}));
 fireEvent.click(within(preview).getByRole('button',{name:'Import 1 line'}));
 await waitFor(()=>expect(submitted).toEqual({records:[{code:'EL',name:'Earned Leave'}]}));
 await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Import with filter: Leave Types'})).toBeNull());
});

it('clears retained list filters after a holiday import so the saved holiday is shown',async()=>{
 let imported=false;
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  if(options?.method==='POST'){imported=true;return Response.json({imported:1});}
  if(url.endsWith('/lookups')||url.endsWith('/holiday-groups'))return Response.json([]);
  const hidden=url.includes('year=2025');
  const row={id:'holiday',code:'PH-2026',name:'Public holiday',data:{date:'2026-12-25',siteId:'',holidayType:'Public'},status:'PENDING',version:1,updated_at:'2026-12-02T12:00:00Z'};
  return Response.json({rows:imported&&!hidden?[row]:[],total:imported&&!hidden?1:0,page:1,pageSize:50});
 }));
 const module={title:'Holidays',menu:'Holiday & Leave',canWrite:true,fields:[{key:'code',label:'Holiday code',type:'text'},{key:'name',label:'Holiday name',type:'text'},{key:'date',label:'Date',type:'date'},{key:'siteId',label:'Site ID',type:'text'},{key:'holidayType',label:'Holiday type',type:'text'}]};
 render(<Records grant="test" kind="holidays" module={module} filters={[{key:'year',label:'Year',type:'number'}]} notice={()=>{}}/>);
 await screen.findByText('No records found');
 fireEvent.change(screen.getByLabelText('Year'),{target:{value:'2025'}});
 fireEvent.click(screen.getByRole('button',{name:'Import Excel'}));
 const workbook=utils.book_new();utils.book_append_sheet(workbook,utils.aoa_to_sheet([['Holiday code','Holiday name','Date','Site ID','Holiday type'],['PH-2026','Public holiday','25-12-2026','','Public']]),'Data');
 const bytes=write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer,file=new File([bytes],'holidays.xlsx');
 Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
 fireEvent.change(screen.getByLabelText('Choose Excel'),{target:{files:[file]}});
 const preview=await screen.findByRole('dialog',{name:'Import with filter: Holidays'});
 fireEvent.click(within(preview).getByRole('button',{name:'Import 1 line'}));
 await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Import with filter: Holidays'})).toBeNull());
 expect(await screen.findByText('Public holiday')).toBeInTheDocument();
 expect(screen.getByLabelText('Year')).toHaveValue(null);
});
