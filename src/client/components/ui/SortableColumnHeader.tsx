import { ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface SortableColumnHeaderProps {
  column: string;
  label: string;
  activeSortBy: string;
  activeSortDir: SortDirection;
  onSort: (column: string) => void;
  align?: 'left' | 'right' | 'center';
  className?: string;
}

const ALIGN_CLASS: Record<NonNullable<SortableColumnHeaderProps['align']>, string> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
};

export function SortableColumnHeader({
  column,
  label,
  activeSortBy,
  activeSortDir,
  onSort,
  align = 'left',
  className,
}: SortableColumnHeaderProps) {
  const ariaSort: 'ascending' | 'descending' | 'none' =
    activeSortBy === column ? (activeSortDir === 'asc' ? 'ascending' : 'descending') : 'none';

  const thClassName = ['py-3 px-3 font-semibold', ALIGN_CLASS[align], className].filter(Boolean).join(' ');

  return (
    <th scope="col" aria-sort={ariaSort} className={thClassName}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className="inline-flex items-center gap-1 cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6"
      >
        {label} <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
      </button>
    </th>
  );
}
