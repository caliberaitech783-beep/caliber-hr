import {useState, type ReactNode, type ThHTMLAttributes} from 'react';
import {ArrowDown, ArrowUp, ArrowUpDown} from 'lucide-react';
import {NO_SORT, SORT_LEVEL_MAX, addSortLevel, nextSort, sortLevels, sortRows, type SortState} from './sortRows';
import './sorting.css';

export {NO_SORT, SORT_LEVEL_MAX, addSortLevel, nextSort, sortLevels, sortRows, type SortState} from './sortRows';

type HeaderProps = Omit<ThHTMLAttributes<HTMLTableCellElement>, 'onClick'> & {
  label: ReactNode;
  /** Names the column in the tooltip when `label` holds markup. */
  labelText?: string;
  sortKey: string;
  sort: SortState;
  /** `add` true asks for this column as the next column of a custom sort (useTableSort takes it). */
  onSort: (key: string, add?: boolean) => void;
};
/** A table whose sort can hold a second and third column marks its onSort so the headings offer "+". */
type MultiSort = {multi?: boolean};

/** A heading that sorts its table on one click (owner, 30 Nov 2026, sorting audit): low to high, high to low, then the
 * third click asks for no sort (`onSort('')`), which `nextSort` reads as the order the table opened in. */
export function SortableHeader({label, labelText, sortKey, sort, onSort, ...thProps}: HeaderProps) {
  const active = sort.key === sortKey;
  const name = labelText ?? (typeof label === 'string' ? label : sortKey);
  // Custom sort (owner, 6 Dec 2026): once a column is sorted, every other heading shows "+" to sort by it next
  // (Shift + click does the same); the columns in the sort carry 1, 2, 3.
  const multi = Boolean((onSort as MultiSort).multi), levels = sortLevels(sort), place = levels.findIndex(level => level.key === sortKey);
  const shown = place >= 0 ? levels[place] : null;
  const Icon = shown ? (shown.direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  const canAdd = multi && levels.length > 0 && place < 0 && levels.length < SORT_LEVEL_MAX;
  return <th {...thProps} aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
    <button type="button" className={`sort-header${shown ? ' active' : ''}`} title={`Sort by ${name}`}
      onClick={event => multi && event.shiftKey ? onSort(sortKey, true) : onSort(active && sort.direction === 'desc' ? '' : sortKey)}>
      <span>{label}</span><Icon aria-hidden="true" />{levels.length > 1 && shown && <b className="sort-level" aria-hidden="true">{place + 1}</b>}
    </button>
    {place > 0 && <button type="button" className="sort-then on" aria-label="Turn round or remove from the sort" title={`${name} is column ${place + 1} of the sort (${shown!.direction === 'asc' ? 'low to high' : 'high to low'}). Click to turn it round, again to take it out`} onClick={() => onSort(sortKey, true)}>{shown!.direction === 'asc' ? '↑' : '↓'}</button>}
    {canAdd && <button type="button" className="sort-then" aria-label="Add to the sort" title={`Then sort by ${name}`} onClick={() => onSort(sortKey, true)}>+</button>}
  </th>;
}

/** The sort state of one table and its rows in that order. `initial` is the order the table opens in. */
export function useTableSort<T>(rows: readonly T[], valueOf: (row: T, key: string) => unknown, initial: SortState = NO_SORT) {
  const [sort, setSort] = useState<SortState>(initial);
  const onSort = Object.assign((key: string, add?: boolean) => setSort(current => add ? addSortLevel(current, key) : nextSort(current, key, initial)), {multi: true});
  return {sorted: sortRows(rows, sort, valueOf), sort, onSort};
}
