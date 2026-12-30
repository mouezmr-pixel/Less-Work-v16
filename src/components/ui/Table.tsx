import React from 'react';

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  children: React.ReactNode;
}

export const Table: React.FC<TableProps> = ({ children, className = '', ...props }) => {
  return (
    <div className="ui-table w-full overflow-x-auto border border-[var(--line)] rounded-xl bg-[var(--surface)]">
      <table className={`w-full text-start border-collapse ${className}`} {...props}>
        {children}
      </table>
    </div>
  );
};

export const TableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <thead className={`bg-[var(--surface-subtle)] border-b border-[var(--line)] sticky top-0 z-[var(--z-sticky)] ${className}`} {...props}>
      {children}
    </thead>
  );
};

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <tbody className={`divide-y divide-[var(--line)] ${className}`} {...props}>
      {children}
    </tbody>
  );
};

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <tr className={`hover:bg-[var(--surface-subtle)]/70 transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${className}`} {...props}>
      {children}
    </tr>
  );
};

export interface TableHeadProps extends Omit<React.ThHTMLAttributes<HTMLTableCellElement>, 'align'> {
  align?: 'start' | 'center' | 'end';
}

export const TableHead: React.FC<TableHeadProps> = ({
  children,
  align = 'start',
  className = '',
  ...props
}) => {
  const alignClass = align === 'end' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
  return (
    <th
      className={`px-2.5 lg:px-4 py-2.5 lg:py-3 text-xs font-semibold text-[var(--mute)] select-none whitespace-nowrap ${alignClass} ${className}`}
      {...props}
    >
      {children}
    </th>
  );
};

export interface TableCellProps extends Omit<React.TdHTMLAttributes<HTMLTableCellElement>, 'align'> {
  align?: 'start' | 'center' | 'end';
  numeric?: boolean;
}

export const TableCell: React.FC<TableCellProps> = ({
  children,
  align = 'start',
  numeric = false,
  className = '',
  ...props
}) => {
  const alignClass = numeric || align === 'end' ? 'text-end tabular-nums' : align === 'center' ? 'text-center' : 'text-start';
  return (
    <td className={`px-2.5 lg:px-4 py-2.5 lg:py-3 text-sm text-[var(--ink)] ${alignClass} ${className}`} {...props}>
      {children}
    </td>
  );
};

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({ rows = 4, cols = 4 }) => {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <TableRow key={rIdx}>
          {Array.from({ length: cols }).map((_, cIdx) => (
            <TableCell key={cIdx}>
              <div
                className={`h-4 bg-[var(--surface-subtle)] rounded animate-pulse ${
                  cIdx === 0 ? 'w-3/4' : cIdx === cols - 1 ? 'w-16 ms-auto' : 'w-1/2'
                }`}
              />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
};
