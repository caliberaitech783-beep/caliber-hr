import {describe,it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';

const api=vi.fn();
vi.mock('./api',async original=>({...(await original<typeof import('./api')>()),api:(...args:unknown[])=>api(...args)}));

const leaves=[
  {id:'a',version:3,code:'LR-1',employeeCode:'CMLL1457',employeeName:'RAJEEV RATAN SINGH',site:'Majri OB',fromDate:'2026-11-01',toDate:'2026-11-15',days:15,reason:'Approved leave (Excel import)',importedFrom:'Majri.xlsx'},
  {id:'b',version:1,code:'LR-2',employeeCode:'CMLL6824',employeeName:'VIVEKANAND KUMAR',site:'Majri OB',fromDate:'2026-11-21',toDate:'2026-11-25',days:5,reason:'Approved leave (Excel import)',importedFrom:'Majri.xlsx'},
];

describe('Cancel approved leave',()=>{
  beforeEach(()=>api.mockReset());

  it('lists the approved leave, needs a reason, and cancels only the ticked leaves',async()=>{
    const {default:ApprovedLeaveCancel}=await import('./ApprovedLeaveCancel');
    api.mockResolvedValueOnce({leaves,more:false}).mockResolvedValueOnce({cancelled:1,codes:['LR-1']});
    const notice=vi.fn(),done=vi.fn();
    render(<ApprovedLeaveCancel grant="g" notice={notice} done={done}/>);
    fireEvent.click(screen.getByRole('button',{name:'Cancel approved leave'}));
    const dialog=await screen.findByRole('dialog',{name:'Cancel approved leave: Approved leave'});
    expect(api).toHaveBeenCalledWith('g','leave-cancel','POST',{list:true},60000);
    expect(dialog.textContent).toContain('RAJEEV RATAN SINGH');
    expect(dialog.textContent).not.toMatch(/Import \d/);
    fireEvent.click(screen.getByRole('checkbox',{name:/LR-2/}));
    fireEvent.click(screen.getByRole('button',{name:'Cancel 1 leave'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/5 letters at least/);
    expect(api).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByRole('textbox',{name:'Reason for cancelling'}),{target:{value:'Imported by mistake'}});
    fireEvent.click(screen.getByRole('button',{name:'Cancel 1 leave'}));
    await waitFor(()=>expect(notice).toHaveBeenCalledWith('1 approved leave cancelled'));
    expect(api).toHaveBeenLastCalledWith('g','leave-cancel','POST',{apply:true,reason:'Imported by mistake',leaves:[{id:'a',version:3}]},120000);
    expect(done).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so when there is nothing to cancel',async()=>{
    const {default:ApprovedLeaveCancel}=await import('./ApprovedLeaveCancel');
    api.mockResolvedValueOnce({leaves:[],more:false});
    const notice=vi.fn();
    render(<ApprovedLeaveCancel grant="g" notice={notice} done={vi.fn()}/>);
    fireEvent.click(screen.getByRole('button',{name:'Cancel approved leave'}));
    await waitFor(()=>expect(notice).toHaveBeenCalledWith('There is no approved leave at your sites to cancel.'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
