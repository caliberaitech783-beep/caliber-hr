import {describe, expect, it} from 'vitest';
import {reviewTrial} from './reviewQueue';
import {otpPanel, type OtpGroup} from './views';

/* Owner, 5 Dec 2026 ("fix the same in the trial form's Directors' OTP too"): each OTP box is its own field that the
   browser is told not to fill, so a number is never put into the box of another batch. */
const trial=(id:string,formNo:string,name:string)=>reviewTrial({id,formNo,site:'Jayant OB East',resultAt:'2026-11-21T06:51:00Z',
  fields:{Result:'PASS','Name of candidate':name,'Mobile no.':'9876543210'}})!;
const group=(key:string,rows:ReturnType<typeof trial>[]):OtpGroup=>({key,reviewer:'director',rows,expires:'2026-12-05T14:30:00Z',busy:false});

describe('trial Directors\' OTP boxes',()=>{
  it('every batch has its own OTP box, not filled by the browser',()=>{
    const page=document.createElement('div');
    page.innerHTML=otpPanel([group('director:B-1',[trial('t1','TF/2026-27/0041','Amit Kumar')]),group('director:B-2',[trial('t2','TF/2026-27/0042','Sumit Kumar Jha')])]);
    const boxes=[...page.querySelectorAll<HTMLInputElement>('input[data-otp-code]')];
    expect(boxes.map(box=>box.name)).toEqual(['trial-otp-director:B-1','trial-otp-director:B-2']);
    expect(boxes.every(box=>box.getAttribute('autocomplete')==='off')).toBe(true);
    expect(boxes.map(box=>box.value)).toEqual(['','']);
    expect(boxes.map(box=>box.getAttribute('aria-label'))).toEqual(['OTP from Directors for Amit Kumar','OTP from Directors for Sumit Kumar Jha']);
  });
  it('a batch whose OTP was not requested yet has no box',()=>{
    const page=document.createElement('div');
    page.innerHTML=otpPanel([{...group('director:B-3',[trial('t3','TF/2026-27/0043','Ravi Kumar')]),expires:''}]);
    expect(page.querySelector('input[data-otp-code]')).toBeNull();
    expect(page.textContent).toContain('Request OTP from Directors');
  });
});
