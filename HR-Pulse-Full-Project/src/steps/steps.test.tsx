import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import AttendanceRegister,{dateTotals,type RegisterDay,type RegisterRow} from '../AttendanceRegister';
import {StepSection} from './StepSection';
import {stepAbove} from './stepBack';
import {DEFAULT_POLICY} from '../../server/attendance-policy.mjs';

/* Step reports (owner, 3 Dec 2026): every step heading reads "Step N · …" and from Step 2 on carries "Back to
   Step N−1", which goes up to the step before and closes nothing. Site-wise attendance is the first step report:
   sites → dates → people → the person day by day. */
let shown:Element[]=[];
beforeEach(()=>{shown=[];Element.prototype.scrollIntoView=function(this:Element){shown.push(this);};});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();delete (Element.prototype as {scrollIntoView?:unknown}).scrollIntoView;});
const grant='a'.repeat(43);
const stepOf=(number:number)=>document.querySelector(`[data-step-no="${number}"]`) as HTMLElement;
const headings=()=>[...document.querySelectorAll('[data-step-no] h3')].map(h=>h.textContent);
const bodyRows=(table:HTMLElement)=>within(table).getAllByRole('row').slice(1);
const column=(table:HTMLElement,index:number)=>bodyRows(table).map(row=>within(row).getAllByRole('cell')[index].textContent);

it('Back on Step 4 goes to Step 3; with several reports on a page it never leaves its own report',()=>{
 document.body.innerHTML=[1,2,3, 1,2,3,3,4].map((number,index)=>`<div id="s${index}" data-step-no="${number}"></div>`).join('');
 const step=(index:number)=>document.getElementById('s'+index);
 expect(stepAbove(step(7))).toBe(step(6));
 expect(stepAbove(step(6))).toBe(step(4));   // a second Step 3 table goes past its twin to Step 2
 expect(stepAbove(step(4))).toBe(step(3));   // Step 2 of the second report goes to its own Step 1
 expect(stepAbove(step(3))).toBeNull();
 expect(stepAbove(null)).toBeNull();
 document.body.innerHTML='';
});

it('a step heading reads "Step N · title"; Step 1 has no Back; Back goes up and nothing closes',()=>{
 render(<><StepSection step={1} title="Sites">one</StepSection><StepSection step={2} title="Dates" note="Press a date.">two</StepSection><StepSection step={3} title="People">three</StepSection></>);
 expect(headings()).toEqual(['Step 1 · Sites','Step 2 · Dates','Step 3 · People']);
 expect(within(stepOf(1)).queryByRole('button')).toBeNull();
 expect(within(stepOf(2)).getByText('Press a date.')).toBeTruthy();
 // A step opened by a press comes to the top when it opens; Step 1 does not move the page.
 expect(shown).toEqual([stepOf(2),stepOf(3)]);
 shown=[];
 fireEvent.click(within(stepOf(3)).getByRole('button',{name:'Back to Step 2'}));
 expect(shown).toEqual([stepOf(2)]);
 fireEvent.click(within(stepOf(2)).getByRole('button',{name:'Back to Step 1'}));
 expect(shown).toEqual([stepOf(2),stepOf(1)]);
 expect(headings()).toHaveLength(3);
});

it('Back names the step it really goes to when a number is missing above it',()=>{
 render(<><StepSection step={1} title="Sites">one</StepSection><StepSection step={5} title="Bank file">five</StepSection></>);
 expect(within(stepOf(5)).getByRole('button').textContent).toBe('Back to Step 1');
});

const day=(date:string,status:string,extra:Partial<RegisterDay>={}):RegisterDay=>({date,status,note:'',in:'',out:'',workedMinutes:null,late:false,early:false,missPunch:status==='MP',gatePassMinutes:0,gatePassDeduction:0,exempt:false,...extra});
const person=(id:string,name:string,site:string,days:RegisterDay[]):RegisterRow=>({id,code:'CMLL'+id,name,siteId:site,site,siteType:'Site',department:'Operations',shift:'General',designation:'Operator',exempt:false,shiftStart:'08:00',shiftEnd:'17:00',days,
 summary:{full:0,half:0,absent:0,missPunch:0,late:0,early:0,lateEarly:0,halfDutyCuts:0,duties:0,gatePassDeduction:0,H:0,L:0,OD:0,WO:0,IN:0}});
const worked=(date:string,extra:Partial<RegisterDay>={})=>day(date,'P',{in:'08:02',out:'17:05',workedMinutes:543,...extra});

it('the date lines of a site count each day alone',()=>{
 const rows=[person('1','Ramesh','Gevra',[worked('2026-11-29',{late:true}),day('2026-11-30','A')]),person('2','Suresh','Gevra',[day('2026-11-29','HD',{early:true}),day('2026-11-30','MP')])];
 expect(dateTotals(rows,['2026-11-29','2026-11-30','2026-12-01'])).toEqual([
  {site:'Gevra',date:'2026-11-29',employees:2,P:1,HD:1,A:0,MP:0,leave:0,off:0,late:1,early:1},
  {site:'Gevra',date:'2026-11-30',employees:2,P:0,HD:0,A:1,MP:1,leave:0,off:0,late:0,early:0},
  {site:'',date:'2026-12-01',employees:0,P:0,HD:0,A:0,MP:0,leave:0,off:0,late:0,early:0}]);
});

