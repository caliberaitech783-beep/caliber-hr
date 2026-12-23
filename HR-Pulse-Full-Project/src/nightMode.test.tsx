import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import App from './App';
import {readFileSync} from 'node:fs';

/* Night mode (owner, 19 Dec 2026: "the dark mode is not working properly"). Night is one rule on <html> for the whole
   app (night.css), remembered in the browser; before, only the top bar went dark. */
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();});
const open=async()=>{
 const profile={name:'Test user',actor:'test',permissions:{application:'HR',hrDesktopAccess:['Dashboard']}};
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43),profile}));
 vi.stubGlobal('fetch',async(url:string)=>new Response(JSON.stringify(url.endsWith('validate')?{profile}:url.endsWith('config')?{profile,modules:{}}:{counts:[],sites:[]})));
 const view=render(<App/>);await waitFor(()=>expect(screen.getByRole('button',{name:/^(Day|Night)$/})).not.toBeNull(),{timeout:15000});return view;
};
// 20 s: the workspace is a large lazy module, and the first load on a busy machine can take longer than the default 5 s.
it('turns the whole page to Night from <html>, remembers it, and gives Day back',{timeout:20000},async()=>{
 const view=await open(),root=document.documentElement;
 await waitFor(()=>expect(localStorage.getItem('hrPulse.night')).toBe('0'));   // the workspace's effect has run
 expect(root.classList.contains('hr-night')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Day'}));
 expect(root.classList.contains('hr-night')).toBe(true);expect(localStorage.getItem('hrPulse.night')).toBe('1');
 expect(view.container.querySelector('.app.night-mode')).not.toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Night'}));
 expect(root.classList.contains('hr-night')).toBe(false);expect(localStorage.getItem('hrPulse.night')).toBe('0');
});
it('opens in Night when Night was chosen before, and leaves the sign-in page alone once the workspace closes',{timeout:20000},async()=>{
 localStorage.setItem('hrPulse.night','1');
 const view=await open();
 // The workspace is loaded lazily and puts the class on <html> in an effect, which can run a moment after its button is
 // drawn: wait for it (on a busy build machine a plain check here failed at random).
 await waitFor(()=>expect(document.documentElement.classList.contains('hr-night')).toBe(true));
 view.unmount();expect(document.documentElement.classList.contains('hr-night')).toBe(false);
});
it('keeps the side menu, top bar, banners, photos and paper as by day',()=>{
 const nightCss=readFileSync('src/night.css','utf8'),trialCss=readFileSync('src/trial-workflow-preview/screen.css','utf8');
 const back=nightCss.split('\n').find((line:string)=>line.includes('contrast(1.25)'))||'';
 for(const kept of ['.app aside','.workspace-header','.dash-hero','.em-head','img','canvas','iframe'])expect(back).toContain(kept);
 expect(nightCss).toMatch(/html\.hr-night\{filter:invert\(\.9\) hue-rotate\(180deg\)/);
 expect(nightCss).toMatch(/@media print\{html\.hr-night,html\.hr-night \*\{filter:none!important\}\}/);
 expect(nightCss).toContain('.smart-print-backdrop');
 expect(trialCss).toContain(':host-context(html.hr-night) :is(img,');
});
