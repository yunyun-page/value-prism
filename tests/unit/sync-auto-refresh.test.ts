import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/client/lib/i18n';
import { SyncHeader } from '@/client/features/sync/components/SyncHeader';
import {
  AUTO_REFRESH_MS,
  readPausedPreference,
  SYNC_AUTO_REFRESH_PAUSED_KEY,
  TICK_MS,
  useSyncHealth,
  writePausedPreference,
} from '@/client/features/sync/useSyncHealth';
import { SyncStatusPage } from '@/client/features/sync/SyncStatusPage';
import type { SyncHealthReport } from '@/shared/types';

vi.mock('@/client/lib/api', () => ({
  fetchJson: vi.fn(),
}));

import { fetchJson } from '@/client/lib/api';

const fetchJsonMock = vi.mocked(fetchJson);

function createMockReport(checkedAt = '2026-12-25T04:16:19.000Z'): SyncHealthReport {
  return {
    checkedAt,
    overallStatus: 'degraded',
    environment: 'production',
    cronSchedule: '0 6 * * 1-5 · 30 6 * * 1-5',
    storage: { database: 'cloudflare-d1', cache: 'cloudflare-kv' },
    summary: {
      total: 12,
      operational: 2,
      fallback: 1,
      stale: 0,
      error: 0,
      skipped: 0,
      notConfigured: 7,
      notApplicable: 0,
      unknown: 2,
    },
    sources: [
      {
        id: 'quotes',
        name: 'Market Quotes & Daily Bars',
        group: 'Market Data',
        stage: 'quotes',
        provider: 'github-actions-batch',
        configured: true,
        status: 'unknown',
        lastSyncAt: null,
        lastAttemptAt: null,
        lastStageStatus: null,
        lastCount: null,
        lastDetail: null,
        lastDurationMs: null,
        ageMs: null,
        staleAfterMs: 96 * 3_600_000,
        detail: 'No recorded sync run includes this stage yet.',
        evidenceAt: '2026-12-06T06:00:00.000Z',
        evidenceCount: 45,
      },
    ],
    latestRun: null,
    recentRuns: [],
    marketDataQuota: { dailyUsed: 0, dailyCap: 700, minuteUsed: 0, minuteCap: 7, restrictedExchanges: [] },
  };
}

class ShimNode {
  nodeType: number;
  nodeName: string;
  tagName: string;
  parentNode: ShimNode | null = null;
  childNodes: ShimNode[] = [];
  ownerDocument: ShimDocument | null = null;
  private attrs = new Map<string, string>();
  private listeners = new Map<string, Set<(event: unknown) => void>>();
  private _nodeValue = '';
  style: Record<string, string> = {};

  constructor(nodeType: number, name: string, ownerDocument: ShimDocument | null) {
    this.nodeType = nodeType;
    this.nodeName = name;
    this.tagName = name;
    this.ownerDocument = ownerDocument;
  }

  get nodeValue(): string {
    return this._nodeValue;
  }

  set nodeValue(val: string) {
    this._nodeValue = String(val ?? '');
  }

  get textContent(): string {
    if (this.nodeType === 3) return this._nodeValue;
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(val: string) {
    this.childNodes = [];
    if (this.nodeType === 3) {
      this._nodeValue = String(val ?? '');
    } else if (val) {
      this.appendChild(new ShimNode(3, '#text', this.ownerDocument));
      this.childNodes[0].nodeValue = String(val);
    }
  }

  get firstChild(): ShimNode | null {
    return this.childNodes[0] ?? null;
  }

  appendChild(child: ShimNode): ShimNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: ShimNode, before: ShimNode | null): ShimNode {
    if (!before) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const idx = this.childNodes.indexOf(before);
    child.parentNode = this;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild(child: ShimNode): ShimNode {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: { type: string; target?: ShimNode; currentTarget?: ShimNode; bubbles?: boolean }): boolean {
    const evt: { type: string; target?: ShimNode; currentTarget?: ShimNode; bubbles?: boolean } = {
      ...event,
      target: this,
      currentTarget: this,
    };
    for (const listener of this.listeners.get(event.type) ?? []) {
      listener(evt);
    }
    if (!event.bubbles) return true;
    let node: ShimNode | null = this.parentNode;
    while (node) {
      evt.currentTarget = node;
      for (const listener of node.listeners.get(event.type) ?? []) {
        listener(evt);
      }
      node = node.parentNode;
    }
    return true;
  }

  findAll(predicate: (node: ShimNode) => boolean): ShimNode[] {
    const results: ShimNode[] = [];
    if (predicate(this)) results.push(this);
    for (const child of this.childNodes) {
      results.push(...child.findAll(predicate));
    }
    return results;
  }
}

class ShimDocument extends ShimNode {
  defaultView: Record<string, unknown>;
  documentElement: ShimNode & { lang?: string };
  body: ShimNode;
  activeElement: ShimNode | null = null;

