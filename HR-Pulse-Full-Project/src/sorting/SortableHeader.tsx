import {useState, type ReactNode, type ThHTMLAttributes} from 'react';
import {ArrowDown, ArrowUp, ArrowUpDown} from 'lucide-react';
import {NO_SORT, nextSort, sortRows, type SortState} from './sortRows';
import './sorting.css';

export {NO_SORT, nextSort, sortRows, type SortState} from './sortRows';

type HeaderProps = Omit<ThHTMLAttributes<HTMLTableCellElement>, 'onClick'> & {
  label: ReactNode;
  /** Names the column in the tooltip when `label` holds markup. */
  labelText?: string;
  sortKey: string;
  sort: SortState;
  onSort: (key: string) => void;
};

/** A heading that sorts its table on one click (owner, 30 Nov 2026, sorting audit): low to high, high to low, then the
 * third click asks for no sort (`onSort('')`), which `nextSort` reads as the order the table opened in. */
export function SortableHeader({label, labelText, sortKey, sort, onSort, ...thProps}: HeaderProps) {
  const active = sort.key === sortKey;
  const Icon = active ? (sort.direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  const name = labelText ?? (typeof label === 'string' ? label : sortKey);
  return <th {...thProps} aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
    <button type="button" className={`sort-header${active ? ' active' : ''}`} title={`Sort by ${name}`}
      onClick={() => onSort(active && sort.direction === 'desc' ? '' : sortKey)}>
      <span>{label}</span><Icon aria-hidden="true" />
    </button>
  </th>;
}

/** The sort state of one table and its rows in that order. `initial` is the order the table opens in. */
export function useTableSort<T>(rows: readonly T[], valueOf: (row: T, key: string) => unknown, initial: SortState = NO_SORT) {
  const [sort, setSort] = useState<SortState>(initial);
  const onSort = (key: string) => setSort(current => nextSort(current, key, initial));
  return {sorted: sortRows(rows, sort, valueOf), sort, onSort};
}
