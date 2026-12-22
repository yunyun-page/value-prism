import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';

export interface UseComboboxListboxOptions {
  readonly itemCount: number;
  readonly optionIdPrefix: string;
  readonly isOpen: boolean;
  readonly onSelect: (index: number) => void;
  /** Optional key that resets activeIndex to 0 when changed (e.g. search query or result signature). */
  readonly resetKey?: string | number;
}

export interface ComboboxListboxControls {
  readonly activeIndex: number;
  readonly setActiveIndex: (index: number) => void;
  readonly getOptionId: (index: number) => string;
  readonly activeDescendantId: string | undefined;
  readonly handleKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Pure key-transition helper for combobox/listbox keyboard navigation.
 * Exported for direct unit testing alongside the hook.
 */
export function computeNextActiveIndex(
  key: string,
  currentIndex: number,
  itemCount: number,
): number | null {
  if (itemCount <= 0) return null;
  const clamped = currentIndex >= 0 && currentIndex < itemCount ? currentIndex : 0;
  switch (key) {
    case 'ArrowDown':
      return (clamped + 1) % itemCount;
    case 'ArrowUp':
      return (clamped - 1 + itemCount) % itemCount;
    case 'Home':
      return 0;
    case 'End':
      return itemCount - 1;
    default:
      return null;
  }
}

/**
 * Reusable combobox + listbox keyboard navigation hook.
 * Manages `activeIndex`, `ArrowDown`/`ArrowUp`/`Home`/`End`/`Enter`,
 * `aria-activedescendant` IDs, and `scrollIntoView({ block: 'nearest' })`.
 */
export function useComboboxListbox({
  itemCount,
  optionIdPrefix,
  isOpen,
  onSelect,
  resetKey,
}: UseComboboxListboxOptions): ComboboxListboxControls {
  const [rawActiveIndex, setRawActiveIndex] = useState(0);

  useEffect(() => {
    setRawActiveIndex(0);
  }, [resetKey]);

  const activeIndex = itemCount > 0 ? Math.min(Math.max(rawActiveIndex, 0), itemCount - 1) : -1;

  const getOptionId = useCallback(
    (index: number) => `${optionIdPrefix}-${index}`,
    [optionIdPrefix],
  );

  const activeDescendantId =
    isOpen && activeIndex >= 0 ? getOptionId(activeIndex) : undefined;

  useEffect(() => {
    if (!activeDescendantId) return;
    const activeEl = document.getElementById(activeDescendantId);
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [activeDescendantId]);

  const setActiveIndex = useCallback(
    (index: number) => {
      if (itemCount <= 0) {
        setRawActiveIndex(0);
        return;
      }
      setRawActiveIndex(Math.min(Math.max(index, 0), itemCount - 1));
    },
    [itemCount],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (itemCount <= 0) return;

      if (e.key === 'Enter') {
        if (activeIndex >= 0 && activeIndex < itemCount) {
          e.preventDefault();
          onSelect(activeIndex);
        }
        return;
      }

      const nextIndex = computeNextActiveIndex(e.key, activeIndex, itemCount);
      if (nextIndex !== null) {
        e.preventDefault();
        setRawActiveIndex(nextIndex);
      }
    },
    [activeIndex, itemCount, onSelect],
  );

  return {
    activeIndex,
    setActiveIndex,
    getOptionId,
    activeDescendantId,
    handleKeyDown,
  };
}
