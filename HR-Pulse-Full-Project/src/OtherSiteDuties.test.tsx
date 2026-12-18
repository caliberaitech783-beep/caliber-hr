// Trip cards of drivers and operators working at another site (owner, 14 Dec 2026: "Build the report").
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import MisAttendance from './MisAttendance';
import {bulkGroups, startOf, type OtherSiteRow} from './OtherSiteDuties';

const duty = (site: string, employeeId: string, employeeName: string) => ({site, siteKey: site.toLowerCase(), date: '2026-11-16', shift: 'S1', employeeId, employeeName, employeeKey: employeeId});
const saved = (d: ReturnType<typeof duty>) => ({...d, doors: 'DT-1', equipment: 'Dumper', category: 'Operator', logBooks: ['VLB'], books: '', trips: 6});
const visitor = duty('Sasti OC', 'CMPL101', 'Visiting Driver'), local = duty('Sasti OC', 'CMPL102', 'Local Driver'), away = duty('Majri OC', 'CMPL103', 'Away Operator');
const report = {attendanceEquipment: [], ot: [], details: [], exceptions: [], performance: [], sites: ['Majri OC', 'Sasti OC'], canEdit: false,
  attendanceShifts: [visitor, away].map(d => ({...d, state: d === away ? 'open' : 'closed', batch: 'B1'})), otDuties: [visitor, local, away].map(saved)};
