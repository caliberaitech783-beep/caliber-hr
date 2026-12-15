import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {api, type Module} from '../api';
import PulseDirectoryReport from '../PulseDirectoryReport';
import HRCalendar from '../HRCalendar';
import AssetManagement from '../AssetManagement';
import {Approvals} from '../Modules';
import Dashboard from '../Dashboard';
import {CurrentTrialForm, emptySelection, listTrialDrafts} from '../TrialForm';

vi.mock('../api', async () => ({...await vi.importActual<typeof import('../api')>('../api'), api: vi.fn()}));
vi.mock('../EmployeeLocation', () => ({AadhaarUpload: () => null}));

/* Owner, 30 Nov 2026 (sorting audit, group 3): one click on a heading sorts the table, a second reverses it, a third
   puts back the order it opened in; blanks stay last both ways; Serial No keeps counting 1..n; a tick stays on its line. */
beforeEach(() => {vi.mocked(api).mockReset();});
afterEach(() => {cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear();});

const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);
const column = (table: HTMLElement, index: number) => bodyRows(table).map(row => within(row).getAllByRole('cell')[index].textContent);
const heading = (name: RegExp | string) => screen.getByRole('button', {name: typeof name === 'string' ? new RegExp(`^${name}$`, 'i') : name});

it('Region Employee Details: names sort both ways and Serial No still counts 1..n', async () => {
  const sites = [{id: 'sasti', label: 'Sasti OB', region: 'WCL'}];
  const person = (employeeId: string, name: string) => ({employeeId, name, siteId: 'sasti', site: 'Sasti OB', region: 'WCL', department: 'HR', designation: 'Executive', category: 'B', reportingTo: 'Manager', contact: '', email: '', status: 'ACTIVE'});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({source: 'Pulse', fetchedAt: '2026-11-30T10:00:00Z', sites, rows: [person('E10', 'Zara'), person('E2', 'Amit'), person('E7', 'Meena')]}))));
  render(<PulseDirectoryReport grant="grant" employeeGroup="OB / COAL"/>);
  await screen.findByText('Zara');
  const table = screen.getByRole('table');
  expect(column(table, 2)).toEqual(['Zara', 'Amit', 'Meena']);
  fireEvent.click(heading('NAME'));
  expect(column(table, 2)).toEqual(['Amit', 'Meena', 'Zara']);
  expect(column(table, 0)).toEqual(['1', '2', '3']);
  fireEvent.click(heading('NAME'));
  expect(column(table, 2)).toEqual(['Zara', 'Meena', 'Amit']);
  expect(column(table, 0)).toEqual(['1', '2', '3']);
  fireEvent.click(heading('EMPLOYEE ID'));
  expect(column(table, 1)).toEqual(['E2', 'E7', 'E10']);
  fireEvent.click(heading('EMPLOYEE ID'));
  fireEvent.click(heading('EMPLOYEE ID'));
  expect(column(table, 2)).toEqual(['Zara', 'Amit', 'Meena']);
});

