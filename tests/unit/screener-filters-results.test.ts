import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VALUE_PRESETS } from '@/client/features/screener/screener.constants';
import { useScreenerFilters, type ScreenerFilterControls } from '@/client/features/screener/useScreenerFilters';
import { useScreenerResults } from '@/client/features/screener/useScreenerResults';
import { invalidateApiCache } from '@/client/lib/apiCache';

// ---------------------------------------------------------------------------
// Minimal DOM harness for React 19 + MemoryRouter in Node Vitest
// ---------------------------------------------------------------------------
class MiniNode {
  nodeType: number;
  ownerDocument: MiniDocument | null;
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];

  constructor(nodeType: number, ownerDocument: MiniDocument | null) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
  }

  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): MiniNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  appendChild<T extends MiniNode>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore<T extends MiniNode>(child: T, ref: MiniNode | null): T {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const idx = this.childNodes.indexOf(ref);
    if (idx === -1) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild<T extends MiniNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(val: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (val !== '') {
      this.appendChild(new MiniText(String(val), this.ownerDocument));
    }
  }
}

class MiniText extends MiniNode {
  private _value: string;
  constructor(value: string, ownerDocument: MiniDocument | null) {
    super(3, ownerDocument);
    this._value = value;
  }
  get nodeValue(): string {
    return this._value;
  }
  set nodeValue(v: string) {
    this._value = String(v);
  }
  override get textContent(): string {
    return this._value;
  }
  override set textContent(v: string) {
    this._value = String(v);
  }
}

class MiniElement extends MiniNode {
  tagName: string;
  nodeName: string;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  attributes = new Map<string, string>();
  listeners = new Map<string, Set<(e: unknown) => void>>();
  style: Record<string, unknown> = {};

  constructor(tagName: string, ownerDocument: MiniDocument) {
    super(1, ownerDocument);
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
}

class MiniDocument extends MiniNode {
  documentElement: MiniElement;
  body: MiniElement;
  defaultView: Record<string, unknown>;
  activeElement: MiniElement | null = null;

  constructor(win: Record<string, unknown>) {
    super(9, null);
    this.defaultView = win;
    this.documentElement = new MiniElement('html', this);
    this.body = new MiniElement('body', this);
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MiniElement {
    return new MiniElement(tag, this);
  }
  createTextNode(text: string): MiniText {
    return new MiniText(text, this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

function installMiniDom() {
  class HTMLIFrameElementMock {}
  const win: Record<string, unknown> = {
    addEventListener: () => {},
    removeEventListener: () => {},
    HTMLIFrameElement: HTMLIFrameElementMock,
  };
  const doc = new MiniDocument(win);
  win.document = doc;
  win.window = win;

  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).window = win;
  (globalThis as Record<string, unknown>).document = doc;
  (globalThis as Record<string, unknown>).HTMLElement = MiniElement;
  (globalThis as Record<string, unknown>).Element = MiniElement;
  (globalThis as Record<string, unknown>).Node = MiniNode;
  (globalThis as Record<string, unknown>).HTMLIFrameElement = HTMLIFrameElementMock;

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  return { container };
}

interface RecordedRequest {
  url: string;
  signal: AbortSignal | undefined;
  resolveRows: (rows?: unknown[], totalCount?: number) => void;
  reject: (err: unknown) => void;
}

function createFetchHarness(autoResolve = true) {
  const requests: RecordedRequest[] = [];

  const mockFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const signal = init?.signal ?? undefined;

    return new Promise<Response>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
        return;
      }
      const onAbort = () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const rec: RecordedRequest = {
        url,
        signal,
        resolveRows: (rows = [], totalCount = rows.length) => {
          signal?.removeEventListener('abort', onAbort);
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ rows, totalCount }),
          } as Response);
        },
        reject: (err: unknown) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      };
      requests.push(rec);

      if (autoResolve) {
        queueMicrotask(() => {
          if (!signal?.aborted) {
            rec.resolveRows([], 0);
          }
        });
      }
    });
  });

  vi.stubGlobal('fetch', mockFetch);
  return { mockFetch, requests };
}

interface HarnessSnapshot {
  controls: ScreenerFilterControls;
  results: ReturnType<typeof useScreenerResults>;
  search: string;
}

