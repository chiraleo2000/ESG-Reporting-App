import React from 'react';
import { clsx } from 'clsx';
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';

// Table Root
interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  variant?: 'default' | 'striped' | 'bordered';
}

export const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, variant = 'default', ...props }, ref) => {
    const variants = {
      default: '',
      striped: '[&_tbody_tr:nth-child(even)]:bg-earth-50/70 dark:[&_tbody_tr:nth-child(even)]:bg-earth-800/40',
      bordered: '[&_th]:border [&_td]:border border-earth-200 dark:border-earth-700',
    };

    return (
      <div className="w-full overflow-auto rounded-lg border border-earth-200 dark:border-earth-700">
        <table
          ref={ref}
          className={clsx(
            'w-full caption-bottom text-sm',
            variants[variant],
            className
          )}
          {...props}
        />
      </div>
    );
  }
);
Table.displayName = 'Table';

// Table Header
export const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    className={clsx(
      'sticky top-0 z-10 bg-earth-50 dark:bg-earth-800/90 [&_tr]:border-b border-earth-200 dark:border-earth-700',
      className
    )}
    {...props}
  />
));
TableHeader.displayName = 'TableHeader';

// Table Body
export const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={clsx(
      '[&_tr:last-child]:border-0 bg-white dark:bg-earth-900',
      className
    )}
    {...props}
  />
));
TableBody.displayName = 'TableBody';

// Table Row
export const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={clsx(
      'border-b border-earth-100 dark:border-earth-800 transition-colors',
      'hover:bg-earth-50/80 dark:hover:bg-earth-800/50',
      'data-[state=selected]:bg-teal-50/60 dark:data-[state=selected]:bg-earth-800',
      className
    )}
    {...props}
  />
));
TableRow.displayName = 'TableRow';

function getSortIcon(sortDirection?: 'asc' | 'desc' | null) {
  if (sortDirection === 'asc') return ChevronUp;
  if (sortDirection === 'desc') return ChevronDown;
  return ChevronsUpDown;
}

// Table Head Cell
interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  sortable?: boolean;
  numeric?: boolean;
  sortDirection?: 'asc' | 'desc' | null;
  onSort?: () => void;
}

export const TableHead = React.forwardRef<HTMLTableCellElement, TableHeadProps>(
  ({ className, children, sortable, numeric, sortDirection, onSort, ...props }, ref) => {
    const SortIcon = getSortIcon(sortDirection);

    return (
      <th
        ref={ref}
        className={clsx(
          'h-10 px-3.5 align-middle text-[11px] font-semibold uppercase tracking-wider',
          numeric ? 'text-right font-mono' : 'text-left',
          'text-earth-500 dark:text-earth-400',
          sortable && 'cursor-pointer select-none hover:bg-earth-100 dark:hover:bg-earth-700',
          className
        )}
        onClick={sortable ? onSort : undefined}
        {...props}
      >
        <div className={clsx('flex items-center gap-1.5', numeric && 'justify-end')}>
          {children}
          {sortable && (
            <SortIcon className={clsx(
              'w-3.5 h-3.5',
              sortDirection ? 'text-teal-600' : 'text-earth-400'
            )} />
          )}
        </div>
      </th>
    );
  }
);
TableHead.displayName = 'TableHead';

// Table Cell
interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
}

export const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, numeric, ...props }, ref) => (
    <td
      ref={ref}
      className={clsx(
        'px-3.5 py-2.5 align-middle text-earth-700 dark:text-earth-300',
        numeric && 'text-right font-mono tabular-nums',
        className
      )}
      {...props}
    />
  )
);
TableCell.displayName = 'TableCell';

// Table Caption
export const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={clsx(
      'mt-3 text-xs font-mono text-earth-500 dark:text-earth-400',
      className
    )}
    {...props}
  />
));
TableCaption.displayName = 'TableCaption';

// Table Footer (Accounting Totals Rule)
export const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={clsx(
      'border-t-2 border-earth-300 dark:border-earth-600',
      'bg-earth-50 dark:bg-earth-800/80 font-mono tabular-nums font-semibold text-earth-900 dark:text-earth-100',
      className
    )}
    {...props}
  />
));
TableFooter.displayName = 'TableFooter';

// Empty State for Table
interface TableEmptyProps {
  icon?: React.ReactNode;
  title?: string;
  description?: string;
  action?: React.ReactNode;
  colSpan?: number;
}

export const TableEmpty: React.FC<TableEmptyProps> = ({
  icon,
  title = 'No data found',
  description = 'There are no items to display.',
  action,
  colSpan = 5,
}) => {
  return (
    <TableRow className="hover:bg-transparent dark:hover:bg-transparent">
      <TableCell colSpan={colSpan} className="h-44">
        <div className="flex flex-col items-center justify-center text-center py-8">
          {icon && (
            <div className="w-11 h-11 mb-3 text-earth-300 dark:text-earth-600">
              {icon}
            </div>
          )}
          <h3 className="text-base font-medium text-earth-700 dark:text-earth-300 mb-1">
            {title}
          </h3>
          <p className="text-sm text-earth-500 dark:text-earth-400 mb-4">
            {description}
          </p>
          {action}
        </div>
      </TableCell>
    </TableRow>
  );
};
