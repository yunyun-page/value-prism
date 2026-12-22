import { useI18n } from '@/client/lib/i18n';
import type { SyncHealthReport } from '@/shared/types';

interface SyncSummaryCardsProps {
  data: SyncHealthReport;
}

export function SyncSummaryCards({ data }: SyncSummaryCardsProps) {
  const { t } = useI18n();
  const attention = data.summary.fallback + data.summary.stale + data.summary.skipped;
  const summaryCards = [
    { label: t('sync.summaryTotal'), value: data.summary.total, color: 'var(--ink-primary)' },
    { label: t('sync.summaryOk'), value: data.summary.operational, color: 'var(--positive)' },
    { label: t('sync.summaryAttention'), value: attention, color: 'var(--warning-ink)' },
    { label: t('sync.summaryError'), value: data.summary.error, color: 'var(--negative)' },
    { label: t('sync.summaryNotConfigured'), value: data.summary.notConfigured, color: 'var(--ink-muted)' },
    { label: t('sync.summaryUnknown'), value: data.summary.unknown, color: 'var(--ink-muted)' },
  ];

  return (
    <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
      {summaryCards.map((card) => (
        <div
          key={card.label}
          className="vp-card rounded-2xl px-4 py-3.5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            {card.label}
          </div>
          <div className="text-xl font-bold font-mono-num mt-0.5" style={{ color: card.color }}>
            {card.value}
          </div>
        </div>
      ))}
    </section>
  );
}
