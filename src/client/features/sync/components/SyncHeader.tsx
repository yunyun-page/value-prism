import { RefreshCw } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import type { SyncHealthReport } from '@/shared/types';
import { formatAbsolute, formatRelative, overallStatusMeta } from '../syncStatus';

interface SyncHeaderProps {
  data: SyncHealthReport;
  refreshing: boolean;
  nowTick: number;
  onRefresh: () => void;
}

export function SyncHeader({ data, refreshing, nowTick, onRefresh }: SyncHeaderProps) {
  const { locale, t } = useI18n();
  const overall = overallStatusMeta(data.overallStatus);
  const OverallIcon = overall.icon;
  const checkedAbs = formatAbsolute(data.checkedAt, locale);
  const checkedUtc = `${data.checkedAt.slice(0, 19).replace('T', ' ')} UTC`;

  return (
    <section
      className="vp-halftone-cyan rounded-2xl border p-5"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
            style={{ color: overall.color, background: overall.background }}
          >
            <OverallIcon className="w-4 h-4" aria-hidden="true" />
            {t(`sync.overall.${data.overallStatus}`)}
          </span>
          <h1 className="font-display text-2xl font-extrabold" style={{ color: 'var(--ink-primary)' }}>
            {t('sync.title')}
          </h1>
          <p className="text-sm max-w-2xl" style={{ color: 'var(--ink-muted)' }}>
            {t('sync.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
            style={{ background: 'var(--accent-blue)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? t('sync.refreshing') : t('sync.refresh')}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-4 text-xs" style={{ color: 'var(--ink-secondary)' }}>
        <span>
          <span className="font-bold uppercase tracking-wider text-[10px]" style={{ color: 'var(--ink-muted)' }}>
            {t('sync.checkedAt')}:{' '}
          </span>
          <span className="font-mono-num font-semibold">{checkedAbs}</span>{' '}
          <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
            ({checkedUtc} · {formatRelative(data.checkedAt, nowTick, locale, t)})
          </span>
        </span>
        <span className="font-mono-num">
          {t('sync.cron')}: {data.cronSchedule}
        </span>
        <span className="font-semibold" style={{ color: 'var(--positive-ink)' }}>
          {t('sync.executor')}
        </span>
        <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
          D1: {data.storage.database} · KV: {data.storage.cache} · env: {data.environment}
        </span>
      </div>
    </section>
  );
}
