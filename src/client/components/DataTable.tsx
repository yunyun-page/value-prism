import type {
  HTMLAttributes,
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react';

type DataTableLabelProps =
  | {
      /** Accessible table title rendered inside a native `<caption>` element. */
      caption: ReactNode;
      /** Visually hide the caption with `sr-only` while keeping it available to assistive tech. Defaults to `true`. */
      captionVisuallyHidden?: boolean;
      captionClassName?: string;
      'aria-labelledby'?: string;
    }
  | {
      caption?: undefined;
      captionVisuallyHidden?: never;
      captionClassName?: never;
      /** ID of a visible heading element that labels this table. */
      'aria-labelledby': string;
    };

export type DataTableProps = Omit<TableHTMLAttributes<HTMLTableElement>, 'aria-labelledby'> &
  DataTableLabelProps & {
    wrapperClassName?: string;
  };

/**
 * Semantic data table wrapper that enforces an accessible name (`<caption>` or
 * `aria-labelledby`) and restricts horizontal scrolling to the outer wrapper so
 * native `<table>` display semantics remain intact in Safari + VoiceOver.
 */
export function DataTable({
  caption,
  captionVisuallyHidden = true,
  captionClassName,
  wrapperClassName,
  children,
  ...tableProps
}: DataTableProps) {
  return (
    <div className={wrapperClassName ? `overflow-x-auto ${wrapperClassName}` : 'overflow-x-auto'}>
      <table {...tableProps}>
        {caption !== undefined && (
          <caption className={captionVisuallyHidden ? 'sr-only' : captionClassName}>
            {caption}
          </caption>
        )}
        {children}
      </table>
    </div>
  );
}

export function DataTableHead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...props} />;
}

export function DataTableBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...props} />;
}

export function DataTableRow(props: HTMLAttributes<HTMLTableRowElement>) {
  return <tr {...props} />;
}

export type DataTableColumnHeaderProps = Omit<ThHTMLAttributes<HTMLTableCellElement>, 'scope'> & {
  scope?: 'col' | 'colgroup';
};

export function DataTableColumnHeader({ scope = 'col', ...props }: DataTableColumnHeaderProps) {
  return <th scope={scope} {...props} />;
}

export type DataTableRowHeaderProps = Omit<ThHTMLAttributes<HTMLTableCellElement>, 'scope'> & {
  scope?: 'row' | 'rowgroup';
};

export function DataTableRowHeader({ scope = 'row', ...props }: DataTableRowHeaderProps) {
  return <th scope={scope} {...props} />;
}

export function DataTableCell(props: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td {...props} />;
}
