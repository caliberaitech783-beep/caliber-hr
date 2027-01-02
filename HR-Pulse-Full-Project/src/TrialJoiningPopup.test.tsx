import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import TrialJoiningPopup from './TrialJoiningPopup';
import {api} from './api';

vi.mock('./api',()=>({api:vi.fn()}));
afterEach(()=>{cleanup();sessionStorage.clear();vi.mocked(api).mockReset();});

test('Site HR is asked to complete the joining of a cleared candidate',async()=>{
 vi.mocked(api).mockResolvedValue({rows:[{formNo:'TF/2026-27/014',name:'Sample Driver',site:'Sasti OB',employeeCode:''}]});
 const onOpen=vi.fn();render(<TrialJoiningPopup grant="g" onOpen={onOpen}/>);
 expect(await screen.findByText('Sample Driver')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Open Trial Form'}));
 expect(onOpen).toHaveBeenCalled();
 const button=screen.getByRole('button',{name:/1 trial joining to complete/});
 expect(button.classList.contains('addition-popup-chip')).toBe(false);
 expect(button.textContent).toBe('Trial Joining1');
 fireEvent.click(button);
 expect(screen.getByRole('dialog')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Later'}));
 expect(screen.queryByRole('dialog')).toBeNull();
 expect(onOpen).toHaveBeenCalledTimes(1);
});

test('nothing shows when nobody is waiting',async()=>{
 vi.mocked(api).mockResolvedValue({rows:[]});
 const {container}=render(<TrialJoiningPopup grant="g" onOpen={()=>{}}/>);
 await Promise.resolve();
 expect(container.textContent).toBe('');
});
