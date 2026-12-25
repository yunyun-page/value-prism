import type { ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

interface PageSkeletonProps {
  blocks?: 1 | 2 | 3;
  label?: string;
}

/** Generic pulse skeleton matching the terminal card geometry. */
export function PageSkeleton({ blocks = 2, label }: PageSkeletonProps) {
  const { t } = useI18n();
  const heights = ['h-16', 'h-80', 'h-64'];
  return (
    <div className="space-y-4 animate-pulse min-h-[60vh]" role="status" aria-busy="true">
      <span className="sr-only">{label ?? t('common.loadingView')}</span>
      {Array.from({ length: blocks }).map((_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className={`${heights[i] ?? 'h-64'} rounded-2xl`}
          style={{ background: 'var(--bg-surface-subtle)' }}
        />
      ))}
    </div>
  );
}

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
  compact?: boolean;
}

/** Recoverable data-load failure panel. Replaces silent infinite skeletons. */
export function ErrorState({ message, onRetry, compact = false }: ErrorStateProps) {
  const { t } = useI18n();
  return (
    <section
      role="alert"
      className={`rounded-2xl border text-center space-y-3 ${compact ? 'p-4' : 'p-8'}`}
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <AlertTriangle className="w-6 h-6 mx-auto" style={{ color: 'var(--negative)' }} aria-hidden="true" />
      <p className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
        {t('common.loadingFailed')}
      </p>
      {message ? (
        <p className="text-xs max-w-md mx-auto break-all" style={{ color: 'var(--ink-secondary)' }}>
          {message}
        </p>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold border cursor-pointer hover:border-[var(--brand-cyan)] transition-colors"
          style={{
            borderColor: 'var(--border-default)',
            color: 'var(--ink-primary)',
            background: 'var(--bg-surface)',
          }}
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          {t('common.retry')}
        </button>
      ) : null}
    </section>
  );
}

interface EmptyStateProps {
  message: ReactNode;
  compact?: boolean;
}

/** Neutral empty-result placeholder for lists/sections with no rows. */
export function EmptyState({ message, compact = false }: EmptyStateProps) {
  return (
    <div
      className={`text-center text-sm ${compact ? 'py-4' : 'py-10'}`}
      style={{ color: 'var(--ink-muted)' }}
    >
      {message}
    </div>
  );
}
