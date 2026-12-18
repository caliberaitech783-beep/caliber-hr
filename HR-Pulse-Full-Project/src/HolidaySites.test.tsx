import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {HolidaySites} from './HolidaySites';
afterEach(()=>vi.unstubAllGlobals());

it('shows the WCL sites by the names of every location dropdown (15 Dec 2026) while preserving existing filter values',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json([{name:'WCL',sites:[
  {name:'Sasti',displayName:'Sasti OC',aliases:[]},{name:'Majri',displayName:'Majri OC',aliases:[]},
  {name:'Dhoptala',displayName:'Dhoptala OC',aliases:[]},{name:'Gauri Pauni OC',displayName:'Gauri Pauni OC',aliases:[]}
 ]}])));
 const select=vi.fn();render(<HolidaySites grant="g" writable group="WCL" site="" select={select}/>);
 const list=screen.getByLabelText('Holiday site');
 await waitFor(()=>expect(within(list).getAllByRole('option').map(option=>option.textContent)).toEqual(['All sites','Dhoptala OB 2nd','Gauri Pauni OB 2nd','Majri OB','Sasti OB']));
 fireEvent.change(list,{target:{value:'Sasti'}});expect(select).toHaveBeenCalledWith('WCL','Sasti');
});

it('deletes only the selected uploaded holiday document after confirmation',async()=>{
 const fetchMock=vi.fn()
  .mockResolvedValueOnce(Response.json([{name:'WCL',sites:[{name:'Sasti',displayName:'Sasti OC',aliases:[]}]}]))
  .mockResolvedValueOnce(Response.json([{id:'doc-1',name:'first.pdf'},{id:'doc-2',name:'keep.pdf'}]))
  .mockResolvedValueOnce(Response.json({deleted:true,id:'doc-1',name:'first.pdf'}))
  .mockResolvedValueOnce(Response.json([{id:'doc-2',name:'keep.pdf'}]));
 vi.stubGlobal('fetch',fetchMock);vi.stubGlobal('confirm',vi.fn(()=>true));
 render(<HolidaySites grant="g" writable group="WCL" site="Sasti" select={vi.fn()}/>);
 await screen.findByText('first.pdf');fireEvent.click(screen.getAllByRole('button',{name:'Delete'})[0]);
 await waitFor(()=>expect(screen.queryByText('first.pdf')).not.toBeInTheDocument());
 expect(screen.getByText('keep.pdf')).toBeInTheDocument();
 const [,request]=fetchMock.mock.calls[2];expect(request.method).toBe('POST');expect(JSON.parse(request.body)).toEqual({action:'delete'});
 expect(fetchMock.mock.calls[2][0]).toContain('holiday-documents?site=Sasti&id=doc-1');
});