it('HR Calendar People: joining dates sort in calendar order, a blank date stays last, the third click restores the list', async () => {
  const employee = (id: string, code: string, name: string, data: Record<string, string>) => ({id, kind: 'employees', code, name, data, status: 'ACTIVE', version: 1, updated_at: '2026-11-01T00:00:00Z'});
  const people = [employee('1', 'CMLL10', 'Rekha', {joiningDate: '2025-03-14', dateOfBirth: '1990-12-01'}), employee('2', 'CMLL2', 'Bhanu', {}), employee('3', 'CMLL7', 'Kiran', {joiningDate: '2024-11-29', dateOfBirth: '1985-01-20'})];
  vi.mocked(api).mockImplementation(async (_grant, path) => (path.startsWith('records/employees') ? {rows: people, total: people.length} : path === 'lookups' ? [] : {rows: [], total: 0}) as never);
  const config: Record<string, Module> = {employees: {title: 'Employees', menu: 'Employee Master', fields: [], canWrite: false}};
  render(<HRCalendar grant="grant" config={config}/>);
  fireEvent.click(screen.getByRole('button', {name: 'People'}));
  await screen.findByText('Rekha');
  const table = screen.getByRole('table');
  fireEvent.click(heading('Joining date'));
  expect(column(table, 1)).toEqual(['Kiran', 'Rekha', 'Bhanu']);
  expect(screen.getByRole('columnheader', {name: /Joining date/})).toHaveAttribute('aria-sort', 'ascending');
  fireEvent.click(heading('Joining date'));
  expect(column(table, 1)).toEqual(['Rekha', 'Kiran', 'Bhanu']);
  fireEvent.click(heading('Joining date'));
  expect(column(table, 1)).toEqual(['Rekha', 'Bhanu', 'Kiran']);
  expect(screen.getByRole('columnheader', {name: /Joining date/})).toHaveAttribute('aria-sort', 'none');
  fireEvent.click(heading('Birthday'));
  expect(column(table, 2)).toEqual(['01-20', '12-01', '—']);
  fireEvent.click(heading('Employee code'));
  expect(column(table, 0)).toEqual(['CMLL2', 'CMLL7', 'CMLL10']);
});

it('Asset register: book values sort as amounts and an asset with no employee stays last both ways', async () => {
  const asset = (id: string, tag: string, employee: string, bookValue: number) => ({id, tag, category_id: 'c', category: 'Laptop', serial: '', site_id: 's1', employee_id: '', employee, status: employee ? 'Assigned' : 'Available', version: 1, bookValue, data: {name: tag + ' laptop'}});
  const bootstrap = {role: 'Manager', categories: [], employees: [], locations: [{id: 's1', name: 'Sasti'}], lookups: [], settings: {block_fnf: false}};
  const register = [asset('a', 'LAP-0003', 'Ravi', 125000), asset('b', 'LAP-0001', '', 9850), asset('c', 'LAP-0002', 'Anil', 41110)];
  vi.mocked(api).mockImplementation(async (_grant, path) => (path.endsWith('bootstrap') ? bootstrap : path.endsWith('register') ? register : []) as never);
  render(<AssetManagement grant="grant" config={{}} notice={() => {}}/>);
  await screen.findByText('Total assets');
  fireEvent.click(screen.getByRole('button', {name: 'Asset Register'}));
  const table = within(screen.getByRole('region', {name: 'Asset register'})).getByRole('table');
  const tags = () => bodyRows(table).map(row => within(row).getAllByRole('cell')[0].querySelector('strong')?.textContent);
  fireEvent.click(heading('Book value'));
  expect(tags()).toEqual(['LAP-0001', 'LAP-0002', 'LAP-0003']);
  fireEvent.click(heading('Book value'));
  expect(tags()).toEqual(['LAP-0003', 'LAP-0002', 'LAP-0001']);
  fireEvent.click(heading('Employee'));
  expect(column(table, 3)).toEqual(['Anil', 'Ravi', '—']);
  fireEvent.click(heading('Employee'));
  expect(column(table, 3)).toEqual(['Ravi', 'Anil', '—']);
  expect(within(table).getByRole('columnheader', {name: 'Actions'}).querySelector('button')).toBeNull();
});

it('Approval inbox: request numbers sort as people read them; Action stays a plain heading', async () => {
  const approval = (id: string, code: string, state: string) => ({id, code, name: 'Leave ' + code, kind: 'leaveRequests', data: {}, state, stage: 0, approvers: ['hod'], requested_by: 'emp', version: 1, history: []});
  vi.mocked(api).mockImplementation(async () => [approval('1', 'LV-10', 'PENDING'), approval('2', 'LV-2', 'APPROVED'), approval('3', 'LV-7', 'PENDING')] as never);
  render(<Approvals grant="grant" actor="hod" notice={() => {}}/>);
  await screen.findByText('LV-10');
  const table = screen.getByRole('table');
  const codes = () => bodyRows(table).map(row => row.querySelector('strong')?.textContent);
  fireEvent.click(heading('Record'));
  expect(codes()).toEqual(['LV-2', 'LV-7', 'LV-10']);
  fireEvent.click(heading('Status'));
  expect(codes()).toEqual(['LV-2', 'LV-10', 'LV-7']);
  expect(within(table).getByRole('columnheader', {name: 'Action'}).querySelector('button')).toBeNull();
});