  constructor(win: Record<string, unknown>) {
    super(9, '#document', null);
    this.defaultView = win;
    this.documentElement = new ShimNode(1, 'HTML', this);
    this.body = new ShimNode(1, 'BODY', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  createElement(tag: string): ShimNode {
    return new ShimNode(1, tag.toUpperCase(), this);
  }

  createElementNS(_ns: string, tag: string): ShimNode {
    return new ShimNode(1, tag.toUpperCase(), this);
  }

  createTextNode(text: string): ShimNode {
    const node = new ShimNode(3, '#text', this);
    node.nodeValue = text;
    return node;
  }

  createComment(text: string): ShimNode {
    const node = new ShimNode(8, '#comment', this);
    node.nodeValue = text;
    return node;
  }
}

function installDomShim() {
  class ShimHTMLIFrameElement {}
  const win: Record<string, unknown> = {
    HTMLIFrameElement: ShimHTMLIFrameElement,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const doc = new ShimDocument(win);
  win.document = doc;
  win.window = win;

  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLIFrameElement: (globalThis as Record<string, unknown>).HTMLIFrameElement,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
  };

  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'HTMLIFrameElement', {
    value: ShimHTMLIFrameElement,
    configurable: true,
    writable: true,
  });
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

  return {
    container: doc.createElement('div'),
    cleanup: () => {
      Object.defineProperty(globalThis, 'window', { value: prevGlobals.window, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'document', { value: prevGlobals.document, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'HTMLIFrameElement', {
        value: prevGlobals.HTMLIFrameElement,
        configurable: true,
        writable: true,
      });
      (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevGlobals.IS_REACT_ACT_ENVIRONMENT;
    },
  };
}

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

describe('Sync auto-refresh localStorage preference helpers', () => {
  it('reads and writes paused preference safely and falls back when storage throws', () => {
    const storage = createMemoryStorage();
    expect(readPausedPreference(storage)).toBe(false);

    writePausedPreference(true, storage);
    expect(storage.getItem(SYNC_AUTO_REFRESH_PAUSED_KEY)).toBe('true');
    expect(readPausedPreference(storage)).toBe(true);

    writePausedPreference(false, storage);
    expect(storage.getItem(SYNC_AUTO_REFRESH_PAUSED_KEY)).toBe('false');
    expect(readPausedPreference(storage)).toBe(false);

    const throwingStorage: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(readPausedPreference(throwingStorage)).toBe(false);
    expect(() => writePausedPreference(true, throwingStorage)).not.toThrow();
  });
});

describe('useSyncHealth auto-refresh pause/resume lifecycle', () => {
  let prevLocalStorage: PropertyDescriptor | undefined;
  let dom: ReturnType<typeof installDomShim>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T04:16:19.000Z'));
    fetchJsonMock.mockReset();
    prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    dom = installDomShim();
  });

  afterEach(() => {
    dom.cleanup();
    if (prevLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', prevLocalStorage);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
    vi.useRealTimers();
  });

  it('clears timers on pause, keeps manual refresh working while paused, and refreshes on resume', async () => {
    fetchJsonMock.mockImplementation(async () => createMockReport(new Date().toISOString()));

    let latest: ReturnType<typeof useSyncHealth> | null = null;
    function Harness() {
      latest = useSyncHealth();
      return null;
    }

    const root = createRoot(dom.container as unknown as Element);
    await act(async () => {
      root.render(createElement(Harness));
    });

    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    expect(latest!.paused).toBe(false);
    const initialTick = latest!.nowTick;

    // 30s advances nowTick; 60s triggers automatic refresh
    await act(async () => {
      vi.advanceTimersByTime(TICK_MS);
    });
    expect(latest!.nowTick).toBe(initialTick + TICK_MS);
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_MS - TICK_MS);
    });
    expect(fetchJsonMock).toHaveBeenCalledTimes(2);

    // Pause clears both timers immediately and persists preference
    await act(async () => {
      latest!.togglePaused();
    });
    expect(latest!.paused).toBe(true);
    expect(globalThis.localStorage.getItem(SYNC_AUTO_REFRESH_PAUSED_KEY)).toBe('true');
    const pausedTick = latest!.nowTick;

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_MS * 2);
    });
    expect(fetchJsonMock).toHaveBeenCalledTimes(2);
    expect(latest!.nowTick).toBe(pausedTick);

    // Manual refresh while paused still fetches and updates nowTick
    await act(async () => {
      await latest!.load();
    });
    expect(fetchJsonMock).toHaveBeenCalledTimes(3);
    expect(latest!.nowTick).toBeGreaterThan(pausedTick);

