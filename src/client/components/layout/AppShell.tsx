import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Activity,
  SlidersHorizontal,
  GitCompareArrows,
  Layers,
  Newspaper,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { useTheme } from '@/client/lib/theme';
import { useI18n } from '@/client/lib/i18n';
import { useAuth } from '@/client/lib/auth';
import { PageTitleContext } from '@/client/lib/pageTitle';
import {
  PUBLISHER_EXCLUSION_DISCLAIMER,
  TRADINGVIEW_ATTRIBUTION_URL,
  UNIVERSE_ATTRIBUTION_NOTICE,
} from '@/shared/compliance';
import { QuickSearchModal } from './QuickSearchModal';
import { useQuickSearch } from './useQuickSearch';
import { AnchorRibbon } from './AnchorRibbon';
import { GlobalHeader, type ShellChromeState } from './ShellChrome';

/**
 * One global navigation bar (the Pulse header form, sticky on every route)
 * with per-route anchor-ETF ribbon strips below it. Palette overrides live
 * in index.css under [data-shell="…"].
 */
type ShellVariant =
  | 'pulse'
  | 'screener'
  | 'compare'
  | 'stocks'
  | 'etfs'
  | 'etf-detail'
  | 'wire'
  | 'sync';

function shellVariantFor(path: string): ShellVariant {
  if (path === '/') return 'pulse';
  if (path === '/screener') return 'screener';
  if (path === '/compare') return 'compare';
  if (path.startsWith('/stocks/')) return 'stocks';
  if (path === '/etfs') return 'etfs';
  if (path.startsWith('/etfs/')) return 'etf-detail';
  if (path === '/wire') return 'wire';
  if (path === '/sync') return 'sync';
  return 'pulse';
}

