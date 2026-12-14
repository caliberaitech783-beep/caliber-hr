// Trip cards of drivers and operators working at another site (owner, 14 Dec 2026: "Build the report").
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import MisAttendance from './MisAttendance';

const duty = (site: string, employeeId: string, employeeName: string) => ({site, siteKey: site.toLowerCase(), date: '2026-11-16', shift: 'S1', employeeId, employeeName, employeeKey: employeeId});
const saved = (d: ReturnType<typeof duty>) => ({...d, doors: 'DT-1', equipment: 'Dumper', category: 'Operator', logBooks: ['VLB'], books: '', trips: 6});
const visitor = duty('Sasti OC', 'CMPL101', 'Visiting Driver'), local = duty('Sasti OC', 'CMPL102', 'Local Driver'), away = duty('Majri OC', 'CMPL103', 'Away Operator');
const report = {attendanceEquipment: [], ot: [], details: [], exceptions: [], performance: [], sites: ['Majri OC', 'Sasti OC'], canEdit: false,
  attendanceShifts: [visitor, away].map(d => ({...d, state: 'closed', batch: 'B1'})), otDuties: [visitor, local, away].map(saved)};
const id = (d: ReturnType<typeof duty>) => JSON.stringify([JSON.stringify([d.siteKey, d.date, d.shift]), d.employeeId]);
const other = {from: '2026-11-16', to: '2026-11-16', siteCodes: {'Sasti OC': 'WCL-SASTI', 'Majri OC': 'WCL-MAJRI'}, notFound: 2, unclear: 0, lines: [
  {id: id(visitor), number: '101', employeeCode: 'CMLL101', designation: 'Dumper Operator', homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workCode: 'WCL-SASTI', entry: {from: '2026-11-10', to: '2026-11-20'}},
  {id: id(away), number: '103', employeeCode: 'CMLL103', designation: 'Excavator Operator', homeSite: 'Sasti OB', homeCode: 'WCL-SASTI', workCode: 'WCL-MAJRI',
    moved: {to: 'Majri OB', date: '2026-11-20', source: 'Pulse-II OTP'}}]};

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('the At another site tile lists only the duties on a card of another site, and asks only when it is opened', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T06:00:00Z'));
  const request = vi.fn(async (url: string) => ({ok: true, json: async () => String(url).includes('mis/other-site') ? other : report}));
  vi.stubGlobal('fetch', request);
  render(<MisAttendance grant="test"/>);
  await act(async () => {});
  expect(request.mock.calls.some(([url]) => String(url).includes('other-site'))).toBe(false);
  fireEvent.click(screen.getByRole('button', {name: /At another site/}));
  await act(async () => {});
  expect(request.mock.calls.filter(([url]) => String(url).includes('other-site')).map(([url]) => String(url))).toEqual([expect.stringMatching(/mis\/other-site\?from=2026-11-16&to=2026-11-16$/)]);
  const table = within(screen.getByRole('region', {name: 'Trip cards at another site'}));
  expect(table.queryByText('Local Driver')).toBeNull();
  const came = table.getByRole('row', {name: /Visiting Driver/});
  expect(within(came).getByText('Majri OB')).toBeTruthy();
  expect(within(came).getByText('Sasti OC')).toBeTruthy();
  expect(within(came).getByText('HR Pulse entry 10-11-2026 to 20-11-2026')).toBeTruthy();
  const went = table.getByRole('row', {name: /Away Operator/});
  expect(within(went).getByText('No HR Pulse entry')).toBeTruthy();
  expect(within(went).getByText('Moved to Majri OB from 20-11-2026 (Pulse-II OTP)')).toBeTruthy();
  expect(document.querySelector('.trip-other-count')?.textContent).toBe('2 duties at another site · not listed: 2 not in Employee Master');
  // The Site chosen is the site worked at or the person's own site: both lines touch Sasti.
  fireEvent.change(screen.getByLabelText('Site'), {target: {value: 'Sasti OC'}});
  expect(within(screen.getByRole('region', {name: 'Trip cards at another site'})).getAllByRole('row')).toHaveLength(3);
  fireEvent.change(screen.getByLabelText('Employee'), {target: {value: 'cmll103'}});
  expect(within(screen.getByRole('region', {name: 'Trip cards at another site'})).getAllByRole('row')).toHaveLength(2);
  // Back to every duty.
  fireEvent.change(screen.getByLabelText('Employee'), {target: {value: ''}});
  fireEvent.click(screen.getByRole('button', {name: /Duties$/}));
  expect(screen.getByRole('row', {name: /Local Driver/})).toBeTruthy();
});
