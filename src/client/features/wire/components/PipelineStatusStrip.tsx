import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import type { SyncStatusResponse } from '../wire.types';

interface PipelineStatusStripProps {
  syncStatus: SyncStatusResponse;
}

function humanizeKey(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function PipelineStatusStrip({ syncStatus }: PipelineStatusStripProps) {
  const { t } = useI18n();

  const formatAdapterKey = (k: string): string => {
    const key = `wire.adapter.${k}`;
    return isTranslationKey(key) ? t(key) : humanizeKey(k);
  };

  const formatAdapterValue = (v: string): string => {
    const key = `wire.adapterValue.${v}`;
    return isTranslationKey(key) ? t(key) : humanizeKey(v);
  };

  const formatStage = (stage: string): string => {
    const key = `wire.stage.${stage}`;
    return isTranslationKey(key) ? t(key) : humanizeKey(stage);
  };

  const formatStageStatus = (status: string): string => {
    const key = `wire.stageStatus.${status}`;
    return isTranslationKey(key) ? t(key) : status;
  };

  const formatTrigger = (trigger: string): string => {
    const key = `sync.triggerSource.${trigger}`;
    return isTranslationKey(key) ? t(key) : trigger;
  };

  return (
    <section
      className="vp-halftone-cyan rounded-2xl border p-5 space-y-3"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
            {t('wire.pipelineTitle')}
          </span>
          <span className="font-mono-num px-2 py-0.5 rounded border" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}>
            {t('wire.cronLabel', { schedule: syncStatus.cronSchedule })}
          </span>
        </div>
        {syncStatus.latestRun ? (
          <span className="inline-flex items-center gap-1.5 font-mono-num" style={{ color: 'var(--ink-secondary)' }}>
            {syncStatus.latestRun.status === 'completed' ? (
              <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} aria-hidden="true" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5" style={{ color: 'var(--warning)' }} aria-hidden="true" />
            )}
            {t('wire.lastRun')} ({formatTrigger(syncStatus.latestRun.triggerSource)}): {syncStatus.latestRun.completedAt.slice(0, 19).replace('T', ' ')} UTC
          </span>
        ) : (
          <span style={{ color: 'var(--ink-muted)' }}>{t('wire.noRuns')}</span>
        )}
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries(syncStatus.adapters).map(([k, v]) => (
          <span
            key={k}
            className="px-2.5 py-1 rounded-md border"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
          >
            {formatAdapterKey(k)}:{' '}
            <strong
              className="font-mono-num"
              style={{ color: v.includes('live') || v === 'twelve-data' ? 'var(--positive)' : 'var(--ink-primary)' }}
            >
              {formatAdapterValue(v)}
            </strong>
          </span>
        ))}
        {syncStatus.marketDataQuota && (
          <span
            className="px-2.5 py-1 rounded-md border font-mono-num"
            style={{ background: 'var(--accent-blue-soft)', borderColor: 'var(--accent-blue-border)', color: 'var(--accent-blue)' }}
            title={
              syncStatus.marketDataQuota.restrictedExchanges.length > 0
                ? t('wire.planSkippedMicsTitle', {
                    mics: syncStatus.marketDataQuota.restrictedExchanges.join(', '),
                  })
                : t('wire.circuitBreakerTitle')
            }
          >
            {t('wire.twelveDataCredits')}{' '}
            <strong>
              {syncStatus.marketDataQuota.dailyUsed}/{syncStatus.marketDataQuota.dailyCap}
            </strong>{' '}
            {t('sync.perDay')} ·{' '}
            <strong>
              {syncStatus.marketDataQuota.minuteUsed}/{syncStatus.marketDataQuota.minuteCap}
            </strong>{' '}
            {t('sync.perMinute')}
            {syncStatus.marketDataQuota.restrictedExchanges.length > 0
              ? t('wire.micsPlanSkipped', { count: syncStatus.marketDataQuota.restrictedExchanges.length })
              : ''}
          </span>
        )}
      </div>

      {syncStatus.latestRun && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-1">
          {syncStatus.latestRun.stepSummary.map((st) => (
            <div
              key={st.stage}
              className="rounded-lg border px-2.5 py-2 text-xs"
              style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-1 font-bold">
                <span className="truncate">{formatStage(st.stage)}</span>
                <span
                  className="font-mono-num uppercase text-[10px] shrink-0"
                  style={{
                    color:
                      st.status === 'ok'
                        ? 'var(--positive)'
                        : st.status === 'error'
                          ? 'var(--negative)'
                          : 'var(--ink-muted)',
                  }}
                >
                  {formatStageStatus(st.status)}
                </span>
              </div>
              <div className="text-[11px] font-mono-num mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                {st.count} {t('wire.items')} · {st.durationMs}ms
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
