import { useEffect, type RefObject } from 'react';

export type StickyScrollEdge = 'top' | 'bottom';

/**
 * Extra clearance beyond exact sticky chrome geometry so the 2px :focus-visible
 * outline and 2px outline-offset stay completely unobstructed.
 */
export const DEFAULT_FOCUS_RING_BUFFER_PX = 12;

export const STICKY_SCROLL_PADDING_VARS: Record<StickyScrollEdge, string> = {
  top: '--vp-scroll-padding-top',
  bottom: '--vp-scroll-padding-bottom',
};

export interface StickyScrollPaddingOptions {
  readonly edge: StickyScrollEdge;
  readonly active?: boolean;
  readonly bufferPx?: number;
}

export interface StickyMeasurableElement {
  getBoundingClientRect(): Pick<DOMRectReadOnly, 'height'>;
}

export interface StickyScrollPaddingRoot {
  readonly style: Pick<CSSStyleDeclaration, 'setProperty'>;
}

export interface StickyResizeObserverLike {
  observe(target: Element): void;
  disconnect(): void;
}

export type StickyResizeObserverConstructor = new (
  callback: () => void,
) => StickyResizeObserverLike;

export interface StickyScrollPaddingEnvironment {
  readonly root: StickyScrollPaddingRoot;
  readonly getComputedStyle?: (el: Element) => Pick<CSSStyleDeclaration, 'top' | 'bottom'>;
  readonly ResizeObserverCtor?: StickyResizeObserverConstructor;
  readonly addResizeListener?: (listener: () => void) => () => void;
}

/**
 * Computes the root scroll-padding (in px) required to keep focused controls clear
 * of a sticky element anchored to the given viewport edge, including its computed
 * sticky edge offset (e.g. `bottom-4` = 1rem) and focus-ring buffer.
 */
export function computeStickyScrollPaddingPx(
  element: StickyMeasurableElement,
  edge: StickyScrollEdge,
  bufferPx: number = DEFAULT_FOCUS_RING_BUFFER_PX,
  getComputedStyleFn?: (el: Element) => Pick<CSSStyleDeclaration, 'top' | 'bottom'>,
): number {
  const rectHeight = element.getBoundingClientRect().height;
  if (!Number.isFinite(rectHeight) || rectHeight <= 0) {
    return 0;
  }

  const rawOffset = getComputedStyleFn ? getComputedStyleFn(element as unknown as Element)[edge] : '';
  const parsedOffset = Number.parseFloat(rawOffset);
  const edgeOffset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
  const safeBuffer = Number.isFinite(bufferPx) && bufferPx > 0 ? bufferPx : 0;

  return Math.ceil(rectHeight + edgeOffset + safeBuffer);
}

/**
 * Framework-agnostic observer helper that keeps `--vp-scroll-padding-top` or
 * `--vp-scroll-padding-bottom` synced to a sticky element's live height + edge offset,
 * and resets the property to `0px` when inactive or cleaned up.
 */
export function observeStickyScrollPadding(
  element: (StickyMeasurableElement & Element) | null,
  options: StickyScrollPaddingOptions,
  env: StickyScrollPaddingEnvironment,
): () => void {
  const { edge, active = true, bufferPx = DEFAULT_FOCUS_RING_BUFFER_PX } = options;
  const cssVar = STICKY_SCROLL_PADDING_VARS[edge];
  const reset = () => {
    env.root.style.setProperty(cssVar, '0px');
  };

  if (!active || !element) {
    reset();
    return () => {};
  }

  const sync = () => {
    const px = computeStickyScrollPaddingPx(element, edge, bufferPx, env.getComputedStyle);
    env.root.style.setProperty(cssVar, `${px}px`);
  };

  sync();

  let observer: StickyResizeObserverLike | null = null;
  if (env.ResizeObserverCtor) {
    observer = new env.ResizeObserverCtor(() => {
      sync();
    });
    observer.observe(element);
  }

  const removeResizeListener = env.addResizeListener ? env.addResizeListener(sync) : undefined;

  return () => {
    observer?.disconnect();
    removeResizeListener?.();
    reset();
  };
}

/**
 * Shared React hook for sticky top/bottom chrome. Measures the referenced element
 * via ResizeObserver and updates `--vp-scroll-padding-top` or `--vp-scroll-padding-bottom`
 * on `document.documentElement` (WCAG 2.2 Technique C43).
 */
export function useStickyScrollPadding<T extends HTMLElement>(
  ref: RefObject<T | null>,
  options: StickyScrollPaddingOptions,
): void {
  const { edge, active = true, bufferPx = DEFAULT_FOCUS_RING_BUFFER_PX } = options;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    return observeStickyScrollPadding(
      ref.current,
      { edge, active, bufferPx },
      {
        root: document.documentElement,
        getComputedStyle: (el) => window.getComputedStyle(el),
        ResizeObserverCtor: typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined,
        addResizeListener: (listener) => {
          window.addEventListener('resize', listener, { passive: true });
          return () => window.removeEventListener('resize', listener);
        },
      },
    );
  }, [ref, edge, active, bufferPx]);
}