it('Dashboard table: opens in the order given, a rupee column sorts as money, and the total line stays last', async () => {
  const section = {type: 'table', title: 'Site-wise', columns: [{key: 'site', label: 'Site'}, {key: 'pay', label: 'To pay', num: true}],
    rows: [{site: 'Majri', pay: '₹ 9,000'}, {site: 'Sasti', pay: '₹ 12,50,000'}, {site: 'Ukni', pay: '₹ 80,000'}], total: {site: 'Total', pay: '₹ 13,39,000'}};
  vi.mocked(api).mockImplementation(async (_grant, path) => (String(path).startsWith('dashboard?') ? {tab: 'people', month: '2026-12', months: [], sites: [], sections: [section]} : {total: 0, groups: []}) as never);
  render(<Dashboard tab="People & workforce" select={() => {}} grant="grant" actor="hr" notice={() => {}} canApprove={false}/>);
  await screen.findByText('Majri');
  const table = screen.getByRole('table'), sites = () => within(table).getAllByRole('row').slice(1, -1).map(row => within(row).getAllByRole('cell')[0].textContent);
  expect(sites()).toEqual(['Majri', 'Sasti', 'Ukni']);
  fireEvent.click(heading('To pay'));
  expect(sites()).toEqual(['Majri', 'Ukni', 'Sasti']);
  fireEvent.click(heading('To pay'));
  expect(sites()).toEqual(['Sasti', 'Ukni', 'Majri']);
  fireEvent.click(heading('To pay'));
  expect(sites()).toEqual(['Majri', 'Sasti', 'Ukni']);
  expect(within(table).getAllByRole('row').at(-1)).toHaveTextContent('Total₹ 13,39,000');
});

it('Saved trial drafts: a tick on a sorted line selects that same draft, and Delete selected removes only it', async () => {
  vi.mocked(api).mockImplementation(async () => ({}) as never);
  const draft = (formNo: string, name: string, savedAt: number) => ({formNo, step: 1, values: {'Post applied for': 'Driver'}, checks: {}, photo: '', savedAt, name, site: 'Sasti OB', company: '', department: 'Driver'});
  localStorage.setItem('hrPulse.trialForm.drafts', JSON.stringify([draft('TF/2026-27/0003', 'Zubin', 3), draft('TF/2026-27/0001', '', 1), draft('TF/2026-27/0002', 'Arjun', 2)]));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<CurrentTrialForm selection={{...emptySelection, employeeGroup: 'OB / COAL', site: 'Sasti OB'}}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Drafts (3)'}));
  const table = within(screen.getByRole('region', {name: 'Saved trial drafts'})).getByRole('table');
  expect(within(table).getAllByRole('columnheader')[0].querySelector('.sort-header')).toBeNull();
  fireEvent.click(heading('Candidate'));
  expect(column(table, 1)).toEqual(['TF/2026-27/0002', 'TF/2026-27/0003', 'TF/2026-27/0001']);
  fireEvent.click(within(bodyRows(table)[0]).getByRole('checkbox'));
  expect(screen.getByRole('checkbox', {name: 'Select draft TF/2026-27/0002'})).toBeChecked();
  expect(screen.getByRole('checkbox', {name: 'Select draft TF/2026-27/0003'})).not.toBeChecked();
  fireEvent.click(heading('Saved'));
  expect(column(table, 1)).toEqual(['TF/2026-27/0001', 'TF/2026-27/0002', 'TF/2026-27/0003']);
  expect(within(bodyRows(table)[1]).getByRole('checkbox')).toBeChecked();
  fireEvent.click(screen.getByRole('button', {name: 'Delete selected (1)'}));
  await waitFor(() => expect(listTrialDrafts().map(d => d.formNo)).toEqual(['TF/2026-27/0003', 'TF/2026-27/0001']));
});