it('Site-wise attendance: sites → dates → people → the person day by day, each step with Back',async()=>{
 const rows=[
  person('1','Ramesh','Gevra',[worked('2026-11-29'),day('2026-11-30','A')]),
  person('2','Suresh','Gevra',[worked('2026-11-29',{late:true}),worked('2026-11-30',{in:'07:55'})]),
  person('3','Anil','Dipka',[day('2026-11-29','A'),worked('2026-11-30')])];
 const asked:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{const at=new URL(url,'http://hr.test');asked.push(at.search);return Response.json({from:at.searchParams.get('from'),to:at.searchParams.get('to'),policy:DEFAULT_POLICY,rows});}));
 render(<AttendanceRegister grant={grant} mode="site"/>);
 fireEvent.change(screen.getByLabelText('From'),{target:{value:'2026-11-29'}});
 fireEvent.change(screen.getByLabelText('To'),{target:{value:'2026-11-30'}});
 await screen.findByText('Step 1 · Sites · 29-11-2026 to 30-11-2026');
 const reads=asked.length;
 const tables=()=>screen.getAllByRole('table');
 expect(tables()).toHaveLength(1);
 expect(column(tables()[0],0)).toEqual(['Dipka','Gevra']);
 expect(within(stepOf(1)).queryByRole('button',{name:/Back to Step/})).toBeNull();

 // Step 2: the dates of the site pressed.
 fireEvent.click(screen.getByRole('button',{name:'Open the dates of Gevra'}));
 expect(headings()).toEqual(['Step 1 · Sites · 29-11-2026 to 30-11-2026','Step 2 · Gevra · Dates · 29-11-2026 to 30-11-2026']);
 expect(column(tables()[1],0)).toEqual(['29-11-2026','30-11-2026']);
 expect(column(tables()[1],1)).toEqual(['Sun','Mon']);
 expect(bodyRows(tables()[1]).map(row=>within(row).getAllByRole('cell').slice(2,6).map(cell=>cell.textContent).join(' '))).toEqual(['2 2 0 0','2 1 0 1']);
 expect(screen.getByRole('button',{name:'Open the dates of Gevra'}).getAttribute('aria-pressed')).toBe('true');
 expect(shown[shown.length-1]).toBe(stepOf(2));

 // Step 3: the people of the date pressed.
 fireEvent.click(screen.getByRole('button',{name:'Open the people of 30-11-2026'}));
 expect(headings()[2]).toBe('Step 3 · Gevra · 30-11-2026 · People');
 expect(column(tables()[2],0)).toEqual(['Ramesh · CMLL1','Suresh · CMLL2']);
 expect(column(tables()[2],5)).toEqual(['Absent','Full duty']);
 fireEvent.click(within(tables()[2]).getByRole('button',{name:'In'}));
 expect(column(tables()[2],0)).toEqual(['Suresh · CMLL2','Ramesh · CMLL1']);

 // Step 4: the person pressed, every chosen date, the pressed date marked.
 fireEvent.click(screen.getByRole('button',{name:'Open the days of Suresh'}));
 expect(headings()[3]).toBe('Step 4 · Suresh (CMLL2) · 29-11-2026 to 30-11-2026 · Day by day');
 expect(column(tables()[3],0)).toEqual(['29-11-2026','30-11-2026']);
 expect(column(tables()[3],2)).toEqual(['08:02','07:55']);
 expect(bodyRows(tables()[3]).map(row=>row.className)).toEqual(['','step-marked']);
 expect(shown[shown.length-1]).toBe(stepOf(4));

 // Back on Step 4 goes up to Step 3; every step stays open.
 shown=[];
 fireEvent.click(within(stepOf(4)).getByRole('button',{name:'Back to Step 3'}));
 expect(shown).toEqual([stepOf(3)]);
 expect(headings()).toHaveLength(4);
 fireEvent.click(within(stepOf(3)).getByRole('button',{name:'Back to Step 2'}));
 fireEvent.click(within(stepOf(2)).getByRole('button',{name:'Back to Step 1'}));
 expect(shown).toEqual([stepOf(3),stepOf(2),stepOf(1)]);

 // Another site: its dates open, the later steps of the old site close. No step asked the server again.
 fireEvent.click(screen.getByRole('button',{name:'Open the dates of Dipka'}));
 expect(headings()).toEqual(['Step 1 · Sites · 29-11-2026 to 30-11-2026','Step 2 · Dipka · Dates · 29-11-2026 to 30-11-2026']);
 expect(asked).toHaveLength(reads);
 // Each step names its own Smart Print list, so saved columns do not change with the site in the title.
 expect([...document.querySelectorAll('[data-step-no]')].map(step=>step.getAttribute('data-smart-print-list'))).toEqual(['Site-wise attendance · sites','Site-wise attendance · dates']);
});
