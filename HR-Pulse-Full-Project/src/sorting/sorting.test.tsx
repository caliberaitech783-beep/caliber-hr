import {afterEach, expect, it} from 'vitest';
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import {comparableValue, emptySortValue, nextSort, NO_SORT, sortRows} from './sortRows';
import {SortableHeader, useTableSort} from './SortableHeader';

afterEach(cleanup);

// Owner, 30 Nov 2026 (sorting audit part 1): the same smart sorting as Pulse-II, built into HR Pulse.
const order = (values: string[], direction: 'asc' | 'desc' = 'asc') =>
  sortRows(values.map(value => ({value})), {key: 'value', direction}, row => row.value).map(row => row.value);

it('reads amounts written with ₹ and Indian commas, and percentages, as numbers', () => {
  expect(order(['₹1,00,000', '₹2,49,597', '₹9,850', '₹41,110'])).toEqual(['₹9,850', '₹41,110', '₹1,00,000', '₹2,49,597']);
  expect(order(['16,500', '1409', '-₹500', '1,375'])).toEqual(['-₹500', '1,375', '1409', '16,500']);
  expect(comparableValue('Rs. 1,250/-')).toBe(1250);
  expect(order(['100%', '7.5%', '45 %'])).toEqual(['7.5%', '45 %', '100%']);
});

it('sorts dates in every written form, months and times of day in calendar order', () => {
  expect(order(['29 Nov 2026', '3 Dec 2026', '1 Nov 2026', '15-Oct-2026'])).toEqual(['15-Oct-2026', '1 Nov 2026', '29 Nov 2026', '3 Dec 2026']);
  expect(order(['29-11-2026', '03-12-26', '01/11/2026', '2026-10-15'])).toEqual(['2026-10-15', '01/11/2026', '29-11-2026', '03-12-26']);
  expect(order(['Jan 2027', 'Nov 2026', 'December 2026', 'Sept 2026'])).toEqual(['Sept 2026', 'Nov 2026', 'December 2026', 'Jan 2027']);
  expect(order(['2:05 pm', '11:00 am', '12:15 am', '18:30'])).toEqual(['12:15 am', '11:00 am', '2:05 pm', '18:30']);
  expect(typeof comparableValue('Novelty 2026')).toBe('string');
});

it('sorts IDs with numbers as people read them and keeps blanks last both ways', () => {
  expect(order(['CMLL101', 'CMLL2', 'CMLL10'])).toEqual(['CMLL2', 'CMLL10', 'CMLL101']);
  expect(order(['₹500', '—', '₹90', '', '₹1,200'])).toEqual(['₹90', '₹500', '₹1,200', '—', '']);
  expect(order(['₹500', '—', '₹90', '', '₹1,200'], 'desc')).toEqual(['₹1,200', '₹500', '₹90', '—', '']);
  for (const blank of [null, undefined, '', ' ', '—', '-', 'N/A']) expect(emptySortValue(blank)).toBe(true);
  for (const value of [0, false, '0', 'A']) expect(emptySortValue(value)).toBe(false);
});

it('one click: low to high, high to low, then the order the table opened in', () => {
  let sort = NO_SORT;
  sort = nextSort(sort, 'site'); expect(sort).toEqual({key: 'site', direction: 'asc'});
  sort = nextSort(sort, 'site'); expect(sort).toEqual({key: 'site', direction: 'desc'});
  sort = nextSort(sort, 'site'); expect(sort).toEqual(NO_SORT);
  const byDate = {key: 'date', direction: 'desc' as const};
  expect(nextSort(byDate, 'date', byDate)).toEqual({key: 'date', direction: 'asc'});
  expect(nextSort({key: 'site', direction: 'desc'}, '', byDate)).toEqual(byDate);
});

function People() {
  const rows = [{id: 'CMLL10', pay: '₹41,110'}, {id: 'CMLL2', pay: '₹1,00,000'}, {id: 'CMLL7', pay: '—'}, {id: 'CMLL31', pay: '₹9,850'}];
  const {sorted, sort, onSort} = useTableSort(rows, (row, key) => row[key as 'id' | 'pay']);
  return <table><thead><tr><th>Sr. No.</th><SortableHeader label="Employee ID" sortKey="id" sort={sort} onSort={onSort} /><SortableHeader label="Gross" sortKey="pay" sort={sort} onSort={onSort} /><th>Action</th></tr></thead>
    <tbody>{sorted.map((row, index) => <tr key={row.id}><td>{index + 1}</td><td>{row.id}</td><td>{row.pay}</td><td><button type="button">View</button></td></tr>)}</tbody></table>;
}

it('a heading sorts its table on one click, and the third click puts it back', () => {
  render(<People />);
  const column = (index: number) => screen.getAllByRole('row').slice(1).map(row => within(row).getAllByRole('cell')[index].textContent);
  const gross = screen.getByRole('button', {name: /Gross/});
  expect(column(2)).toEqual(['₹41,110', '₹1,00,000', '—', '₹9,850']);
  fireEvent.click(gross);
  expect(column(2)).toEqual(['₹9,850', '₹41,110', '₹1,00,000', '—']);
  expect(screen.getByRole('columnheader', {name: /Gross/})).toHaveAttribute('aria-sort', 'ascending');
  expect(column(0)).toEqual(['1', '2', '3', '4']);
  fireEvent.click(gross);
  expect(column(2)).toEqual(['₹1,00,000', '₹41,110', '₹9,850', '—']);
  fireEvent.click(gross);
  expect(column(2)).toEqual(['₹41,110', '₹1,00,000', '—', '₹9,850']);
  expect(screen.getByRole('columnheader', {name: /Gross/})).toHaveAttribute('aria-sort', 'none');
  fireEvent.click(screen.getByRole('button', {name: /Employee ID/}));
  expect(column(1)).toEqual(['CMLL2', 'CMLL7', 'CMLL10', 'CMLL31']);
  expect(screen.getByRole('button', {name: /Employee ID/})).toHaveAttribute('title', 'Sort by Employee ID');
});
