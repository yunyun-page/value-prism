import { useI18n } from '@/client/lib/i18n';
import type { SyncSourceHealth } from '@/shared/types';
import { formatAbsolute, formatRelative, sourceStatusMeta } from '../syncStatus';

interface SyncSourceCardProps {
  source: SyncSourceHealth;
  nowTick: number;
}

export function SyncSourceCard({ source, nowTick }: SyncSourceCardProps) {
  const { locale, t } = useI18n();
  const meta = sourceStatusMeta(source.status);
  const Icon = meta.icon;
  const lastSyncAbs = formatAbsolute(source.lastSyncAt, locale);
  const lastAttemptAbs = formatAbsolute(source.lastAttemptAt, locale);
  const evidenceAbs = formatAbsolute(source.evidenceAt, locale);

  return (
    <article
      className="vp-card rounded-2xl p-5 space-y-3"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
              {source.name}
            </h3>
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border"
              style={{
                color: source.configured ? 'var(--positive-ink)' : 'var(--ink-muted)',
                background: source.configured ? 'var(--positive-soft)' : 'var(--bg-surface-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {source.configured ? t('sync.configured') : t('sync.keyMissing')}
            </span>
            {source.stage && (
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {t('sync.stageLabel', { stage: source.stage })}
              </span>
            )}
          </div>
          <p className="text-xs font-mono-num mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {source.provider}
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold shrink-0"
          style={{ color: meta.color, background: meta.background }}
        >
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          {t(`sync.status.${source.status}`)}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <div className="font-bold uppercase tracking-wider text-[10px]" style={{ color: 'var(--ink-muted)' }}>
            {t('sync.lastSync')}
          </div>
          {lastSyncAbs ? (
            <>
              <div className="font-mono-num font-semibold mt-0.5" style={{ color: 'var(--ink-primary)' }}>
                {lastSyncAbs}
              </div>
              <div style={{ color: 'var(--ink-muted)' }}>
                {formatRelative(source.lastSyncAt, nowTick, locale, t)}
                {source.lastCount !== null ? ` · ${source.lastCount} ${t('wire.items')}` : ''}
                {source.lastDurationMs !== null ? ` · ${source.lastDurationMs}ms` : ''}
              </div>
            </>
          ) : (
            <div className="mt-0.5 font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('sync.never')}
            </div>
          )}
          {lastAttemptAbs && lastAttemptAbs !== lastSyncAbs && (
            <div className="font-mono-num text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
              {t('sync.lastAttempt')}: {lastAttemptAbs} ({formatRelative(source.lastAttemptAt, nowTick, locale, t)})
            </div>
          )}
        </div>
        <div>
          <div className="font-bold uppercase tracking-wider text-[10px]" style={{ color: 'var(--ink-muted)' }}>
            {t('sync.evidence')}
          </div>
          {evidenceAbs ? (
            <>
              <div className="font-mono-num font-semibold mt-0.5" style={{ color: 'var(--ink-primary)' }}>
                {evidenceAbs}
              </div>
              {source.evidenceCount !== null && (
                <div className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                  {source.evidenceCount} {t('wire.items')}
                </div>
              )}
            </>
          ) : (
            <div className="mt-0.5 font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('sync.never')}
            </div>
          )}
        </div>
        <div>
          <div className="font-bold uppercase tracking-wider text-[10px]" style={{ color: 'var(--ink-muted)' }}>
            {t('sync.status')}
          </div>
          <div className="mt-0.5 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {source.detail}
          </div>
        </div>
      </div>
    </article>
  );
}
