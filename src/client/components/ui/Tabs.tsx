import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  tabListClassName?: string;
  panelClassName?: string;
}

/**
 * Pure keyboard-navigation resolver for WAI-ARIA horizontal tabs.
 * Returns the next enabled tab index for ArrowRight, ArrowLeft, Home, or End,
 * or null if the key is not handled or no enabled tab exists.
 */
export function resolveNextTabIndex(
  currentIndex: number,
  key: string,
  disabledFlags: readonly boolean[],
): number | null {
  const count = disabledFlags.length;
  if (count === 0) return null;

  const findNextEnabled = (startIndex: number, step: 1 | -1): number | null => {
    for (let offset = 1; offset <= count; offset += 1) {
      const candidate = (startIndex + step * offset + count) % count;
      if (!disabledFlags[candidate]) return candidate;
    }
    return null;
  };

  if (key === 'ArrowRight') {
    return findNextEnabled(currentIndex, 1);
  }
  if (key === 'ArrowLeft') {
    return findNextEnabled(currentIndex, -1);
  }
  if (key === 'Home') {
    const first = disabledFlags.findIndex((disabled) => !disabled);
    return first >= 0 ? first : null;
  }
  if (key === 'End') {
    for (let i = count - 1; i >= 0; i -= 1) {
      if (!disabledFlags[i]) return i;
    }
    return null;
  }
  return null;
}

export function Tabs<T extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel,
  tabListClassName = 'flex border-b px-4 pt-3 gap-4 text-sm font-semibold overflow-x-auto scrollbar-none',
  panelClassName = 'p-4',
}: TabsProps<T>) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (items.length === 0) return null;

  const resolvedActiveIndex = items.findIndex((item) => item.id === activeId);
  const focusableIndex = resolvedActiveIndex >= 0 ? resolvedActiveIndex : 0;
  const disabledFlags = items.map((item) => Boolean(item.disabled));

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const nextIndex = resolveNextTabIndex(index, event.key, disabledFlags);
    if (nextIndex === null) return;
    event.preventDefault();
    const nextItem = items[nextIndex];
    if (!nextItem) return;
    onChange(nextItem.id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={tabListClassName}
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {items.map((item, idx) => {
          const isActive = idx === focusableIndex;
          const tabId = `${baseId}-tab-${item.id}`;
          const panelId = `${baseId}-panel-${item.id}`;

          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={panelId}
              tabIndex={isActive ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              className={`pb-2.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                isActive ? 'font-bold' : 'font-semibold'
              }`}
              style={{
                borderColor: isActive ? 'var(--accent-blue)' : 'transparent',
                color: isActive ? 'var(--accent-blue)' : 'var(--ink-muted)',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {items.map((item, idx) => {
        const isActive = idx === focusableIndex;
        const tabId = `${baseId}-tab-${item.id}`;
        const panelId = `${baseId}-panel-${item.id}`;

        return (
          <div
            key={item.id}
            id={panelId}
            role="tabpanel"
            aria-labelledby={tabId}
            hidden={!isActive}
            tabIndex={isActive ? 0 : undefined}
            className={panelClassName}
          >
            {isActive ? item.content : null}
          </div>
        );
      })}
    </>
  );
}
