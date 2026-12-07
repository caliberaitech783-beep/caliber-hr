import '@testing-library/jest-dom/vitest';
import {render,screen,cleanup,fireEvent,act} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import UpdateBanner from './UpdateBanner';
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers();});

// Owner, 23 Nov 2026: an open page offers a reload when a new release is live, and never reloads by itself.
it('offers a reload only after the live release changes',async()=>{
 let commit='aaa';
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{expect(String(url)).toMatch(/release\.json$/);return Response.json({commit});}));
 vi.useFakeTimers();
 render(<UpdateBanner every={1000}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(1100);});
 expect(screen.queryByRole('status')).toBeNull();
 commit='bbb';
 await act(async()=>{await vi.advanceTimersByTimeAsync(1100);});
 expect(screen.getByRole('status')).toHaveTextContent('Update available. Reload now to get the update, or keep working: it will load the next time you sign in.');
 // Owner, 7 Dec 2026: Reload now asks first; No keeps the page and the notice.
 const ask=vi.fn(()=>false);vi.stubGlobal('confirm',ask);
 fireEvent.click(screen.getByRole('button',{name:'Reload now'}));
 expect(ask).toHaveBeenCalledWith('Unsaved entries on this page will be lost. Reload now?');
 expect(screen.getByRole('status')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Later'}));
 expect(screen.queryByRole('status')).toBeNull();
});

it('stays quiet when release.json is missing',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:404})));
 vi.useFakeTimers();
 render(<UpdateBanner every={1000}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(3100);});
 expect(screen.queryByRole('status')).toBeNull();
});
