import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {useRef} from 'react';
import {JoiningAadhaarAlert,JoiningFormDone,joiningFormRows} from './JoiningFormDone';

afterEach(()=>{cleanup();sessionStorage.clear();vi.restoreAllMocks();});

function Form(){const form=useRef<HTMLFormElement>(null);return <form ref={form}><input aria-label="Aadhaar" name="Aadhaar No."/><JoiningAadhaarAlert form={form}/></form>;}

describe('joining form',()=>{
  it('warns when a typed Aadhaar already belongs to an employee',async()=>{
    sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
    const fetch=vi.spyOn(window,'fetch').mockImplementation(async()=>Response.json({matches:[],employees:[{code:'CMLL100',name:'Ravi',site:'Majri OC',status:'LEFT'}]}));
    render(<Form/>);
    fireEvent.input(screen.getByLabelText('Aadhaar'),{target:{value:'12341234123'}});
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.input(screen.getByLabelText('Aadhaar'),{target:{value:'123412341234'}});
    await waitFor(()=>expect(screen.getByRole('alertdialog')).toHaveTextContent('CMLL100 · Ravi · Majri OC · LEFT'));
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent('123412341234');
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('offers the filled form and Edit Employee Master, and says why an edit is locked',async()=>{
    const onEdit=vi.fn(async()=>{throw new Error('CMLL100 is waiting for approval, so it cannot be edited yet.');});
    render(<JoiningFormDone done={{code:'CMLL100',name:'Ravi',officeData:{}}} onEdit={onEdit} onClose={()=>{}}/>);
    expect(screen.getByRole('button',{name:'Download joining form'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Edit Employee Master'}));
    await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('waiting for approval'));
  });
  it('prints only the filled fields',()=>{
    expect(joiningFormRows({'Full Name *':'Ravi','PAN No.':'','Family Member Name':['A','B']})).toEqual([['Full Name','Ravi'],['Family Member Name','A · B']]);
  });
});
