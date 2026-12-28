import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, XCircle } from 'lucide-react';
import { SectionHeading } from '@/client/components/ui/SectionHeading';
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
  const headingId = useId();
  const [quotaOpen, setQuotaOpen] = useState(false);
  const quotaPanelId = useId();
  const quotaSectionRef = useRef<HTMLElement>(null);
  const quotaTriggerRef = useRef<HTMLButtonElement>(null);

  const restrictedExchanges = syncStatus.marketDataQuota?.restrictedExchanges ?? [];
  const hasRestrictedExchanges = restrictedExchanges.length > 0;

  const closeQuotaAndRestoreFocus = () => {
    setQuotaOpen(false);
    quotaTriggerRef.current?.focus();
  };

  useEffect(() => {
    if (!quotaOpen || !hasRestrictedExchanges) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      if (active && active !== document.body && !quotaSectionRef.current?.contains(active)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setQuotaOpen(false);
      quotaTriggerRef.current?.focus();
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [quotaOpen, hasRestrictedExchanges]);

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
      ref={quotaSectionRef}
      aria-labelledby={headingId}
      className="vp-halftone-cyan rounded-2xl border p-5 space-y-3"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <SectionHeading
            as="h2"
            id={headingId}
            variant="subsection"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {t('wire.pipelineTitle')}
          </SectionHeading>
          <span className="font-mono-num px-2 py-0.5 rounded border" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}>
            {t('wire.cronLabel', { schedule: syncStatus.cronSchedule })}
          </span>
        </div>
        {syncStatus.latestRun ? (() => {
          const runStatus = syncStatus.latestRun.status;
          const statusMeta =
            runStatus === 'completed'
              ? { Icon: CheckCircle2, color: 'var(--positive)' }
              : runStatus === 'failed'
                ? { Icon: XCircle, color: 'var(--negative)' }
                : { Icon: AlertTriangle, color: 'var(--warning)' };
          const RunStatusIcon = statusMeta.Icon;
          return (
            <span className="inline-flex flex-wrap items-center gap-1.5 font-mono-num" style={{ color: 'var(--ink-secondary)' }}>
              <RunStatusIcon className="w-3.5 h-3.5" style={{ color: statusMeta.color }} aria-hidden="true" />
              <span
                className="font-sans font-semibold"
                style={{
                  color:
                    runStatus === 'completed'
                      ? 'var(--positive)'
                      : runStatus === 'failed'
                        ? 'var(--negative)'
                        : 'var(--warning)',
                }}
              >
                {t(`sync.runStatus.${runStatus}`)}
              </span>
              {t('wire.lastRun')} ({formatTrigger(syncStatus.latestRun.triggerSource)}): {syncStatus.latestRun.completedAt.slice(0, 19).replace('T', ' ')} UTC
            </span>
          );
        })() : (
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
          hasRestrictedExchanges ? (
            <button
              ref={quotaTriggerRef}
              type="button"
              onClick={() => setQuotaOpen((v) => !v)}
              aria-expanded={quotaOpen}
              aria-controls={quotaPanelId}
              className="inline-flex items-center gap-1.5 min-h-[24px] px-2.5 py-1 rounded-md border font-mono-num cursor-pointer transition-colors"
              style={{ background: 'var(--accent-blue-soft)', borderColor: 'var(--accent-blue-border)', color: 'var(--accent-blue)' }}
            >
              <span>
                {t('wire.twelveDataCredits')}{' '}
                <strong>
                  {syncStatus.marketDataQuota.dailyUsed}/{syncStatus.marketDataQuota.dailyCap}
                </strong>{' '}
                {t('sync.perDay')} ·{' '}
                <strong>
                  {syncStatus.marketDataQuota.minuteUsed}/{syncStatus.marketDataQuota.minuteCap}
                </strong>{' '}
                {t('sync.perMinute')}
                {t('wire.micsPlanSkipped', { count: restrictedExchanges.length })}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform ${quotaOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          ) : (
            <span
              className="px-2.5 py-1 rounded-md border font-mono-num"
              style={{ background: 'var(--accent-blue-soft)', borderColor: 'var(--accent-blue-border)', color: 'var(--accent-blue)' }}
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
            </span>
          )
        )}
      </div>

      {hasRestrictedExchanges && quotaOpen && (
        <div
          id={quotaPanelId}
          className="rounded-lg border px-3 py-2.5 text-xs space-y-1.5"
          style={{
            background: 'var(--bg-surface-subtle)',
            borderColor: 'var(--accent-blue-border)',
            color: 'var(--ink-secondary)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--accent-blue)' }}>
              {t('wire.restrictedMicsHeading')}
            </span>
            <button
              type="button"
              onClick={closeQuotaAndRestoreFocus}
              className="inline-flex items-center justify-center min-h-[24px] min-w-[24px] px-2 py-0.5 text-xs rounded border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
            >
              {t('common.close')}
            </button>
          </div>
          <p className="font-mono-num break-words" style={{ color: 'var(--ink-primary)' }}>
            {restrictedExchanges.join(', ')}
          </p>
        </div>
      )}

      {syncStatus.latestRun && (
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2 pt-1">
          {syncStatus.latestRun.stepSummary.map((st) => (
            <div
              key={st.stage}
              className="rounded-lg border px-2.5 py-2 text-xs"
              style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-1 font-bold">
                <span className="min-w-0 break-words">{formatStage(st.stage)}</span>
                <span
                  className="font-mono-num uppercase text-[11px] shrink-0"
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
