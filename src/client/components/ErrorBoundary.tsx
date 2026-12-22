import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

export interface RouteErrorBoundaryProps {
  children: ReactNode;
  fallback: (error: Error, reset: () => void) => ReactNode;
  /** When this value changes (e.g. route pathname), a latched error is cleared for the new route. */
  resetKey?: string;
  onError?: (error: Error, componentStack: string) => void;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

/**
 * Render-error boundary for routed pages. Catches render/lazy-load exceptions so a single
 * broken view degrades to a recoverable fallback instead of white-screening the whole app.
 */
export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): RouteErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    this.props.onError?.(error, info.componentStack ?? '');
    console.error('[value-prism] route render error', error, info.componentStack);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error) {
      return this.props.fallback(error, this.reset);
    }
    return this.props.children;
  }
}

/** Localized route boundary used by the app shell; copy comes from the EN/KO dictionary. */
export function LocalizedRouteErrorBoundary({
  children,
  resetKey,
}: {
  children: ReactNode;
  resetKey?: string;
}) {
  const { t } = useI18n();

  return (
    <RouteErrorBoundary
      resetKey={resetKey}
      fallback={(_error, reset) => (
        <section
          role="alert"
          className="rounded-xl border p-8 text-center space-y-4"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
        >
          <AlertTriangle className="w-8 h-8 mx-auto" style={{ color: 'var(--negative)' }} aria-hidden="true" />
          <h1 className="text-lg font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('error.title')}
          </h1>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--ink-secondary)' }}>
            {t('error.body')}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border"
              style={{ borderColor: 'var(--border-default)', color: 'var(--ink-primary)', background: 'var(--bg-surface)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {t('error.retry')}
            </button>
            <Link
              to="/"
              className="vp-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              {t('error.home')}
            </Link>
          </div>
        </section>
      )}
    >
      {children}
    </RouteErrorBoundary>
  );
}