function ComplianceFooter() {
  return (
    <footer
      className="border-t mt-10 py-6 text-xs"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}
    >
      <div className="max-w-[1560px] mx-auto px-4 sm:px-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-display font-bold" style={{ color: 'var(--accent-blue-ink)' }}>
            Value Prism · Halftone Cyan · Cloudflare Workers + D1 + KV · Strict 23 Developed Markets Allowlist
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={TRADINGVIEW_ATTRIBUTION_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border px-3 py-1 hover:border-[var(--brand-cyan)] transition-colors"
              style={{ color: 'var(--accent-blue-ink)', borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
            >
              Charts powered by TradingView Lightweight Charts™ v5
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            <span>FX Reference: Frankfurter API v2 (ECB)</span>
            <span>Filings: SEC EDGAR · Japan FSA EDINET v2</span>
          </div>
        </div>
        <p className="leading-relaxed">{UNIVERSE_ATTRIBUTION_NOTICE}</p>
        <p className="leading-relaxed">{PUBLISHER_EXCLUSION_DISCLAIMER}</p>
      </div>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const { locale, toggleLocale, t } = useI18n();
  const { authenticated, user, authError, signInAsTier, signOut } = useAuth();
  const location = useLocation();
  const quickSearch = useQuickSearch();
  const mainRef = useRef<HTMLElement | null>(null);
  const previousPathnameRef = useRef(location.pathname);
  const hasNavigatedRef = useRef(false);
  const [pageTitleOverride, setPageTitleOverride] = useState<{
    pathname: string;
    title: string;
  } | null>(null);
  const [routeAnnouncement, setRouteAnnouncement] = useState('');

  const setPageTitle = useCallback(
    (title: string | null) => {
      setPageTitleOverride(title ? { pathname: location.pathname, title } : null);
    },
    [location.pathname],
  );

  const pageTitleContextValue = useMemo(() => ({ setPageTitle }), [setPageTitle]);
  const activeOverride =
    pageTitleOverride?.pathname === location.pathname ? pageTitleOverride.title : null;

  const path = location.pathname;
  const isEtfDetail = path.startsWith('/etfs/');
  const isStockDetail = path.startsWith('/stocks/');
  const known =
    path === '/' ||
    path === '/screener' ||
    path === '/compare' ||
    path === '/etfs' ||
    isEtfDetail ||
    path === '/wire' ||
    path === '/sync' ||
    isStockDetail;
  const etfTicker = isEtfDetail ? path.slice('/etfs/'.length).toUpperCase() : null;
  const fallbackLabel = !known
    ? t('notfound.title')
    : path.startsWith('/screener')
      ? t('nav.screener')
      : path.startsWith('/compare')
        ? t('nav.compare')
        : isStockDetail
          ? t('route.workbench')
          : isEtfDetail && etfTicker
            ? `${etfTicker} · ${t('nav.etfs')}`
            : path.startsWith('/etfs')
              ? t('nav.etfs')
              : path.startsWith('/wire')
                ? t('nav.wire')
                : path.startsWith('/sync')
                  ? t('nav.syncStatus')
                  : t('nav.pulse');
  const pageTitle = `Value Prism — ${activeOverride ?? fallbackLabel}`;

  useEffect(() => {
    document.title = pageTitle;

    // Per-route canonical + meta description. The static index.html canonical points at "/",
    // which would tell crawlers every route duplicates the home page; keep it self-referencing.
    const canonicalUrl = `https://valueprism.yunyun.page${path === '/' ? '/' : path}`;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl;

    const description = !known
      ? 'This page does not exist in the Value Prism terminal.'
      : path === '/screener'
        ? 'Filter 23 developed-market value equities by valuation, Piotroski F-Score, shareholder yield, ETF overlap and thesis status.'
        : path === '/compare'
          ? 'Compare up to 4 developed-market value equities side by side with normalized returns and factor medians.'
          : path === '/etfs'
            ? 'The 7 anchor global value ETFs compared: sector/country breakdowns, pairwise overlap, rebalancing diffs and look-through X-Ray.'
            : isEtfDetail
              ? `${etfTicker} anchor ETF holdings, sector and country breakdowns, and recent rebalancing events across 23 developed markets.`
              : isStockDetail
                ? 'Value-trap workbench: multi-exchange listings, sector-relative factor percentiles, Piotroski signals, filings and catalyst news.'
                : path === '/wire'
                  ? 'Primary regulatory filings (SEC EDGAR, JP EDINET, UK RNS, EU) and deduplicated catalyst news clusters for developed value equities.'
                  : path === '/sync'
                    ? 'Per-source sync health, quotas and last-run evidence for every Value Prism ingestion pipeline.'
                    : 'Value Prism tracks the union of 7 global developed-market value ETFs across 23 MSCI World markets — prices, filings, catalysts, and impersonal AI value-trap research.';
    let metaDescription = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!metaDescription) {
      metaDescription = document.createElement('meta');
      metaDescription.name = 'description';
      document.head.appendChild(metaDescription);
    }
    metaDescription.content = description;

    // Keep social/SEO cards in sync with the route too — the static shell's
    // og:* tags describe the home page, so without this every shared link
    // (e.g. /etfs/IWVL) unfurls as the generic landing page.
    const upsertMeta = (selector: string, attr: string, key: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };
    upsertMeta('meta[property="og:title"]', 'property', 'og:title', pageTitle);
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', pageTitle);
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  }, [path, known, isEtfDetail, isStockDetail, etfTicker, pageTitle]);

  // On client-side route transitions (after initial mount), scroll to top and
  // move keyboard focus to the main landmark without scrolling again.
  useEffect(() => {
    if (previousPathnameRef.current === location.pathname) {
      return;
    }
    previousPathnameRef.current = location.pathname;
    hasNavigatedRef.current = true;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  // Announce route transitions through a polite live region, deferring briefly
  // on detail routes so screen readers announce the loaded entity title once.
  useEffect(() => {
    if (!hasNavigatedRef.current) {
      return;
    }
    const isDetailRoute = isEtfDetail || isStockDetail;
    const delayMs = isDetailRoute && !activeOverride ? 250 : 50;
    const timer = window.setTimeout(() => {
      setRouteAnnouncement(pageTitle);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [location.pathname, isEtfDetail, isStockDetail, activeOverride, pageTitle]);

  const navItems = [
    { to: '/', label: t('nav.pulse'), icon: Activity, end: true },
    { to: '/screener', label: t('nav.screener'), icon: SlidersHorizontal, end: false },
    { to: '/compare', label: t('nav.compare'), icon: GitCompareArrows, end: false },
    { to: '/etfs', label: t('nav.etfs'), icon: Layers, end: false },
    { to: '/wire', label: t('nav.wire'), icon: Newspaper, end: false },
    { to: '/sync', label: t('nav.syncStatus'), icon: RefreshCw, end: false },
  ];

  const cycleTier = () => {
    if (!authenticated) {
      void signInAsTier('free');
    } else if (user?.tier === 'free') {
      void signInAsTier('pro');
    } else {
      void signOut();
    }
  };

  const chrome: ShellChromeState = {
    theme,
    locale,
    navItems,
    onOpenSearch: () => quickSearch.setSearchOpen(true),
    searchTriggerRef: quickSearch.searchTriggerRef,
    onCycleTier: cycleTier,
    searchLabel: t('nav.searchTrigger'),
    tierLabel: !authenticated ? 'Guest' : user?.tier === 'pro' ? 'Pro (50/d)' : 'Free (5/d)',
    tierActive: authenticated,
    onToggleLocale: toggleLocale,
    onToggleTheme: toggleTheme,
  };

  const variant = shellVariantFor(path);
  const shellStyle = { background: 'var(--bg-canvas)', color: 'var(--ink-primary)' } as const;

  const skipLink = (
    <a
      href="#main-content"
      onClick={() => {
        mainRef.current?.focus();
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:items-center focus:px-3.5 focus:py-2 focus:rounded-md focus:border focus:text-sm focus:font-semibold focus:shadow-lg"
      style={{
        background: 'var(--accent-blue-soft)',
        color: 'var(--accent-blue-ink)',
        borderColor: 'var(--accent-blue-border)',
      }}
    >
      {t('shell.skipToMain')}
    </a>
  );

  const globalHeader = <GlobalHeader chrome={chrome} />;

  const authBanner = authError ? (
    <div
      role="alert"
      className="max-w-[1560px] w-full mx-auto px-4 sm:px-6 pt-3 text-xs font-medium"
      style={{ color: 'var(--negative-ink)' }}
    >
      {authError}
    </div>
  ) : null;

  const mainContent = (
    <main
      id="main-content"
      ref={mainRef}
      tabIndex={-1}
      className="flex-1 min-h-[70vh] max-w-[1560px] w-full mx-auto px-4 sm:px-6 py-6 scroll-mt-16"
    >
      <div
        id="route-announcer"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {routeAnnouncement}
      </div>
      {children}
    </main>
  );

  const shell: ReactNode = (
    <div data-shell={variant} className="min-h-screen flex flex-col" style={shellStyle}>
      {skipLink}
      {globalHeader}
      {variant !== 'pulse' && <AnchorRibbon variant="standalone" />}
      {authBanner}
      {mainContent}
      <ComplianceFooter />
    </div>
  );

  return (
    <PageTitleContext.Provider value={pageTitleContextValue}>
      {shell}
      <QuickSearchModal controls={quickSearch} />
    </PageTitleContext.Provider>
  );
}
