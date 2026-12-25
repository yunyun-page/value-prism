import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Search } from 'lucide-react';

export interface SearchComboboxProps<T> {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (next: string) => void;
  items: readonly T[];
  getItemKey: (item: T) => string;
  onSelect: (item: T) => void;
  renderOption: (item: T, isActive: boolean) => ReactNode;
  listboxLabel?: string;
  className?: string;
  maxHeightClassName?: string;
}

/**
 * Pure keyboard-navigation resolver for WAI-ARIA combobox option index.
 * Supports ArrowDown and ArrowUp with wrap-around from the inactive (-1) state.
 */
export function resolveNextComboboxIndex(currentIndex: number, key: string, itemCount: number): number | null {
  if (itemCount <= 0) return null;
  if (key === 'ArrowDown') {
    if (currentIndex < 0 || currentIndex >= itemCount - 1) return 0;
    return currentIndex + 1;
  }
  if (key === 'ArrowUp') {
    if (currentIndex <= 0) return itemCount - 1;
    return currentIndex - 1;
  }
  return null;
}

export function SearchCombobox<T>({
  label,
  placeholder,
  value,
  onChange,
  items,
  getItemKey,
  onSelect,
  renderOption,
  listboxLabel,
  className = 'relative max-w-md',
  maxHeightClassName = 'max-h-64',
}: SearchComboboxProps<T>) {
  const baseId = useId();
  const inputId = `${baseId}-input`;
  const listboxId = `${baseId}-listbox`;
  const getOptionId = (index: number) => `${baseId}-option-${index}`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [dismissed, setDismissed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const isOpen = !dismissed && items.length > 0;
  const clampedActiveIndex = isOpen && activeIndex >= 0 && activeIndex < items.length ? activeIndex : -1;
  const activeDescendantId = clampedActiveIndex >= 0 ? getOptionId(clampedActiveIndex) : undefined;

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setDismissed(true);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || clampedActiveIndex < 0) return;
    const optionEl = optionRefs.current.get(clampedActiveIndex);
    optionEl?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, clampedActiveIndex]);

  const handleSelect = (item: T) => {
    onSelect(item);
    setDismissed(true);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (items.length === 0) return;
      event.preventDefault();
      if (!isOpen) {
        setDismissed(false);
        setActiveIndex(event.key === 'ArrowDown' ? 0 : items.length - 1);
        return;
      }
      const next = resolveNextComboboxIndex(clampedActiveIndex, event.key, items.length);
      if (next !== null) setActiveIndex(next);
      return;
    }

    if (event.key === 'Enter' && isOpen && clampedActiveIndex >= 0) {
      const selected = items[clampedActiveIndex];
      if (selected !== undefined) {
        event.preventDefault();
        handleSelect(selected);
      }
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      setDismissed(true);
      setActiveIndex(-1);
    }
  };

  return (
    <div ref={containerRef} className={className}>
      <label
        htmlFor={inputId}
        className="block text-xs font-semibold mb-1.5"
        style={{ color: 'var(--ink-secondary)' }}
      >
        {label}
      </label>
      <div
        className="flex items-center gap-2 px-3 py-2 rounded-lg border"
        style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)' }}
      >
        <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendantId}
          autoComplete="off"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setDismissed(false);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            if (items.length > 0) setDismissed(false);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex-1 min-w-0 bg-transparent text-sm outline-none"
          style={{ color: 'var(--ink-primary)' }}
        />
      </div>

      <div
        id={listboxId}
        role="listbox"
        aria-label={listboxLabel ?? label}
        hidden={!isOpen}
        className={`absolute z-20 mt-1 w-full rounded-lg border divide-y overflow-y-auto ${maxHeightClassName}`}
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        {isOpen &&
          items.map((item, idx) => {
            const isActive = idx === clampedActiveIndex;
            return (
              <div
                key={getItemKey(item)}
                ref={(el) => {
                  if (el) {
                    optionRefs.current.set(idx, el);
                  } else {
                    optionRefs.current.delete(idx);
                  }
                }}
                id={getOptionId(idx)}
                role="option"
                aria-selected={isActive}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelect(item)}
                className="w-full px-3 py-2 flex items-center justify-between text-left text-xs cursor-pointer transition-colors border-l-3"
                style={{
                  background: isActive ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
                  borderLeftColor: isActive ? 'var(--accent-blue)' : 'transparent',
                }}
              >
                {renderOption(item, isActive)}
              </div>
            );
          })}
      </div>
    </div>
  );
}
