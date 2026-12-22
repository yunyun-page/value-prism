import { describe, expect, it } from 'vitest';
import { computeNextActiveIndex } from '@/client/components/layout/useComboboxListbox';

describe('computeNextActiveIndex', () => {
  it('returns null when itemCount is zero or negative', () => {
    expect(computeNextActiveIndex('ArrowDown', 0, 0)).toBeNull();
    expect(computeNextActiveIndex('ArrowUp', 0, 0)).toBeNull();
    expect(computeNextActiveIndex('Home', 0, 0)).toBeNull();
    expect(computeNextActiveIndex('End', 0, 0)).toBeNull();
    expect(computeNextActiveIndex('ArrowDown', 0, -2)).toBeNull();
  });

  it('wraps ArrowDown and ArrowUp across list boundaries', () => {
    expect(computeNextActiveIndex('ArrowDown', 0, 4)).toBe(1);
    expect(computeNextActiveIndex('ArrowDown', 3, 4)).toBe(0);
    expect(computeNextActiveIndex('ArrowUp', 0, 4)).toBe(3);
    expect(computeNextActiveIndex('ArrowUp', 2, 4)).toBe(1);
  });

  it('jumps to first and last items on Home and End', () => {
    expect(computeNextActiveIndex('Home', 3, 5)).toBe(0);
    expect(computeNextActiveIndex('End', 1, 5)).toBe(4);
  });

  it('clamps out-of-range currentIndex before stepping', () => {
    expect(computeNextActiveIndex('ArrowDown', 99, 3)).toBe(1);
    expect(computeNextActiveIndex('ArrowUp', -5, 3)).toBe(2);
  });

  it('ignores non-navigation keys', () => {
    expect(computeNextActiveIndex('Escape', 0, 3)).toBeNull();
    expect(computeNextActiveIndex('Tab', 0, 3)).toBeNull();
    expect(computeNextActiveIndex('a', 0, 3)).toBeNull();
  });
});
