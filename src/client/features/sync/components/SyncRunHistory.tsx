import { useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { SyncHealthReport, SyncStageResult } from '@/shared/types';
import { formatAbsolute, formatRelative } from '../syncStatus';

function StageChip({ stage }: { stage: SyncStageResult }) {
  const color =
    stage.status === 'ok'
      ? 'var(--positive-ink)'
      : stage.status === 'error'
        ? 'var(--negative-ink)'
        : 'var(--warning-ink)';
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono-num text-[11px]"
      style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color }}
      title={stage.detail}
    >
      {stage.stage} · {stage.status} · {stage.count}
    </span>
  );
}

interface SyncRunHistoryProps {
  data: SyncHealthReport;
  nowTick: number;
}

export function SyncRunHistory({ data, nowTick }: SyncRunHistoryProps) {
  const { locale, t } = useI18n();

  return (
    <section
      className="vp-card rounded-2xl p-5 space-y-4"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <h2 className="font-display text-base font-bold">{t('sync.historyTitle')}</h2>
      {data.recentRuns.length === 0 ? (
        <EmptyState message={t('sync.noRuns')} compact />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[680px]">
            <thead>
              <tr style={{ color: 'var(--ink-muted)' }}>
                <th className="text-left font-bold uppercase tracking-wider py-2 pr-3">{t('sync.lastSync')}</th>
                <th className="text-left font-bold uppercase tracking-wider py-2 pr-3">Trigger</th>
                <th className="text-left font-bold uppercase tracking-wider py-2 pr-3">{t('sync.status')}</th>
                <th className="text-left font-bold uppercase tracking-wider py-2">Stages</th>
              </tr>
            </thead>
            <tbody>
              {data.recentRuns.map((run) => (
                <tr key={run.id} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    <span className="font-mono-num font-semibold">{formatAbsolute(run.completedAt, locale)}</span>{' '}
                    <span style={{ color: 'var(--ink-muted)' }}>
                      ({formatRelative(run.completedAt, nowTick, locale, t)})
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 font-mono-num">{run.triggerSource}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className="inline-flex px-2 py-0.5 rounded-full font-bold"
                      style={{
                        color: run.status === 'completed' ? 'var(--positive-ink)' : 'var(--warning-ink)',
                        background: run.status === 'completed' ? 'var(--positive-soft)' : 'var(--warning-soft)',
                      }}
                    >
                      {run.status}
                    </span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {run.stepSummary.map((st) => (
                        <StageChip key={`${run.id}-${st.stage}`} stage={st} />
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
