import { useI18n } from '@/client/lib/i18n';
import type { SyncHealthReport } from '@/shared/types';

function QuotaBar({ used, cap }: { used: number; cap: number }) {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  return (
    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface-subtle)' }} aria-hidden="true">
      <div
        className="h-full rounded-full"
        style={{ width: `${pct}%`, background: pct >= 80 ? 'var(--warning)' : 'var(--positive)' }}
      />
    </div>
  );
}

interface SyncQuotaPanelProps {
  data: SyncHealthReport;
}

export function SyncQuotaPanel({ data }: SyncQuotaPanelProps) {
  const { t } = useI18n();

  if (!data.marketDataQuota) return null;
  const quota = data.marketDataQuota;

  return (
    <section className="space-y-3">
      <h2 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
        {t('sync.quotaTitle')}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          className="vp-card rounded-2xl p-5 space-y-3"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
        >
          <div className="text-sm font-bold">{t('sync.marketQuota')}</div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono-num">
              <span style={{ color: 'var(--ink-muted)' }}>
                {quota.dailyUsed}/{quota.dailyCap} / {t('sync.perDay')}
              </span>
              <span style={{ color: 'var(--ink-muted)' }}>
                {quota.minuteUsed}/{quota.minuteCap} / {t('sync.perMinute')}
              </span>
            </div>
            <QuotaBar used={quota.dailyUsed} cap={quota.dailyCap} />
          </div>
          {quota.restrictedExchanges.length > 0 && (
            <p className="text-[11px] font-mono-num" style={{ color: 'var(--warning-ink)' }}>
              {quota.restrictedExchanges.join(', ')} · {t('sync.restrictedMics')}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
