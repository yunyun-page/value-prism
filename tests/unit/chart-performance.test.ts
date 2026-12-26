import {
  Profiler,
  act,
  createElement,
  useState,
  type ProfilerOnRenderCallback,
  type ReactNode,
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompareSecurityItem, DailyBar, SmaPoint } from '@/shared/types';
import type { ThemeMode } from '@/client/lib/theme';
import type { Locale } from '@/client/lib/i18n';

// ---------------------------------------------------------------------------
// Mock lightweight-charts v5
// ---------------------------------------------------------------------------
interface MockSeriesRecord {
  kind: unknown;
  options: Record<string, unknown>;
  setDataCalls: unknown[][];
  applyOptionsCalls: Record<string, unknown>[];
  priceScaleApplyOptionsCalls: Record<string, unknown>[];
  removed: boolean;
}

interface MockChartRecord {
  options: Record<string, unknown>;
  applyOptionsCalls: Record<string, unknown>[];
  series: MockSeriesRecord[];
  fitContentCalls: number;
  setVisibleLogicalRangeCalls: unknown[];
  removeCalls: number;
  crosshairHandlers: Set<(param: { time?: number; seriesData: Map<unknown, unknown> }) => void>;
  emitCrosshair: (param: { time?: number; seriesData?: Map<unknown, unknown> }) => void;
}

const mockState = vi.hoisted(() => ({
  charts: [] as MockChartRecord[],
  markerPluginCreates: 0,
  markerPluginDetaches: 0,
  currentTheme: 'light' as ThemeMode,
  currentLocale: 'en' as Locale,
  parentThemeHookCalls: 0,
}));

vi.mock('lightweight-charts', () => {
  const ColorType = { Solid: 'solid' };
  const CandlestickSeries = { type: 'Candlestick' };
  const AreaSeries = { type: 'Area' };
  const LineSeries = { type: 'Line' };
  const HistogramSeries = { type: 'Histogram' };

  const createChart = vi.fn((_el: HTMLElement, options: Record<string, unknown>) => {
    const record: MockChartRecord = {
      options,
      applyOptionsCalls: [],
      series: [],
      fitContentCalls: 0,
      setVisibleLogicalRangeCalls: [],
      removeCalls: 0,
      crosshairHandlers: new Set(),
      emitCrosshair(param) {
        const seriesData = param.seriesData ?? new Map();
        for (const h of record.crosshairHandlers) {
          h({ time: param.time, seriesData });
        }
      },
    };
    mockState.charts.push(record);

    const chartApi = {
      applyOptions: vi.fn((opts: Record<string, unknown>) => {
        record.applyOptionsCalls.push(opts);
      }),
      addSeries: vi.fn((kind: unknown, opts: Record<string, unknown> = {}) => {
        const seriesRec: MockSeriesRecord = {
          kind,
          options: opts,
          setDataCalls: [],
          applyOptionsCalls: [],
          priceScaleApplyOptionsCalls: [],
          removed: false,
        };
        record.series.push(seriesRec);
        const seriesApi = {
          __record: seriesRec,
          setData: vi.fn((data: unknown[]) => {
            seriesRec.setDataCalls.push(data);
          }),
          applyOptions: vi.fn((nextOpts: Record<string, unknown>) => {
            seriesRec.applyOptionsCalls.push(nextOpts);
          }),
          priceScale: vi.fn(() => ({
            applyOptions: vi.fn((psOpts: Record<string, unknown>) => {
              seriesRec.priceScaleApplyOptionsCalls.push(psOpts);
            }),
          })),
        };
        return seriesApi;
      }),
      removeSeries: vi.fn((seriesApi: { __record?: MockSeriesRecord }) => {
        if (seriesApi?.__record) {
          seriesApi.__record.removed = true;
        }
      }),
      subscribeCrosshairMove: vi.fn((handler: (param: { time?: number; seriesData: Map<unknown, unknown> }) => void) => {
        record.crosshairHandlers.add(handler);
      }),
      unsubscribeCrosshairMove: vi.fn((handler: (param: { time?: number; seriesData: Map<unknown, unknown> }) => void) => {
        record.crosshairHandlers.delete(handler);
      }),
      timeScale: vi.fn(() => ({
        fitContent: vi.fn(() => {
          record.fitContentCalls += 1;
        }),
        getVisibleLogicalRange: vi.fn(() => ({ from: 0, to: 10 })),
        setVisibleLogicalRange: vi.fn((range: unknown) => {
          record.setVisibleLogicalRangeCalls.push(range);
        }),
      })),
      remove: vi.fn(() => {
        record.removeCalls += 1;
      }),
    };

    return chartApi;
  });

  const createSeriesMarkers = vi.fn(() => {
    mockState.markerPluginCreates += 1;
    return {
      detach: vi.fn(() => {
        mockState.markerPluginDetaches += 1;
      }),
    };
  });

  return {
    ColorType,
    CandlestickSeries,
    AreaSeries,
    LineSeries,
    HistogramSeries,
    createChart,
    createSeriesMarkers,
  };
});