const id = (d: ReturnType<typeof duty>) => JSON.stringify([JSON.stringify([d.siteKey, d.date, d.shift]), d.employeeId]);
const other = {from: '2026-11-16', to: '2026-11-16', siteCodes: {'Sasti OC': 'WCL-SASTI', 'Majri OC': 'WCL-MAJRI'}, notFound: 2, unclear: 0, lines: [
  {id: id(visitor), number: '101', employeeCode: 'CMLL101', designation: 'Dumper Operator', homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workCode: 'WCL-SASTI', workSite: 'Sasti OB', entry: {from: '2026-11-10', to: '2026-11-20'},
    punch: {state: 'found', where: 'work', site: 'Sasti OB', in: '2026-11-16 20:58', out: '2026-11-17 05:04', machineId: '101'}},
  {id: id(away), number: '103', employeeCode: 'CMLL103', designation: 'Excavator Operator', homeSite: 'Sasti OB', homeCode: 'WCL-SASTI', workCode: 'WCL-MAJRI',
    punch: {state: 'check', where: 'work', site: 'Dudhichua OB West', in: '2026-11-16 05:01', out: '', note: 'A-Form 738 at Dudhichua OB West is CMLL900'},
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
  // Worked at is HR Pulse's name of the site; the card's own name is under it.
  expect(within(came).getByText('Sasti OB')).toBeTruthy();
  expect(within(came).getByText('On the card: Sasti OC')).toBeTruthy();
  expect(within(came).queryByText(/Awaiting|batch open/)).toBeNull();
  expect(within(came).getByText('HR Pulse entry 10-11-2026 to 20-11-2026')).toBeTruthy();
  const went = table.getByRole('row', {name: /Away Operator/});
  expect(within(went).getByText('No HR Pulse entry')).toBeTruthy();
  // A line with no HR name of the site shows the card's, and a duty not counted yet says why.
  expect(within(went).getByText('Majri OC')).toBeTruthy();
  expect(within(went).getByText('MIS batch open')).toBeTruthy();
  expect(within(went).getByText('Moved to Majri OB from 20-11-2026 (Pulse-II OTP)')).toBeTruthy();
  expect(document.querySelector('.trip-other-count')?.textContent).toBe('2 duties at another site · not listed: 2 not in Employee Master · punches are shown only, not counted');
  expect(within(came).getByText('20:58 – 05:04 (17-11)')).toBeTruthy();
  expect(within(came).getByText('Machine of Sasti OB')).toBeTruthy();
  expect(within(went).getByText('05:01 (one punch)')).toBeTruthy();
  expect(within(went).getByText('HR to check: A-Form 738 at Dudhichua OB West is CMLL900')).toBeTruthy();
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

const listed = (date: string, line: Partial<OtherSiteRow['line']> = {}) => ({row: {date, site: 'Dudhichua OC', employeeId: 'CMPL7'}, line: {id: date, number: '7', employeeCode: 'CMLL7', designation: '', homeSite: 'Dudhichua OB East',
  homeCode: 'NCL-DUDE', workCode: 'NCL-DUDW', workSite: 'Dudhichua OB West', ...line}}) as OtherSiteRow;

it('the form takes the days in a row at that site, and at NCL only a machine ID found as the person\'s own', () => {
  const punch = {state: 'found', where: 'work', machineId: '738'} as const;
  const rows = [listed('2026-12-01'), listed('2026-12-03', {punch}), listed('2026-12-04'), listed('2026-12-05', {entry: {from: '2026-12-05', to: '2026-12-05'}}), listed('2026-12-02', {workCode: 'NCL-JAYANT'})];
  expect(startOf(rows[1], rows, {'NCL-DUDW': 'Dudhichua West OC'})).toEqual({site: 'Dudhichua OB East', code: 'CMLL7', workSite: 'Dudhichua West OC', machineId: '738', from: '2026-12-03', to: '2026-12-04', reason: 'Trip card duty at Dudhichua OB West'});
  expect(startOf(listed('2026-12-01', {punch: {...punch, state: 'check'}}), rows).machineId).toBe('');
  expect(startOf(listed('2026-12-01', {punch: {...punch, where: 'home'}}), rows).machineId).toBe('');
  expect(startOf(listed('2026-12-01', {workCode: 'WCL-SASTI'}), rows).machineId).toBe('7');
});

it('Count at own site opens the PM OTP form filled, and the list is read again once it is saved', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T06:00:00Z'));
  let pending: unknown[] = [];
  const bodies: Record<string, unknown>[] = [];
  const lines = other.lines.map(({moved: _moved, ...line}) => line);
  const request = vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input), answer = (body: unknown) => ({ok: true, json: async () => body});
    if (url.includes('mis/other-site')) return answer({...other, lines, siteNames: {'WCL-SASTI': 'Sasti OC', 'WCL-MAJRI': 'Majri OC'}});
    if (url.includes('deputation/employee')) return answer({registerId: 'r', code: 'CMLL103', name: 'AWAY OPERATOR', designation: '', department: ''});
    if (url.includes('deputation/check')) return answer({workSite: 'Majri OC', machineId: '103', lines: [], punches: 2});
    if (url.includes('deputation/otp')) {bodies.push(JSON.parse(String(init?.body))); pending = [{id: 'p1', kind: 'add', code: 'CMLL103', name: 'AWAY OPERATOR', workSite: 'Majri OC', machineId: '103', from: '2026-11-16', to: '2026-11-16', sentTo: ['sastipm'], requestedBy: 'HR', expires: '2026-11-16T06:15:00Z'}]; return answer({id: 'p1'});}
    if (url.includes('deputation/verify')) {pending = []; return answer({kind: 'add', code: 'CMLL103', name: 'AWAY OPERATOR', workSite: 'Majri OC', from: '2026-11-16', to: '2026-11-16'});}
    if (url.includes('dat/deputation')) return answer({site: 'Sasti OC', today: '2026-11-16', entries: [], machineSites: ['Majri OC'], approval: {canRequest: true, officeHr: [], pms: [{username: 'sastipm', connected: true}], pending}});
    if (url.includes('lookups')) return answer([]);
    return answer(report);
  });
  vi.stubGlobal('fetch', request);
  render(<MisAttendance grant="test"/>);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', {name: /At another site/}));
  await act(async () => {});
  // A duty that already has an entry has no button.
  expect(screen.queryByRole('button', {name: /Count at .*Visiting Driver/})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: 'Count at Sasti OB with PM OTP: Away Operator, 16-11-2026'}));
  for (let i = 0; i < 4; i++) await act(async () => {});
  const panel = within(screen.getByRole('dialog', {name: 'Count at own site'}));
  expect(panel.getByLabelText('Employee found').textContent).toBe('CMLL103 AWAY OPERATOR');
  expect(panel.getByLabelText('Machine ID check').textContent).toContain('ID 103 has 2 punches');
  fireEvent.click(panel.getByRole('button', {name: 'Request OTP'}));
  for (let i = 0; i < 4; i++) await act(async () => {});
  expect(bodies).toEqual([{site: 'Sasti OC', employeeId: 'CMLL103', workSite: 'Majri OC', machineId: '103', from: '2026-11-16', to: '2026-11-16', reason: 'Trip card duty at Majri OC'}].map(b => ({...b, reason: expect.stringContaining('Trip card duty at')})));
  expect(panel.queryByRole('button', {name: 'Request OTP'})).toBeNull();
  const reads = () => request.mock.calls.filter(([url]) => String(url).includes('mis/other-site')).length, before = reads();
  fireEvent.change(panel.getByLabelText("PM's OTP for CMLL103"), {target: {value: '123456'}});
  fireEvent.click(panel.getByRole('button', {name: 'Verify and save'}));
  for (let i = 0; i < 6; i++) await act(async () => {});
  expect(panel.getByText(/^Saved: CMLL103 AWAY OPERATOR works at Majri OC/)).toBeTruthy();
  expect(reads()).toBeGreaterThan(before);
});

