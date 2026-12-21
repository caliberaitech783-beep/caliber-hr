import {afterEach, expect, it, vi} from 'vitest';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import TrialWorkflowPreview from './TrialWorkflowPreview';
import * as telegramSend from './telegramSend';
import {reviewTrial} from './reviewQueue';

vi.mock('./telegramSend',async()=>({...await vi.importActual<typeof import('./telegramSend')>('./telegramSend'),fetchReviewQueue:vi.fn(async()=>[])}));
afterEach(()=>{localStorage.clear();sessionStorage.clear();vi.restoreAllMocks();});

/* Owner, 15 Dec 2026: "add the same download to the Approvals tab too". */
it('gives the Approvals queue Print/Export with the forms waiting there', async () => {
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  vi.spyOn(window,'fetch').mockImplementation(async()=>Response.json({roles:['pm'],actor:'pm.sir',name:'PM Sir',site:'Jayant OB East'}));
  vi.mocked(telegramSend.fetchReviewQueue).mockResolvedValueOnce([reviewTrial({id:'q1',formNo:'TF/2026-27/0042',site:'Jayant OB East',resultAt:'2026-11-19T12:00:00Z',
    fields:{Result:'PASS','Name of candidate':'Queue Candidate','Mobile no.':'9876543210'}})!]);
  const {container}=render(<TrialWorkflowPreview company="CMLL" site="Jayant OB East" region="NCL" group="OB / COAL" name="PM Sir" owner="pm.sir" department="Driver"/>);
  const root=container.querySelector('div')!.shadowRoot!;
  await waitFor(()=>expect(root.querySelector('#apList')).toHaveTextContent('Queue Candidate'));
  expect(root.querySelector('#v-approve slot[name="approvals-export"]')).not.toBeNull();
  const bar=screen.getByRole('toolbar',{name:'Vehicle trial forms – Approvals actions'});
  expect(bar.closest('[slot]')).toHaveAttribute('slot','approvals-export');
  fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
  const dialog=await screen.findByRole('dialog');
  await waitFor(()=>expect(dialog).toHaveTextContent(/Queue\s*Candidate/));
  expect(dialog).toHaveTextContent('PM – decision');
});

/* Owner, 15 Dec 2026: "add the same download to Part 2 Driver Trainer tab". */
it('gives Part 2 · Driver Trainer Print/Export with the forms waiting for a result', async () => {
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  vi.spyOn(window,'fetch').mockImplementation(async()=>Response.json({roles:['trainer'],actor:'sajadali',name:'Sajad Ali',site:'Jayant OB East'}));
  vi.mocked(telegramSend.fetchReviewQueue).mockResolvedValueOnce([reviewTrial({id:'t1',formNo:'TF/2026-27/0043',site:'Jayant OB East',stage:'PART1',savedAt:'2026-12-14T05:00:00Z',
    fields:{'Name of candidate':'Trainer Candidate','Mobile no.':'9876500000'}} as Parameters<typeof reviewTrial>[0])!]);
  const {container}=render(<TrialWorkflowPreview company="CMLL" site="Jayant OB East" region="NCL" group="OB / COAL" name="Sajad Ali" owner="sajadali" department="Driver"/>);
  const root=container.querySelector('div')!.shadowRoot!;
  await waitFor(()=>expect(root.querySelector('#trList')).toHaveTextContent('Trainer Candidate'));
  expect(root.querySelector('#v-trainer slot[name="trainer-export"]')).not.toBeNull();
  const bar=screen.getByRole('toolbar',{name:'Vehicle trial forms – Part 2 Driver Trainer actions'});
  expect(bar.closest('[slot]')).toHaveAttribute('slot','trainer-export');
  fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
  const dialog=await screen.findByRole('dialog');
  await waitFor(()=>expect(dialog).toHaveTextContent(/Trainer\s*Candidate/));
  expect(dialog).toHaveTextContent('Driver Trainer – result');
});

/* Owner, 15 Dec 2026: "add the same download to Part 1 Site HR tab": every form submitted at the site, at any step. */
it('gives Part 1 · Site HR Print/Export with every form of the site', async () => {
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
  vi.spyOn(window,'fetch').mockImplementation(async()=>Response.json({roles:['hr'],actor:'site.hr',name:'Site HR',site:'Jayant OB East'}));
  vi.mocked(telegramSend.fetchReviewQueue).mockResolvedValueOnce([
    reviewTrial({id:'h1',formNo:'TF/2026-27/0044',site:'Jayant OB East',stage:'PART1',savedAt:'2026-12-14T05:00:00Z',fields:{'Name of candidate':'Waiting Candidate','Mobile no.':'9876500001'}} as Parameters<typeof reviewTrial>[0])!,
    reviewTrial({id:'h2',formNo:'TF/2026-27/0045',site:'Jayant OB East',resultAt:'2026-12-13T12:00:00Z',fields:{Result:'PASS','Name of candidate':'Passed Candidate','Mobile no.':'9876500002'}})!,
  ]);
  const {container}=render(<TrialWorkflowPreview company="CMLL" site="Jayant OB East" region="NCL" group="OB / COAL" name="Site HR" owner="site.hr" department="Driver"/>);
  const root=container.querySelector('div')!.shadowRoot!;
  expect(root.querySelector('#v-hr slot[name="hr-export"]')).not.toBeNull();
  const bar=screen.getByRole('toolbar',{name:'Vehicle trial forms – Part 1 Site HR actions'});
  expect(bar.closest('[slot]')).toHaveAttribute('slot','hr-export');
  // The forms have arrived once the approval route counts them; the Part 1 toolbar reads the same records.
  await waitFor(()=>expect(root.querySelector('#route')).toHaveTextContent('waiting'));
  fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
  const dialog=await screen.findByRole('dialog');
  await waitFor(()=>expect(dialog).toHaveTextContent(/Waiting\s*Candidate/));
  expect(dialog).toHaveTextContent(/Passed\s*Candidate/);
});
