// A shift worked at another site under a Working at another site entry, shown at both sites (18 Dec 2026).
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import MisAttendance from './MisAttendance';
import {mapMisAttendance} from './misAttendanceModel';
import {onSiteList, twoSiteMarks, twoSiteText} from './twoSiteShift';

const DATE = '2026-11-16';
const duty = (site: string, shift: string, employeeId: string, employeeName: string) => ({site, siteKey: site.toLowerCase(), date: DATE, shift, employeeId, employeeName, employeeKey: employeeId});
const saved = (d: ReturnType<typeof duty>) => ({...d, doors: 'DT-1', equipment: 'Dumper', category: 'Driver', logBooks: ['VLB'], books: '', trips: 6});
// Ram: Shift A at his own site Majri, Shift B at Sasti under an entry. Shyam: at Sasti with no entry. Local: Sasti's own.
const ramHome = duty('Majri OC', 'S1', 'CMPL101', 'Ram Driver'), ramAway = duty('Sasti OC', 'S2', 'CMPL101', 'Ram Driver');
const shyam = duty('Sasti OC', 'S1', 'CMPL103', 'Shyam Driver'), local = duty('Sasti OC', 'S1', 'CMPL102', 'Local Driver');
const all = [ramHome, ramAway, shyam, local];
const report = {attendanceEquipment: [], ot: [], details: [], exceptions: [], performance: [], sites: ['Majri OC', 'Sasti OC'], canEdit: false,
  attendanceShifts: all.map(d => ({...d, state: 'closed', batch: 'B1'})), otDuties: all.map(saved)};
const id = (d: ReturnType<typeof duty>) => JSON.stringify([JSON.stringify([d.siteKey, d.date, d.shift]), d.employeeId]);
const other = {from: DATE, to: DATE, siteCodes: {'Sasti OC': 'WCL-SASTI', 'Majri OC': 'WCL-MAJRI'}, notFound: 0, unclear: 0, lines: [
  {id: id(ramAway), number: '101', employeeCode: 'CMLL101', designation: 'Driver', homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workCode: 'WCL-SASTI', workSite: 'Sasti OB', entry: {from: '2026-11-16', to: '2026-11-16'}},
  {id: id(shyam), number: '103', employeeCode: 'CMLL103', designation: 'Driver', homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workCode: 'WCL-SASTI', workSite: 'Sasti OB'}]};

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('marks only a duty under an entry, with OT when he has another duty at his own site that date', () => {
  const rows = mapMisAttendance(report), marks = twoSiteMarks(rows, other);
  const away = rows.find(r => r.id === id(ramAway))!, home = rows.find(r => r.id === id(ramHome))!, noEntry = rows.find(r => r.id === id(shyam))!;
  expect(marks.get(away.id)).toEqual({homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workSite: 'Sasti OB', ot: true});
  expect(marks.has(noEntry.id)).toBe(false);
  expect(marks.has(home.id)).toBe(false);
  expect(onSiteList(away, 'Majri OC', marks.get(away.id), other)).toBe(true);
  expect(onSiteList(away, 'Sasti OC', marks.get(away.id), other)).toBe(true);
  expect(onSiteList(noEntry, 'Majri OC', marks.get(noEntry.id), other)).toBe(false);
  expect(twoSiteText(marks.get(away.id)!, true)).toBe('Worked at Sasti OB (Working at another site entry) · counted here · OT: second shift of the day');
  expect(twoSiteText(marks.get(away.id)!, false)).toBe('Counted at Majri OB (Working at another site entry) · OT there');
  expect(twoSiteMarks(rows, undefined).size).toBe(0);
  // Absent at home: no OT.
  const absentHome = rows.map(r => r.id === home.id ? {...r, status: 'Absent' as const} : r);
  expect(twoSiteMarks(absentHome, other).get(away.id)?.ot).toBe(false);
});

it('Trip card and logbook shows the Shift B at both sites: counted at his own site, marked at the other', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T06:00:00Z'));
  // The marks come with the page's own read (twoSite); no other request is made for them.
  const request = vi.fn(async (url: string) => ({ok: true, json: async () => String(url).includes('mis/other-site') ? other : {...report, twoSite: other}}));
  vi.stubGlobal('fetch', request);
  render(<MisAttendance grant="test"/>);
  for (let i = 0; i < 3; i++) await act(async () => {});
  expect(request.mock.calls.some(([url]) => String(url).includes('other-site'))).toBe(false);
  fireEvent.change(screen.getByLabelText('Site'), {target: {value: 'Majri OC'}});
  await act(async () => {});
  const table = within(screen.getByRole('region', {name: 'Trip Cards and Logbook attendance table'}));
  const rows = table.getAllByRole('row', {name: /Ram Driver/});
  expect(rows).toHaveLength(2);
  const there = rows.find(row => row.textContent?.includes('Sasti OC · S2'))!;
  expect(within(there).getByText('Worked at Sasti OB (Working at another site entry) · counted here · OT: second shift of the day')).toBeTruthy();
  expect(table.queryByText('Shyam Driver'), 'no entry: not listed at his own site').toBeNull();
  fireEvent.change(screen.getByLabelText('Site'), {target: {value: 'Sasti OC'}});
  await act(async () => {});
  const sasti = within(screen.getByRole('region', {name: 'Trip Cards and Logbook attendance table'}));
  const ram = sasti.getByRole('row', {name: /Ram Driver/});
  expect(within(ram).getByText('Counted at Majri OB (Working at another site entry) · OT there')).toBeTruthy();
  expect(sasti.getByRole('row', {name: /Shyam Driver/}).textContent).not.toContain('Counted at');
  expect(sasti.getByRole('row', {name: /Local Driver/}).textContent).not.toContain('Counted at');
});
