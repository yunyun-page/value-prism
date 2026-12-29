import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from './lib/theme';
import { I18nProvider, useI18n, type Locale } from './lib/i18n';
import { AuthProvider } from './lib/auth';
import { AppShell } from './components/layout/AppShell';
import { LocalizedRouteErrorBoundary } from './components/ErrorBoundary';
import { PulsePage } from './features/pulse/PulsePage';

const ScreenerPage = lazy(() =>
  import('./features/screener/ScreenerPage').then((m) => ({ default: m.ScreenerPage })),
);
const ComparePage = lazy(() =>
  import('./features/compare/ComparePage').then((m) => ({ default: m.ComparePage })),
);
const StockWorkbenchPage = lazy(() =>
  import('./features/stock-workbench/StockWorkbenchPage').then((m) => ({ default: m.StockWorkbenchPage })),
);
const EtfsPage = lazy(() =>
  import('./features/etfs/EtfsPage').then((m) => ({ default: m.EtfsPage })),
);
const EtfDetailPage = lazy(() =>
  import('./features/etf-detail/EtfDetailPage').then((m) => ({ default: m.EtfDetailPage })),
);
const WirePage = lazy(() =>
  import('./features/wire/WirePage').then((m) => ({ default: m.WirePage })),
);
const SyncStatusPage = lazy(() =>
  import('./features/sync/SyncStatusPage').then((m) => ({ default: m.SyncStatusPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);

function RouteFallback() {
  const { t } = useI18n();
  return (
    <div className="space-y-4 animate-pulse" role="status" aria-busy="true" aria-label={t('common.loadingView')}>
      <div className="h-14 rounded-xl" style={{ background: 'var(--bg-surface-subtle)' }} />
      <div className="h-72 rounded-xl" style={{ background: 'var(--bg-surface-subtle)' }} />
    </div>
  );
}

function RoutedViews() {
  const location = useLocation();
  return (
    <LocalizedRouteErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<PulsePage />} />
          <Route path="/screener" element={<ScreenerPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/stocks/:figi" element={<StockWorkbenchPage />} />
          <Route path="/etfs" element={<EtfsPage />} />
          <Route path="/etfs/:ticker" element={<EtfDetailPage />} />
          <Route path="/wire" element={<WirePage />} />
          <Route path="/sync" element={<SyncStatusPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </LocalizedRouteErrorBoundary>
  );
}

export default function App({ initialLocale }: { initialLocale?: Locale } = {}) {
  return (
    <ThemeProvider>
      <I18nProvider initialLocale={initialLocale}>
        <AuthProvider>
          <AppShell>
            <RoutedViews />
          </AppShell>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
