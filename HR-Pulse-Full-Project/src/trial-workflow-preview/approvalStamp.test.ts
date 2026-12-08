import {expect, it} from 'vitest';
import {approvalSigns} from './views';
import type {Trial} from './records';

// Owner, 8 Dec 2026: an approval shows its time, not the date alone, on its India day.
it('shows each approval with its India date and time', () => {
  const row = {stage:'rhr', result:'PASS', history:[
    {role:'pm', action:'Approved', by:'pm.sir', at:'2026-12-07T08:35:00Z', note:''},
    {role:'ohr', action:'Approved', by:'office.hr', at:'2026-12-07T19:30:00Z', note:''},
  ]} as unknown as Trial;
  const signs = approvalSigns(row);
  expect(signs.find(sign => sign.key === 'pm')?.on).toBe('07-12-2026 14:05');
  expect(signs.find(sign => sign.key === 'ohr')?.on).toBe('08-12-2026 01:00');
  expect(signs.find(sign => sign.key === 'rhr')?.on).toBe('');
});
