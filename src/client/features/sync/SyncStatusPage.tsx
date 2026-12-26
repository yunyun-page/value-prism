import { useState } from 'react';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { ErrorState, PageSkeleton } from '@/client/components/AsyncState';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { useSyncHealth } from './useSyncHealth';
import { SyncHeader } from './components/SyncHeader';
import { SyncQuotaPanel } from './components/SyncQuotaPanel';
import { SyncRunHistory } from './components/SyncRunHistory';
import { SyncSourceCard } from './components/SyncSourceCard';
import { SyncSummaryCards } from './components/SyncSummaryCards';

/**
 * Sync status feature composition root. Loading lives in useSyncHealth,
 * pure status/format helpers in syncStatus.ts, sections are feature-local.
 */
export function SyncStatusPage() {
  const { t } = useI18n();
  const { data, loading, refreshing, error, nowTick, paused, togglePaused, load, online } = useSyncHealth();
  const [lastToggleAction, setLastToggleAction] = useState<'paused' | 'resumed' | null>(null);

  const handleTogglePause = () => {
    const nextPaused = !paused;
    togglePaused();
    setLastToggleAction(nextPaused ? 'paused' : 'resumed');
  };

  const pauseAnnouncement =
    lastToggleAction === 'paused'
      ? t('sync.autoRefreshPausedAnnounce')
      : lastToggleAction === 'resumed'
        ? t('sync.autoRefreshResumedAnnounce')
        : '';

  if (!data) {
    if (error) return <ErrorState message={error} onRetry={() => void load()} />;
    if (loading) return <PageSkeleton blocks={3} />;
    return <PageSkeleton blocks={3} />;
  }

  const groups = Array.from(new Set(data.sources.map((s) => s.group)));

  return (
    <div className="space-y-6" aria-busy={loading}>
      <StatusAnnouncer visuallyHidden message={pauseAnnouncement} />

      {!online && (
        <p
          role="status"
          className="text-xs font-medium rounded-lg border px-3 py-2"
          style={{ color: 'var(--warning-ink)', background: 'var(--warning-soft)', borderColor: 'var(--warning)' }}
        >
          {t('sync.offlineBanner')}
        </p>
      )}

      {/* Header + overall status */}
      <SyncHeader
        data={data}
        refreshing={refreshing}
        nowTick={nowTick}
        paused={paused}
        onRefresh={() => void load()}
        onTogglePause={handleTogglePause}
      />

      {error && (
        <p
          role="alert"
          className="text-xs font-medium rounded-lg border px-3 py-2"
          style={{ color: 'var(--negative-ink)', background: 'var(--negative-soft)', borderColor: 'var(--negative)' }}
        >
          {error}
        </p>
      )}

      {!data.latestRun && (
        <p
          className="text-xs font-medium rounded-lg border px-3 py-2"
          style={{ color: 'var(--warning-ink)', background: 'var(--warning-soft)', borderColor: 'var(--warning)' }}
        >
          {t('sync.noRuns')}
        </p>
      )}

      {/* Summary cards */}
      <SyncSummaryCards data={data} />

      {/* Per-source status, grouped */}
      {groups.map((group) => {
        const groupKey = `sync.group.${group}`;
        const groupLabel = isTranslationKey(groupKey) ? t(groupKey) : group;
        return (
        <section key={group} className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
            {groupLabel}
          </h2>
          <div className="grid grid-cols-1 gap-3">
            {data.sources
              .filter((s) => s.group === group)
              .map((source) => (
                <SyncSourceCard key={source.id} source={source} nowTick={nowTick} />
              ))}
          </div>
        </section>
        );
      })}

      {/* Provider quotas */}
      <SyncQuotaPanel data={data} />

      {/* Recent run history */}
      <SyncRunHistory data={data} nowTick={nowTick} />

      <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
        {t('sync.note')}
      </p>
    </div>
  );
}