function mountScreenerHooks(initialEntry = '/screener') {
  const { container } = installMiniDom();
  let latest: HarnessSnapshot | null = null;

  function Probe() {
    const location = useLocation();
    const controls = useScreenerFilters();
    const results = useScreenerResults({
      queryValues: controls.queryValues,
      watchlistOnly: controls.watchlistOnly,
      page: controls.page,
    });
    latest = { controls, results, search: location.search };
    return null;
  }

  let root: Root | null = null;
  act(() => {
    root = createRoot(container as unknown as Element);
    root.render(
      createElement(MemoryRouter, { initialEntries: [initialEntry] }, createElement(Probe)),
    );
  });

  return {
    get current(): HarnessSnapshot {
      if (!latest) throw new Error('Harness not mounted');
      return latest;
    },
    unmount: () => {
      act(() => {
        root?.unmount();
      });
    },
  };
}

describe('useScreenerFilters + useScreenerResults debouncing and abort behavior', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invalidateApiCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    invalidateApiCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('debounces typing 12.5 into maxFwdPe and 5.0 into minFcfYield to 1 request each after 300ms', async () => {
    const { requests } = createFetchHarness(true);
    const harness = mountScreenerHooks();

    // Initial mount fires 1 baseline request
    await act(async () => {
      await Promise.resolve();
    });
    expect(requests).toHaveLength(1);

    // Type "12.5" character by character into maxFwdPe
    for (const next of ['1', '12', '12.', '12.5']) {
      act(() => {
        harness.current.controls.setMaxFwdPe(next);
      });
      // Draft updates immediately for responsive input
      expect(harness.current.controls.maxFwdPe).toBe(next);
      // Committed queryValues and URL stay untouched during typing
      expect(harness.current.controls.queryValues.maxFwdPe).toBe('');
      expect(harness.current.search).toBe('');
      act(() => {
        vi.advanceTimersByTime(50);
      });
    }

    // Still only the initial request during typing burst
    expect(requests).toHaveLength(1);

    // Advance past 300ms debounce window
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(requests).toHaveLength(2);
    expect(requests[1].url).toContain('maxFwdPe=12.5');
    expect(harness.current.controls.queryValues.maxFwdPe).toBe('12.5');
    expect(harness.current.search).toBe('?maxFwdPe=12.5');

    // Type "5.0" into minFcfYield
    for (const next of ['5', '5.', '5.0']) {
      act(() => {
        harness.current.controls.setMinFcfYield(next);
      });
      expect(harness.current.controls.minFcfYield).toBe(next);
      act(() => {
        vi.advanceTimersByTime(50);
      });
    }
    expect(requests).toHaveLength(2);

    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(requests).toHaveLength(3);
    expect(requests[2].url).toContain('minFcfYield=5.0');
    harness.unmount();
  });

  it('triggers 0 requests while typing AAPL in Watchlist mode and 1 request with offset=0 after 300ms', async () => {
    const { requests } = createFetchHarness(true);
    const harness = mountScreenerHooks();

    await act(async () => {
      await Promise.resolve();
    });
    expect(requests).toHaveLength(1);

    // Enable Watchlist mode -> commits immediately
    await act(async () => {
      harness.current.controls.setWatchlistOnly(true);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(2);
    expect(requests[1].url).toContain('watchlistOnly=true');

    // Type "AAPL" in Watchlist mode
    for (const next of ['A', 'AA', 'AAP', 'AAPL']) {
      act(() => {
        harness.current.controls.setQ(next);
      });
      expect(harness.current.controls.q).toBe(next);
      act(() => {
        vi.advanceTimersByTime(60);
      });
    }

    // 0 requests during typing
    expect(requests).toHaveLength(2);

    // 1 request after 300ms with offset=0
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(requests).toHaveLength(3);
    expect(requests[2].url).toContain('q=AAPL');
    expect(requests[2].url).toContain('watchlistOnly=true');
    expect(requests[2].url).toContain('offset=0');
    harness.unmount();
  });

  it('triggers 0 requests while typing AAPL on page 2 and 1 request with offset=0 after 300ms', async () => {
    const { requests } = createFetchHarness(true);
    const harness = mountScreenerHooks();

    await act(async () => {
      await Promise.resolve();
    });
    expect(requests).toHaveLength(1);

    // Navigate to page 2 (0-indexed page = 2 -> offset = 50)
    await act(async () => {
      harness.current.controls.setPage(2);
      await Promise.resolve();
    });
    expect(harness.current.controls.page).toBe(2);
    expect(requests).toHaveLength(2);
    expect(requests[1].url).toContain('offset=50');

    // Type "AAPL" while on page 2
    for (const next of ['A', 'AA', 'AAP', 'AAPL']) {
      act(() => {
        harness.current.controls.setQ(next);
      });
      // Page stays at 2 until debounced query commits
      expect(harness.current.controls.page).toBe(2);
      act(() => {
        vi.advanceTimersByTime(50);
      });
    }

    // 0 requests during typing
    expect(requests).toHaveLength(2);

    // After 300ms, page resets synchronously to 0 and fires exactly 1 request with offset=0
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(harness.current.controls.page).toBe(0);
    expect(requests).toHaveLength(3);
    expect(requests[2].url).toContain('q=AAPL');
    expect(requests[2].url).toContain('offset=0');
    harness.unmount();
  });

  it('commits presets, resetAll, and discrete actions immediately without 300ms delay', async () => {
    const { requests } = createFetchHarness(true);
    const harness = mountScreenerHooks();

    await act(async () => {
      await Promise.resolve();
    });
    expect(requests).toHaveLength(1);

    // Apply preset immediately (no timer advance!)
    const preset = VALUE_PRESETS[0];
    await act(async () => {
      harness.current.controls.applyPreset(preset);
      await Promise.resolve();
    });

    expect(requests).toHaveLength(2);
    if (preset.apply.maxFwdPe) {
      expect(requests[1].url).toContain(`maxFwdPe=${preset.apply.maxFwdPe}`);
    }

    // Advancing 300ms after preset does NOT fire a duplicate request
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(2);

    // Discrete currency change commits immediately
    await act(async () => {
      harness.current.controls.setCurrency('USD');
      await Promise.resolve();
    });
    expect(requests).toHaveLength(3);
    expect(requests[2].url).toContain('currency=USD');

    // Reset commits immediately and triggers at most 1 request (or 0 if cached)
    invalidateApiCache();
    await act(async () => {
      harness.current.controls.resetAll();
      await Promise.resolve();
    });
    expect(requests).toHaveLength(4);
    expect(harness.current.controls.queryValues.maxFwdPe).toBe('');

    // Advancing 300ms after resetAll does NOT fire a duplicate request
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(4);
    harness.unmount();
  });

  it('blocks requests and sets validation error when numeric input is invalid', async () => {
    const { requests } = createFetchHarness(true);
    const harness = mountScreenerHooks();

    await act(async () => {
      await Promise.resolve();
    });
    expect(requests).toHaveLength(1);

    act(() => {
      harness.current.controls.setMaxFwdPe('not-a-number');
    });

    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    // No network request fired for invalid numeric value; the message is localized via
    // screener.error.numeric (unit harness resolves t() to the key itself).
    expect(requests).toHaveLength(1);
    expect(harness.current.results.error).toBe('screener.error.numeric');
    expect(harness.current.results.loading).toBe(false);
    harness.unmount();
  });

  it('aborts pending in-flight requests on filter change in both standard and Watchlist modes without setting an error', async () => {
    const { requests } = createFetchHarness(false);
    const harness = mountScreenerHooks();

    // Standard mode: initial request is pending
    expect(requests).toHaveLength(1);
    expect(requests[0].signal?.aborted).toBe(false);

    // Change filter while request 0 is pending -> aborts request 0 and starts request 1
    await act(async () => {
      harness.current.controls.setCurrency('USD');
      await Promise.resolve();
    });

    expect(requests[0].signal?.aborted).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1].signal?.aborted).toBe(false);
    expect(harness.current.results.error).toBeNull();

    // Resolve request 1
    await act(async () => {
      requests[1].resolveRows([], 10);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(harness.current.results.error).toBeNull();
    expect(harness.current.results.totalCount).toBe(10);

    // Watchlist mode: enable watchlistOnly (request 2 pending)
    await act(async () => {
      harness.current.controls.setWatchlistOnly(true);
      await Promise.resolve();
    });
    expect(requests).toHaveLength(3);
    expect(requests[2].signal?.aborted).toBe(false);

    // Change sort while Watchlist request 2 is pending -> aborts request 2
    await act(async () => {
      harness.current.controls.handleSort('fwdPe');
      await Promise.resolve();
    });

    expect(requests[2].signal?.aborted).toBe(true);
    expect(requests).toHaveLength(4);
    expect(requests[3].signal?.aborted).toBe(false);
    expect(harness.current.results.error).toBeNull();

    await act(async () => {
      requests[3].resolveRows([], 5);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(harness.current.results.error).toBeNull();
    expect(harness.current.results.totalCount).toBe(5);
    harness.unmount();
  });
});
