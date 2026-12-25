import {
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
  type TableHTMLAttributes,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react';

export interface OverflowMeasurableElement {
  readonly scrollWidth: number;
  readonly clientWidth: number;
}

export interface OverflowResizeObserverLike {
  observe(target: Element): void;
  disconnect(): void;
}

export type OverflowResizeObserverConstructor = new (
  callback: () => void,
) => OverflowResizeObserverLike;

export interface HorizontalOverflowEnvironment {
  readonly ResizeObserverCtor?: OverflowResizeObserverConstructor;
  readonly addResizeListener?: (listener: () => void) => () => void;
}

/**
 * Returns true when horizontal content exceeds the visible container width
 * beyond a 1px subpixel-rounding tolerance.
 */
export function hasHorizontalOverflow(container: OverflowMeasurableElement | null): boolean {
  if (!container) return false;
  return container.scrollWidth > container.clientWidth + 1;
}

/**
 * Framework-agnostic observer that watches both the outer scroll wrapper and
 * inner table for width changes via ResizeObserver and window resize events.
 */
export function observeHorizontalOverflow(
  wrapper: (OverflowMeasurableElement & Element) | null,
  table: Element | null,
  onChange: (isOverflowing: boolean) => void,
  env: HorizontalOverflowEnvironment = {},
): () => void {
  if (!wrapper) {
    onChange(false);
    return () => {};
  }

  let lastValue: boolean | null = null;
  const measure = () => {
    const next = hasHorizontalOverflow(wrapper);
    if (next !== lastValue) {
      lastValue = next;
      onChange(next);
    }
  };

  measure();

  let observer: OverflowResizeObserverLike | null = null;
  if (env.ResizeObserverCtor) {
    observer = new env.ResizeObserverCtor(() => {
      measure();
    });
    observer.observe(wrapper);
    if (table) {
      observer.observe(table);
    }
  }

  const removeResizeListener = env.addResizeListener ? env.addResizeListener(measure) : undefined;

  return () => {
    observer?.disconnect();
    removeResizeListener?.();
  };
}

/**
 * Tracks whether a DataTable scroll wrapper overflows horizontally so keyboard
 * focus (`tabIndex={0}`) and landmark semantics (`role="region"`) are applied
 * only when horizontal scrolling is actually needed (WCAG 2.2 SC 2.1.1).
 */
export function useHorizontalOverflow(
  wrapperRef: RefObject<HTMLDivElement | null>,
  tableRef: RefObject<HTMLTableElement | null>,
): boolean {
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    return observeHorizontalOverflow(wrapperRef.current, tableRef.current, setIsOverflowing, {
      ResizeObserverCtor: typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined,
      addResizeListener: (listener) => {
        window.addEventListener('resize', listener, { passive: true });
        return () => window.removeEventListener('resize', listener);
      },
    });
  }, [wrapperRef, tableRef]);

  return isOverflowing;
}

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
 * `aria-labelledby`), restricts horizontal scrolling to the outer wrapper so
 * native `<table>` display semantics remain intact in Safari + VoiceOver, and
 * exposes a keyboard-focusable named scroll region only when overflowing.
 */
export function DataTable({
  caption,
  captionVisuallyHidden = true,
  captionClassName,
  wrapperClassName,
  children,
  'aria-labelledby': ariaLabelledBy,
  ...tableProps
}: DataTableProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const generatedCaptionId = useId();
  const isOverflowing = useHorizontalOverflow(wrapperRef, tableRef);

  const captionId = caption !== undefined ? generatedCaptionId : undefined;
  const regionLabelledBy = ariaLabelledBy ?? captionId;
  const baseWrapperClass = 'overflow-x-auto focus-visible:-outline-offset-2';
  const mergedWrapperClass = wrapperClassName ? `${baseWrapperClass} ${wrapperClassName}` : baseWrapperClass;

  return (
    <div
      ref={wrapperRef}
      className={mergedWrapperClass}
      tabIndex={isOverflowing ? 0 : undefined}
      role={isOverflowing ? 'region' : undefined}
      aria-labelledby={isOverflowing ? regionLabelledBy : undefined}
    >
      <table ref={tableRef} aria-labelledby={ariaLabelledBy} {...tableProps}>
        {caption !== undefined && (
          <caption id={captionId} className={captionVisuallyHidden ? 'sr-only' : captionClassName}>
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
