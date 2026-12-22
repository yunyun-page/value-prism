import { describe, expect, it, vi } from 'vitest';
import {
  computeStickyScrollPaddingPx,
  DEFAULT_FOCUS_RING_BUFFER_PX,
  observeStickyScrollPadding,
  STICKY_SCROLL_PADDING_VARS,
  type StickyResizeObserverLike,
} from '@/client/lib/useStickyScrollPadding';

function createMockElement(height: number): Element {
  let currentHeight = height;
  return {
    getBoundingClientRect: () => ({ height: currentHeight }),
    __setHeight: (next: number) => {
      currentHeight = next;
    },
  } as unknown as Element;
}

function setMockHeight(el: Element, next: number): void {
  (el as unknown as { __setHeight: (h: number) => void }).__setHeight(next);
}

function createMockRoot() {
  const values = new Map<string, string>();
  return {
    values,
    root: {
      style: {
        setProperty: vi.fn((prop: string, val: string) => {
          values.set(prop, val);
        }),
      },
    },
  };
}

describe('computeStickyScrollPaddingPx', () => {
  it('adds element height, computed edge offset, and default 12px focus-ring buffer', () => {
    const header = createMockElement(64);
    expect(
      computeStickyScrollPaddingPx(header, 'top', DEFAULT_FOCUS_RING_BUFFER_PX, () => ({
        top: '0px',
        bottom: 'auto',
      })),
    ).toBe(76);

    const compareBar = createMockElement(53);
    expect(
      computeStickyScrollPaddingPx(compareBar, 'bottom', DEFAULT_FOCUS_RING_BUFFER_PX, () => ({
        top: 'auto',
        bottom: '15px',
      })),
    ).toBe(80);
  });

  it('rounds fractional heights and edge offsets upward to prevent subpixel clipping', () => {
    const mobileHeader = createMockElement(106.25);
    expect(
      computeStickyScrollPaddingPx(mobileHeader, 'top', 12, () => ({
        top: '0.5px',
        bottom: 'auto',
      })),
    ).toBe(119);
  });

  it('ignores non-numeric or negative edge offsets and returns 0 for collapsed elements', () => {
    const bar = createMockElement(94);
    expect(
      computeStickyScrollPaddingPx(bar, 'bottom', 12, () => ({
        top: 'auto',
        bottom: 'auto',
      })),
    ).toBe(106);

    const negativeOffset = createMockElement(50);
    expect(
      computeStickyScrollPaddingPx(negativeOffset, 'top', 12, () => ({
        top: '-10px',
        bottom: 'auto',
      })),
    ).toBe(62);

    const hidden = createMockElement(0);
    expect(
      computeStickyScrollPaddingPx(hidden, 'bottom', 12, () => ({
        top: 'auto',
        bottom: '15px',
      })),
    ).toBe(0);
  });
});

describe('observeStickyScrollPadding', () => {
  it('measures immediately, updates on ResizeObserver notifications, and resets to 0px on cleanup', () => {
    const { root, values } = createMockRoot();
    const element = createMockElement(64);
    let observerCallback: (() => void) | null = null;
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();

    class FakeResizeObserver implements StickyResizeObserverLike {
      constructor(cb: () => void) {
        observerCallback = cb;
      }
      observe(target: Element) {
        observeSpy(target);
      }
      disconnect() {
        disconnectSpy();
      }
    }

    const cleanup = observeStickyScrollPadding(
      element,
      { edge: 'top' },
      {
        root,
        getComputedStyle: () => ({ top: '0px', bottom: 'auto' }),
        ResizeObserverCtor: FakeResizeObserver,
      },
    );

    expect(observeSpy).toHaveBeenCalledWith(element);
    expect(values.get(STICKY_SCROLL_PADDING_VARS.top)).toBe('76px');

    // Simulate mobile breakpoint adding TopNav (height grows to 106px)
    setMockHeight(element, 106);
    observerCallback!();
    expect(values.get(STICKY_SCROLL_PADDING_VARS.top)).toBe('118px');

    // Unmount cleanup disconnects observer and resets CSS variable to 0px
    cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(values.get(STICKY_SCROLL_PADDING_VARS.top)).toBe('0px');
  });

  it('tracks bottom edge offset changes on window resize and resets immediately when inactive', () => {
    const { root, values } = createMockRoot();
    const bar = createMockElement(53);
    let bottomOffset = '15px';
    let resizeHandler: (() => void) | null = null;
    const removeResizeSpy = vi.fn();

    const cleanup = observeStickyScrollPadding(
      bar,
      { edge: 'bottom', active: true },
      {
        root,
        getComputedStyle: () => ({ top: 'auto', bottom: bottomOffset }),
        addResizeListener: (listener) => {
          resizeHandler = listener;
          return removeResizeSpy;
        },
      },
    );

    expect(values.get(STICKY_SCROLL_PADDING_VARS.bottom)).toBe('80px');

    // Simulate 200% text zoom increasing both bar height and bottom-4 (1rem -> 30px)
    setMockHeight(bar, 104);
    bottomOffset = '30px';
    resizeHandler!();
    expect(values.get(STICKY_SCROLL_PADDING_VARS.bottom)).toBe('146px');

    cleanup();
    expect(removeResizeSpy).toHaveBeenCalledTimes(1);
    expect(values.get(STICKY_SCROLL_PADDING_VARS.bottom)).toBe('0px');

    // Inactive invocation resets to 0px without attaching listeners
    values.set(STICKY_SCROLL_PADDING_VARS.bottom, '99px');
    const inactiveCleanup = observeStickyScrollPadding(
      bar,
      { edge: 'bottom', active: false },
      { root },
    );
    expect(values.get(STICKY_SCROLL_PADDING_VARS.bottom)).toBe('0px');
    inactiveCleanup();
  });

  it('resets to 0px when element is null', () => {
    const { root, values } = createMockRoot();
    values.set(STICKY_SCROLL_PADDING_VARS.bottom, '80px');

    const cleanup = observeStickyScrollPadding(null, { edge: 'bottom', active: true }, { root });
    expect(values.get(STICKY_SCROLL_PADDING_VARS.bottom)).toBe('0px');
    cleanup();
  });
});