vi.mock('@/client/lib/theme', () => ({
  useTheme: () => {
    mockState.parentThemeHookCalls += 1;
    return {
      theme: mockState.currentTheme,
      toggleTheme: () => {},
    };
  },
}));

vi.mock('@/client/lib/i18n', () => ({
  useI18n: () => ({
    locale: mockState.currentLocale,
    setLocale: () => {},
    t: (key: string) => key,
  }),
}));

import { createChart } from 'lightweight-charts';
import { ValuePrismChart } from '@/client/components/charts/ValuePrismChart';
import { CompareReturnChart } from '@/client/components/charts/CompareReturnChart';

// ---------------------------------------------------------------------------
// Minimal DOM + rAF + ResizeObserver harness for React 19 in Node Vitest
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
  get previousSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? (this.parentNode.childNodes[idx - 1] ?? null) : null;
  }

  appendChild<T extends MiniNode>(child: T): T {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore<T extends MiniNode>(child: T, ref: MiniNode | null): T {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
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
    for (const c of this.childNodes) {
      c.parentNode = null;
    }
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
  get data(): string {
    return this._value;
  }
  set data(v: string) {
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
  clientWidth = 800;
  clientHeight = 360;
  value = '';
  className = '';
  attributes = new Map<string, string>();
  listeners = new Map<string, Set<(e: unknown) => void>>();
  style: Record<string, unknown> = {
    setProperty: (k: string, v: string) => {
      this.style[k] = v;
    },
    removeProperty: (k: string) => {
      delete this.style[k];
    },
  };

  constructor(tagName: string, ownerDocument: MiniDocument) {
    super(1, ownerDocument);
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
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

  dispatchEvent(event: { type: string; target?: unknown; currentTarget?: unknown; bubbles?: boolean }): boolean {
    event.target = this;
    const notify = (node: MiniElement | MiniDocument) => {
      const set = node.listeners.get(event.type);
      if (set) {
        event.currentTarget = node;
        for (const fn of set) {
          fn(event);
        }
      }
    };
    notify(this);
    if (!event.bubbles) return true;
    let cur: MiniNode | null = this.parentNode;
    while (cur) {
      if (cur instanceof MiniElement || cur instanceof MiniDocument) {
        notify(cur);
      }
      cur = cur.parentNode;
    }
    return true;
  }

  findButtons(): MiniElement[] {
    const out: MiniElement[] = [];
    const walk = (node: MiniNode) => {
      if (node instanceof MiniElement && node.tagName === 'BUTTON') {
        out.push(node);
      }
      for (const child of node.childNodes) {
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

class MiniDocument extends MiniNode {
  documentElement: MiniElement;
  body: MiniElement;
  defaultView: Record<string, unknown>;
  activeElement: MiniElement | null = null;
  listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(win: Record<string, unknown>) {
    super(9, null);
    this.defaultView = win;
    this.documentElement = new MiniElement('html', this);
    this.body = new MiniElement('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  createElement(tag: string): MiniElement {
    return new MiniElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): MiniElement {
    return new MiniElement(tag, this);
  }

  createTextNode(text: string): MiniText {
    return new MiniText(text, this);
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

interface RafController {
  scheduled: Map<number, FrameRequestCallback>;
  scheduleCalls: number;
  cancelCalls: number;
  flushAll: () => void;
}

function createDomEnv(): {
  container: MiniElement;
  raf: RafController;
  cleanup: () => void;
} {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevNode = (globalThis as Record<string, unknown>).Node;
  const prevElement = (globalThis as Record<string, unknown>).Element;
  const prevHTMLElement = (globalThis as Record<string, unknown>).HTMLElement;
  const prevRO = (globalThis as Record<string, unknown>).ResizeObserver;
  const prevRaf = (globalThis as Record<string, unknown>).requestAnimationFrame;
  const prevCancelRaf = (globalThis as Record<string, unknown>).cancelAnimationFrame;
  const prevActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;

  class HTMLIFrameElementMock {}

  const win: Record<string, unknown> = {
    addEventListener: () => {},
    removeEventListener: () => {},
    HTMLIFrameElement: HTMLIFrameElementMock,
  };
  const doc = new MiniDocument(win);
  win.document = doc;
  win.Node = MiniNode;
  win.Element = MiniElement;
  win.HTMLElement = MiniElement;

  let nextRafId = 1;
  const raf: RafController = {
    scheduled: new Map(),
    scheduleCalls: 0,
    cancelCalls: 0,
    flushAll() {
      const entries = [...raf.scheduled.entries()];
      raf.scheduled.clear();
      for (const [, cb] of entries) {
        cb(16);
      }
    },
  };

  const requestAnimationFrameMock = (cb: FrameRequestCallback): number => {
    raf.scheduleCalls += 1;
    const id = nextRafId++;
    raf.scheduled.set(id, cb);
    return id;
  };

  const cancelAnimationFrameMock = (id: number): void => {
    if (raf.scheduled.delete(id)) {
      raf.cancelCalls += 1;
    }
  };

  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  Object.assign(globalThis, {
    window: win,
    document: doc,
    Node: MiniNode,
    Element: MiniElement,
    HTMLElement: MiniElement,
    ResizeObserver: ResizeObserverMock,
    requestAnimationFrame: requestAnimationFrameMock,
    cancelAnimationFrame: cancelAnimationFrameMock,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  const container = doc.createElement('div');
  doc.body.appendChild(container);

  return {
    container,
    raf,
    cleanup() {
      Object.assign(globalThis, {
        window: prevWindow,
        document: prevDocument,
        Node: prevNode,
        Element: prevElement,
        HTMLElement: prevHTMLElement,
        ResizeObserver: prevRO,
        requestAnimationFrame: prevRaf,
        cancelAnimationFrame: prevCancelRaf,
        IS_REACT_ACT_ENVIRONMENT: prevActEnv,
      });
    },
  };
}

function makeBars(count: number, baseClose = 100): DailyBar[] {
  return Array.from({ length: count }, (_, idx) => {
    const close = baseClose + idx;
    return {
      listingId: 'lst-1',
      timestampSec: 1_700_000_000 + idx * 86_400,
      open: close - 1,
      high: close + 2,
      low: close - 2,
      close,
      volume: 1_000_000 * (idx + 1),
    };
  });
}

function makeSma(bars: DailyBar[], offset: number): SmaPoint[] {
  return bars.map((b) => ({
    timestampSec: b.timestampSec,
    value: b.close + offset,
  }));
}

function makeCompareItems(offset = 0): CompareSecurityItem[] {
  const baseTs = 1_700_000_000;
  return [
    {
      security: {
        id: 'sec-1',
        shareClassFigi: 'FIGI-AAA',
        isin: 'US0000000001',
        name: 'Alpha Value Corp',
        countryCode: 'US',
        region: 'North America',
        gicsSector: 'Financials',
        gicsIndustry: 'Banks',
        etfOverlapCount: 3,
        valueStyleTags: ['sector_relative_value'],
        piotroskiFScore: 7,
        piotroskiSignals: {
          roaPositive: true,
          cfoPositive: true,
          roaImproving: true,
          accrualQuality: true,
          leverageDecreasing: true,
          liquidityImproving: true,
          noDilution: true,
          grossMarginImproving: false,
          assetTurnoverImproving: false,
        },
        fwdPe: 9.5,
        pbRatio: 1.1,
        evToCfo: 6.2,
        fcfYieldPct: 8.1,
        dividendYieldPct: 3.5,
        buybackYieldPct: 2.0,
        shareholderYieldPct: 5.5,
        marketCapUsdBillions: 50,
        dayChangePct: 1.2,
        updatedAt: '2026-12-21T00:00:00Z',
      },
      primaryListing: {
        id: 'lst-1',
        securityId: 'sec-1',
        mic: 'XNYS',
        exchangeName: 'NYSE',
        localTicker: 'ALPH',
        currency: 'USD',
        ianaTimezone: 'America/New_York',
        isPrimary: true,
        delayType: 'EOD',
        lastPrice: 105,
        dayChangePct: 1.2,
      },
      etfHoldings: [],
      valueTrapReport: null,
      normalizedSeries: [
        { timestampSec: baseTs, pctReturn: 0 + offset, close: 100 },
        { timestampSec: baseTs + 86_400, pctReturn: 2.5 + offset, close: 102.5 },
        { timestampSec: baseTs + 172_800, pctReturn: 5.0 + offset, close: 105 },
      ],
      periodReturnPct: 5.0 + offset,
      rangeHigh: 105,
      rangeLow: 100,
    },
    {
      security: {
        id: 'sec-2',
        shareClassFigi: 'FIGI-BBB',
        isin: 'DE0000000002',
        name: 'Beta Industrials AG',
        countryCode: 'DE',
        region: 'Western Europe',
        gicsSector: 'Industrials',
        gicsIndustry: 'Machinery',
        etfOverlapCount: 2,
        valueStyleTags: ['deep_absolute_value'],
        piotroskiFScore: 6,
        piotroskiSignals: {
          roaPositive: true,
          cfoPositive: true,
          roaImproving: true,
          accrualQuality: true,
          leverageDecreasing: false,
          liquidityImproving: true,
          noDilution: true,
          grossMarginImproving: false,
          assetTurnoverImproving: false,
        },
        fwdPe: 10.2,
        pbRatio: 1.3,
        evToCfo: 7.0,
        fcfYieldPct: 7.4,
        dividendYieldPct: 4.1,
        buybackYieldPct: 1.0,
        shareholderYieldPct: 5.1,
        marketCapUsdBillions: 30,
        dayChangePct: -0.4,
        updatedAt: '2026-12-21T00:00:00Z',
      },
      primaryListing: {
        id: 'lst-2',
        securityId: 'sec-2',
        mic: 'XETR',
        exchangeName: 'XETRA',
        localTicker: 'BETA',
        currency: 'EUR',
        ianaTimezone: 'Europe/Berlin',
        isPrimary: true,
        delayType: 'EOD',
        lastPrice: 80,
        dayChangePct: -0.4,
      },
      etfHoldings: [],
      valueTrapReport: null,
      normalizedSeries: [
        { timestampSec: baseTs, pctReturn: 0 + offset, close: 82 },
        { timestampSec: baseTs + 86_400, pctReturn: -1.5 + offset, close: 81 },
        { timestampSec: baseTs + 172_800, pctReturn: -3.0 + offset, close: 80 },
      ],
      periodReturnPct: -3.0 + offset,
      rangeHigh: 82,
      rangeLow: 80,
    },
  ];
}

function clickButton(container: MiniElement, label: string): void {
  const btn = container.findButtons().find((b) => b.textContent.trim() === label);
  if (!btn) {
    throw new Error(`Button "${label}" not found`);
  }
  const clickKey = Object.keys(btn).find((k) => k.startsWith('__reactProps$'));
  const props = clickKey ? (btn as unknown as Record<string, { onClick?: () => void }>)[clickKey] : undefined;
  if (!props?.onClick) {
    throw new Error(`Button "${label}" has no React onClick handler`);
  }
  props.onClick();
}

describe('Chart Performance: Crosshair Isolation & Split Lifecycle Effects', () => {
  let env: ReturnType<typeof createDomEnv>;
  let root: Root;

  beforeEach(() => {
    mockState.charts.length = 0;
    mockState.markerPluginCreates = 0;
    mockState.markerPluginDetaches = 0;
    mockState.currentTheme = 'light';
    mockState.currentLocale = 'en';
    mockState.parentThemeHookCalls = 0;
    vi.mocked(createChart).mockClear();
    env = createDomEnv();
    root = createRoot(env.container as unknown as Element);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    env.cleanup();
  });

  it('ValuePrismChart skips duplicate/empty crosshair moves, coalesces 120-event sweeps via rAF, and causes 0 parent re-renders', () => {
    const bars = makeBars(30);
    let chartRenders = 0;
    const onRender: ProfilerOnRenderCallback = () => {
      chartRenders += 1;
    };

    act(() => {
      root.render(
        createElement(
          Profiler,
          { id: 'value-prism-chart', onRender },
          createElement(ValuePrismChart, {
            bars,
            markers: [],
            currency: 'USD',
            range: '3M',
            onRangeChange: () => {},
          }),
        ),
      );
    });

    expect(mockState.charts).toHaveLength(1);
    const chart = mockState.charts[0];
    expect(chart.options.layout).toMatchObject({ attributionLogo: true });
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(1);

    // Latest bar (close = 129.00) is initially displayed in legend
    expect(env.container.textContent).toContain('129.00');

    // 1. 20 repeated empty-margin crosshair events -> 0 rAF scheduled, 0 commits, 0 parent re-renders
    act(() => {
      for (let i = 0; i < 20; i += 1) {
        chart.emitCrosshair({ time: undefined });
      }
      env.raf.flushAll();
    });
    expect(env.raf.scheduleCalls).toBe(0);
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(1);

    // 2. 30 repeated events on the same timestamp -> only 1 rAF scheduled, 1 legend commit, 0 parent re-renders
    const targetBar = bars[5];
    act(() => {
      for (let i = 0; i < 30; i += 1) {
        chart.emitCrosshair({ time: targetBar.timestampSec });
      }
      env.raf.flushAll();
    });
    expect(env.raf.scheduleCalls).toBe(1);
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(2);
    expect(env.container.textContent).toContain(targetBar.close.toFixed(2));

    // 3. Simulated 120-event hover sweep across 6 animation frames (20 pointer moves per frame)
    const scheduleBeforeSweep = env.raf.scheduleCalls;
    const commitsBeforeSweep = chartRenders;
    for (let frame = 0; frame < 6; frame += 1) {
      act(() => {
        for (let step = 0; step < 20; step += 1) {
          const barIdx = (frame * 5 + Math.floor(step / 4)) % bars.length;
          chart.emitCrosshair({ time: bars[barIdx].timestampSec });
        }
        env.raf.flushAll();
      });
    }
    // Coalescing cancels intra-frame duplicates (6 legend commits instead of 120) and never re-renders parent
    expect(env.raf.cancelCalls).toBeGreaterThan(0);
    expect(env.raf.scheduleCalls - scheduleBeforeSweep).toBeLessThan(120);
    expect(chartRenders - commitsBeforeSweep).toBe(6);
    expect(mockState.parentThemeHookCalls).toBe(1);

    // 4. Pointer leaves chart -> resets legend back to latestBar (129.00) with 0 parent re-renders
    act(() => {
      chart.emitCrosshair({ time: undefined });
      env.raf.flushAll();
    });
    expect(env.container.textContent).toContain('129.00');
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(commitsBeforeSweep + 7);
  });

  it('ValuePrismChart preserves chart instance and zoom across SMA 20, SMA 50, theme, and locale toggles', () => {
    const bars = makeBars(25);
    const sma20 = makeSma(bars, -1);
    const sma50 = makeSma(bars, -2);

    let forceUpdate!: () => void;
    function Harness({ children }: { children?: ReactNode }) {
      const [, setTick] = useState(0);
      forceUpdate = () => setTick((t) => t + 1);
      return createElement(
        ValuePrismChart,
        {
          bars,
          markers: [],
          currency: 'USD',
          range: '3M',
          onRangeChange: () => {},
          sma20,
          sma50,
        },
        children,
      );
    }

    act(() => {
      root.render(createElement(Harness));
    });

    expect(createChart).toHaveBeenCalledTimes(1);
    const chart = mockState.charts[0];
    expect(chart.fitContentCalls).toBe(1);
    expect(chart.removeCalls).toBe(0);

    // Toggle SMA 20 ON -> OFF -> ON
    act(() => clickButton(env.container, 'SMA 20'));
    act(() => clickButton(env.container, 'SMA 20'));
    act(() => clickButton(env.container, 'SMA 20'));

    // Toggle SMA 50 ON -> OFF
    act(() => clickButton(env.container, 'SMA 50'));
    act(() => clickButton(env.container, 'SMA 50'));

    // Toggle theme light -> dark -> light and locale en -> ko -> en
    mockState.currentTheme = 'dark';
    act(() => forceUpdate());
    mockState.currentLocale = 'ko';
    act(() => forceUpdate());
    mockState.currentTheme = 'light';
    mockState.currentLocale = 'en';
    act(() => forceUpdate());

    // Chart was NEVER destroyed or recreated, and zoom was NEVER reset via fitContent()
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.removeCalls).toBe(0);
    expect(chart.fitContentCalls).toBe(1);
    // Theme & locale changes were applied in place via chart.applyOptions
    expect(chart.applyOptionsCalls.length).toBe(3);

    // SMA 20 and SMA 50 each created a single persistent LineSeries toggled via visible option,
    // and both update their theme-aware WCAG AA colors in place on dark/light toggles
    const lineSeries = chart.series.filter((s) => (s.kind as { type?: string })?.type === 'Line');
    expect(lineSeries).toHaveLength(2);
    expect(lineSeries[0].applyOptionsCalls).toEqual([
      { visible: false },
      { visible: true },
      { color: '#2EC4F1' },
      { color: '#0B3D91' },
    ]);
    expect(lineSeries[1].applyOptionsCalls).toEqual([
      { visible: false },
      { color: '#FF75BC' },
      { color: '#B01763' },
    ]);

    // Unmount destroys the chart exactly once
    act(() => {
      root.unmount();
    });
    expect(chart.removeCalls).toBe(1);
    // Recreate root for afterEach cleanup safety
    root = createRoot(env.container as unknown as Element);
  });

  it('ValuePrismChart handles empty bars, resets legend on bars change, and cancels pending rAF on unmount', () => {
    let setBarsState!: (next: DailyBar[]) => void;
    function Harness() {
      const [bars, setBars] = useState<DailyBar[]>([]);
      setBarsState = setBars;
      return createElement(ValuePrismChart, {
        bars,
        markers: [],
        currency: 'USD',
        range: '1M',
        onRangeChange: () => {},
      });
    }

    act(() => {
      root.render(createElement(Harness));
    });

    expect(createChart).toHaveBeenCalledTimes(1);
    const chart = mockState.charts[0];
    expect(chart.fitContentCalls).toBe(0);

    // Data arrives -> populates chart without recreating instance
    const batch1 = makeBars(10, 100);
    act(() => setBarsState(batch1));
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.fitContentCalls).toBe(1);
    expect(env.container.textContent).toContain('109.00');

    // Hover bar 0 (close = 100.00)
    act(() => {
      chart.emitCrosshair({ time: batch1[0].timestampSec });
      env.raf.flushAll();
    });
    expect(env.container.textContent).toContain('100.00');

    // Bars change -> legend resets to new latestBar (209.00)
    const batch2 = makeBars(10, 200);
    act(() => setBarsState(batch2));
    expect(env.container.textContent).toContain('209.00');

    // Schedule a hover rAF and unmount before flush -> pending rAF is cancelled
    const cancelsBefore = env.raf.cancelCalls;
    act(() => {
      chart.emitCrosshair({ time: batch2[1].timestampSec });
    });
    expect(env.raf.scheduled.size).toBe(1);

    act(() => {
      root.unmount();
    });
    expect(env.raf.cancelCalls).toBe(cancelsBefore + 1);
    expect(env.raf.scheduled.size).toBe(0);
    root = createRoot(env.container as unknown as Element);
  });

  it('CompareReturnChart skips duplicate/empty crosshair moves, isolates legend renders, and preserves chart across theme/locale toggles', () => {
    const items1 = makeCompareItems(0);
    const items2 = makeCompareItems(10);
    let chartRenders = 0;
    const onRender: ProfilerOnRenderCallback = () => {
      chartRenders += 1;
    };

    let setItemsState!: (next: CompareSecurityItem[]) => void;
    let forceUpdate!: () => void;

    function Harness() {
      const [items, setItems] = useState<CompareSecurityItem[]>(items1);
      const [, setTick] = useState(0);
      setItemsState = setItems;
      forceUpdate = () => setTick((t) => t + 1);
      return createElement(
        Profiler,
        { id: 'compare-return-chart', onRender },
        createElement(CompareReturnChart, {
          items,
          range: '3M',
          onRangeChange: () => {},
          title: 'Normalized Return',
        }),
      );
    }

    act(() => {
      root.render(createElement(Harness));
    });

    expect(createChart).toHaveBeenCalledTimes(1);
    const chart = mockState.charts[0];
    expect(chart.options.layout).toMatchObject({ attributionLogo: true });
    expect(chart.fitContentCalls).toBe(1);
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(1);
    expect(env.container.textContent).toContain('+5.00%');
    expect(env.container.textContent).toContain('-3.00%');

    // 1. 20 empty-margin events -> 0 rAF scheduled, 0 commits, 0 parent re-renders
    act(() => {
      for (let i = 0; i < 20; i += 1) {
        chart.emitCrosshair({ time: undefined });
      }
      env.raf.flushAll();
    });
    expect(env.raf.scheduleCalls).toBe(0);
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(1);

    // 2. 30 repeated events on same timestamp -> 1 rAF scheduled, 1 legend commit, 0 parent re-renders
    const addSeriesMock = vi.mocked(createChart).mock.results[0].value.addSeries;
    const lineApi1 = addSeriesMock.mock.results[0].value;
    const lineApi2 = addSeriesMock.mock.results[1].value;

    const seriesData1 = new Map<unknown, unknown>([
      [lineApi1, { value: 2.5 }],
      [lineApi2, { value: -1.5 }],
    ]);

    act(() => {
      for (let i = 0; i < 30; i += 1) {
        chart.emitCrosshair({ time: 1_700_086_400, seriesData: seriesData1 });
      }
      env.raf.flushAll();
    });
    expect(env.raf.scheduleCalls).toBe(1);
    expect(mockState.parentThemeHookCalls).toBe(1);
    expect(chartRenders).toBe(2);
    expect(env.container.textContent).toContain('+2.50%');
    expect(env.container.textContent).toContain('-1.50%');

    // 3. 120-event hover sweep across 6 animation frames -> 6 legend commits, 0 parent re-renders
    const commitsBeforeSweep = chartRenders;
    for (let frame = 0; frame < 6; frame += 1) {
      act(() => {
        for (let step = 0; step < 20; step += 1) {
          const i = frame * 20 + step;
          const ts = 1_700_000_000 + (i % 3) * 86_400;
          chart.emitCrosshair({ time: ts, seriesData: seriesData1 });
        }
        env.raf.flushAll();
      });
    }
    expect(chartRenders - commitsBeforeSweep).toBe(6);
    expect(mockState.parentThemeHookCalls).toBe(1);

    // 4. Pointer leaves -> resets legend back to periodReturnPct (+5.00%, -3.00%)
    act(() => {
      chart.emitCrosshair({ time: undefined });
      env.raf.flushAll();
    });
    expect(env.container.textContent).toContain('+5.00%');
    expect(env.container.textContent).toContain('-3.00%');
    expect(mockState.parentThemeHookCalls).toBe(1);

    // 5. Theme & locale toggles -> no chart recreation, no fitContent reset
    mockState.currentTheme = 'dark';
    act(() => forceUpdate());
    mockState.currentLocale = 'ko';
    act(() => forceUpdate());

    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.removeCalls).toBe(0);
    expect(chart.fitContentCalls).toBe(1);
    expect(chart.applyOptionsCalls).toHaveLength(2);
    expect(chart.series[0].applyOptionsCalls).toEqual([{ color: '#60A5FA' }]);
    expect(chart.series[1].applyOptionsCalls).toEqual([{ color: '#4ADE80' }]);

    // 6. Items change -> rebuilds series, calls fitContent, resets legend to new periodReturnPct
    act(() => setItemsState(items2));
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.fitContentCalls).toBe(2);
    expect(env.container.textContent).toContain('+15.00%');
    expect(env.container.textContent).toContain('+7.00%');

    // 7. Pending rAF cancelled on unmount and chart removed once
    const cancelsBefore = env.raf.cancelCalls;
    act(() => {
      chart.emitCrosshair({ time: 1_700_086_400, seriesData: seriesData1 });
    });
    act(() => {
      root.unmount();
    });
    expect(env.raf.cancelCalls).toBe(cancelsBefore + 1);
    expect(chart.removeCalls).toBe(1);
    root = createRoot(env.container as unknown as Element);
  });
});
