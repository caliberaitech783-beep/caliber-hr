import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {HolidaySites} from './HolidaySites';
afterEach(()=>vi.unstubAllGlobals());

it('shows the four requested WCL OC site names while preserving existing filter values',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json([{name:'WCL',sites:[
  {name:'Sasti',displayName:'Sasti OC',aliases:[]},{name:'Majri',displayName:'Majri OC',aliases:[]},
  {name:'Dhoptala',displayName:'Dhoptala OC',aliases:[]},{name:'Gauri Pauni OC',displayName:'Gauri Pauni OC',aliases:[]}
 ]}])));
 const select=vi.fn();render(<HolidaySites grant="g" writable group="WCL" site="" select={select}/>);
 const list=screen.getByLabelText('Holiday site');
 await waitFor(()=>expect(within(list).getAllByRole('option').map(option=>option.textContent)).toEqual(['All sites','Sasti OC','Majri OC','Dhoptala OC','Gauri Pauni OC']));
 fireEvent.change(list,{target:{value:'Sasti'}});expect(select).toHaveBeenCalledWith('WCL','Sasti');
});