    // Resuming immediately refreshes data + nowTick and restarts intervals
    const beforeResumeTick = latest!.nowTick;
    await act(async () => {
      vi.advanceTimersByTime(5_000);
      latest!.togglePaused();
    });
    expect(latest!.paused).toBe(false);
    expect(globalThis.localStorage.getItem(SYNC_AUTO_REFRESH_PAUSED_KEY)).toBe('false');
    expect(fetchJsonMock).toHaveBeenCalledTimes(4);
    expect(latest!.nowTick).toBeGreaterThan(beforeResumeTick);

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_MS);
    });
    expect(fetchJsonMock).toHaveBeenCalledTimes(5);

    await act(async () => {
      root.unmount();
    });
  });

  it('fetches once on mount without starting intervals when localStorage starts paused', async () => {
    globalThis.localStorage.setItem(SYNC_AUTO_REFRESH_PAUSED_KEY, 'true');
    fetchJsonMock.mockResolvedValue(createMockReport());

    let latest: ReturnType<typeof useSyncHealth> | null = null;
    function Harness() {
      latest = useSyncHealth();
      return null;
    }

    const root = createRoot(dom.container as unknown as Element);
    await act(async () => {
      root.render(createElement(Harness));
    });

    expect(latest!.paused).toBe(true);
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    const initialTick = latest!.nowTick;

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_MS * 2);
    });
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    expect(latest!.nowTick).toBe(initialTick);

    await act(async () => {
      root.unmount();
    });
  });

  it('falls back to in-memory state when localStorage throws', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new Error('Blocked');
        },
        setItem: () => {
          throw new Error('Blocked');
        },
      },
      configurable: true,
      writable: true,
    });
    fetchJsonMock.mockResolvedValue(createMockReport());

    let latest: ReturnType<typeof useSyncHealth> | null = null;
    function Harness() {
      latest = useSyncHealth();
      return null;
    }

    const root = createRoot(dom.container as unknown as Element);
    await act(async () => {
      root.render(createElement(Harness));
    });

    expect(latest!.paused).toBe(false);
    await act(async () => {
      latest!.togglePaused();
    });
    expect(latest!.paused).toBe(true);

    await act(async () => {
      root.unmount();
    });
  });

  it('SyncStatusPage keeps aria-busy false after load and announces pause/resume transitions only after user clicks', async () => {
    fetchJsonMock.mockResolvedValue(createMockReport());

    const root = createRoot(dom.container as unknown as Element);
    await act(async () => {
      root.render(createElement(I18nProvider, { initialLocale: 'en', children: createElement(SyncStatusPage) }));
    });

    const pageWrapper = dom.container.findAll((node) => node.getAttribute('aria-busy') !== null)[0];
    expect(pageWrapper?.getAttribute('aria-busy')).toBe('false');

    const statusNode = dom.container.findAll((node) => node.getAttribute('role') === 'status')[0];
    expect(statusNode).toBeTruthy();
    expect(statusNode.textContent).toBe('');

    const findPauseButton = () =>
      dom.container.findAll(
        (node) =>
          node.tagName === 'BUTTON' &&
          (node.textContent.includes('Pause auto-refresh') || node.textContent.includes('Resume auto-refresh')),
      )[0];

    const pauseBtn = findPauseButton();
    expect(pauseBtn).toBeTruthy();
    expect(pauseBtn.textContent).toContain('Pause auto-refresh');
    expect(pauseBtn.getAttribute('aria-pressed')).toBeNull();

    // User clicks Pause auto-refresh
    await act(async () => {
      pauseBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    expect(findPauseButton().textContent).toContain('Resume auto-refresh');
    expect(statusNode.textContent).toBe('Auto-refresh paused. Use Refresh for manual updates.');

    // User clicks Resume auto-refresh
    await act(async () => {
      findPauseButton().dispatchEvent({ type: 'click', bubbles: true });
    });

    expect(findPauseButton().textContent).toContain('Pause auto-refresh');
    expect(statusNode.textContent).toBe('Auto-refresh resumed every 60 seconds.');

    await act(async () => {
      root.unmount();
    });
  });
});

describe('SyncHeader pause/resume markup & i18n', () => {
  it('renders Pause/Resume labels without aria-pressed, status indicator, and aria-hidden icons in EN and KO', () => {
    const report = createMockReport();
    const nowTick = Date.parse(report.checkedAt);

    const activeEn = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: createElement(SyncHeader, {
          data: report,
          refreshing: false,
          nowTick,
          paused: false,
          onRefresh: () => {},
          onTogglePause: () => {},
        }),
      }),
    );

    expect(activeEn).toContain('Pause auto-refresh');
    expect(activeEn).toContain('Auto-refresh: 60s');
    expect(activeEn).not.toContain('aria-pressed');
    for (const [, attrs] of activeEn.matchAll(/<svg\b([^>]*)>/g)) {
      expect(attrs).toContain('aria-hidden="true"');
    }

    const pausedEn = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: createElement(SyncHeader, {
          data: report,
          refreshing: false,
          nowTick,
          paused: true,
          onRefresh: () => {},
          onTogglePause: () => {},
        }),
      }),
    );

    expect(pausedEn).toContain('Resume auto-refresh');
    expect(pausedEn).toContain('Auto-refresh paused');
    expect(pausedEn).not.toContain('aria-pressed');

    const pausedKo = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'ko',
        children: createElement(SyncHeader, {
          data: report,
          refreshing: false,
          nowTick,
          paused: true,
          onRefresh: () => {},
          onTogglePause: () => {},
        }),
      }),
    );

    expect(pausedKo).toContain('자동 새로고침 재개');
    expect(pausedKo).toContain('자동 새로고침 일시정지됨');
  });
});