// Owner, 17 Dec 2026: "i need the bulk option selection here....and the same multiple option for approval".
it('ticked lines become one entry per person and run of days, grouped by own site', () => {
  const punch = {state: 'found', where: 'work', machineId: '738'} as const;
  const rows = [listed('2026-12-01'), listed('2026-12-02', {punch}), listed('2026-12-04'), listed('2026-12-05', {entry: {from: '2026-12-05', to: '2026-12-05'}}),
    listed('2026-12-03', {workCode: 'WCL-SASTI', workSite: 'Sasti OB'}), {...listed('2026-12-01', {number: '9', employeeCode: 'CMLL9', homeSite: 'Majri OB', homeCode: 'WCL-MAJRI', workCode: 'NCL-JAYANT', workSite: ''}), row: {date: '2026-12-01', site: 'Jayant OC', employeeId: 'CMPL9', employeeName: 'NINE'}} as OtherSiteRow];
  const groups = bulkGroups(rows, {'NCL-DUDW': 'Dudhichua OB West', 'WCL-SASTI': 'Sasti OC', 'WCL-MAJRI': 'Majri OC'});
  expect(groups.map(g => g.site)).toEqual(['Dudhichua OB East', 'Majri OC']);
  expect(groups[0].lines.map(l => [l.workSite, l.from, l.to, l.days, l.machineId])).toEqual([
    ['Dudhichua OB West', '2026-12-01', '2026-12-02', 2, '738'], ['Sasti OC', '2026-12-03', '2026-12-03', 1, '7'], ['Dudhichua OB West', '2026-12-04', '2026-12-04', 1, '']]);
  expect(groups[1].lines[0].problem).toBe('Jayant OC is not a site HR Pulse knows');
});

it('tick lines, then one PM OTP saves the list of the own site', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T06:00:00Z'));
  const bodies: [string, Record<string, unknown>][] = [];
  let pending: unknown[] = [];
  const lines = other.lines.map(({moved: _moved, entry: _entry, ...line}) => line);
  const request = vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input), answer = (body: unknown) => ({ok: true, json: async () => body});
    if (init?.body) bodies.push([url.replace(/^.*\/api\//, ''), JSON.parse(String(init.body))]);
    if (url.includes('mis/other-site')) return answer({...other, lines, siteNames: {'WCL-SASTI': 'Sasti OC', 'WCL-MAJRI': 'Majri OC'}});
    if (url.includes('deputation/bulk/otp')) { pending = [{id: 'b1', kind: 'bulk', code: 'CMLL103', name: 'AWAY OPERATOR', lines: [{code: 'CMLL103', name: 'Away Operator', workSite: 'Majri OC', machineId: '103', from: '2026-11-16', to: '2026-11-16'}], sentTo: ['sastipm'], requestedBy: 'HR', expires: '2026-11-16T06:15:00Z'}];
      return answer({id: 'b1', expires: '2026-11-16T06:15:00Z', sentTo: ['sastipm'], lines: [{code: 'CMLL103', name: 'Away Operator', workSite: 'Majri OC', machineId: '103', from: '2026-11-16', to: '2026-11-16'}], refused: []}); }
    if (url.includes('deputation/verify')) { pending = []; return answer({kind: 'bulk', saved: [{id: 'e1', code: 'CMLL103', name: 'AWAY OPERATOR', workSite: 'Majri OC', from: '2026-11-16', to: '2026-11-16'}], refused: []}); }
    if (url.includes('dat/deputation')) return answer({site: 'x', today: '2026-11-16', entries: [], machineSites: [], approval: {canRequest: true, officeHr: [], pms: [{username: 'sastipm', connected: true}], pending}});
    return answer(report);
  });
  vi.stubGlobal('fetch', request);
  render(<MisAttendance grant="test"/>);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', {name: /At another site/}));
  await act(async () => {});
  expect(screen.queryByRole('group', {name: 'Ticked duties'})).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', {name: 'Tick every duty shown that has no entry'}));
  expect(within(screen.getByRole('group', {name: 'Ticked duties'})).getByText('2')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', {name: 'Tick Visiting Driver, 16-11-2026 S1'}));
  expect(within(screen.getByRole('group', {name: 'Ticked duties'})).getByText('1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name: 'Count ticked at own site'}));
  for (let i = 0; i < 4; i++) await act(async () => {});
  const panel = within(screen.getByRole('dialog', {name: 'Count ticked at own site'}));
  const sasti = within(panel.getByRole('group', {name: 'Count at Sasti OC'}));
  expect(sasti.getByLabelText('Machine ID of CMLL103 at Majri OC')).toHaveProperty('value', '103');
  fireEvent.click(sasti.getByRole('button', {name: 'Request one OTP for 1'}));
  for (let i = 0; i < 4; i++) await act(async () => {});
  expect(bodies).toEqual([['attendance/dat/deputation/bulk/otp', {site: 'Sasti OC', reason: 'Trip card duty at Majri OC',
    lines: [{employeeId: 'CMLL103', name: 'Away Operator', workSite: 'Majri OC', machineId: '103', from: '2026-11-16', to: '2026-11-16'}]}]]);
  expect(sasti.getByText(/One OTP saves the whole list/)).toBeTruthy();
  fireEvent.change(sasti.getByLabelText("PM's OTP for Sasti OC"), {target: {value: '123456'}});
  fireEvent.click(sasti.getByRole('button', {name: 'Verify and save all'}));
  for (let i = 0; i < 6; i++) await act(async () => {});
  expect(sasti.getByRole('status', {name: 'Saved at Sasti OC'}).textContent).toMatch(/^Saved 1 entry by the PM's OTP: CMLL103 AWAY OPERATOR at Majri OC, 16-11-2026/);
  expect(bodies.at(-1)).toEqual(['attendance/dat/deputation/verify', {site: 'Sasti OC', id: 'b1', otp: '123456'}]);
  expect(screen.queryByRole('group', {name: 'Ticked duties'})).toBeNull();
});
