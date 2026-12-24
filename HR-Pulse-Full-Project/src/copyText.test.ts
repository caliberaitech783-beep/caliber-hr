import {afterEach,expect,it,vi} from 'vitest';
import {copyText} from './copyText';

/* Copy inside the Caliber Pulse-II window, where the clipboard API is refused (owner, 24 Dec 2026). */
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

it('copies with the old way at once, without the clipboard API',async()=>{
  const seen:string[]=[];
  (document as unknown as {execCommand:(c:string)=>boolean}).execCommand=(command:string)=>{seen.push(command+':'+(document.activeElement as HTMLTextAreaElement).value);return true;};
  const write=vi.fn(async()=>{throw new Error('not allowed');});
  vi.stubGlobal('navigator',{clipboard:{writeText:write}});
  expect(await copyText('JH0220130073721')).toBe(true);
  expect(seen).toEqual(['copy:JH0220130073721']);
  expect(write).not.toHaveBeenCalled();
  expect(document.querySelector('textarea')).toBeNull();
});

it('falls back to the clipboard API, and says false when neither works',async()=>{
  (document as unknown as {execCommand:()=>boolean}).execCommand=()=>false;
  const write=vi.fn(async()=>undefined);
  vi.stubGlobal('navigator',{clipboard:{writeText:write}});
  expect(await copyText('12-03-1993')).toBe(true);
  expect(write).toHaveBeenCalledWith('12-03-1993');
  vi.stubGlobal('navigator',{clipboard:{writeText:async()=>{throw new Error('no');}}});
  expect(await copyText('x')).toBe(false);
});

it('names the state and Sarathi code of a licence, and none for an unknown one',async()=>{
  const {dlState,sarathiState}=await import('./ParivahanCheck');
  expect([dlState('JH02 20130073721'),sarathiState('JH02 20130073721')]).toEqual(['Jharkhand','JH']);
  expect([dlState('OR-05 123'),sarathiState('OR-05 123'),sarathiState('TS09 1'),sarathiState('MP66R-2021-0114372')]).toEqual(['Odisha','OD','TG','MP']);
  expect([dlState('XX12 1'),sarathiState('XX12 1')]).toEqual(['','']);
});
