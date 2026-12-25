import { useId } from 'react';
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableColumnHeader,
  DataTableHead,
  DataTableRow,
  DataTableRowHeader,
} from '@/client/components/DataTable';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { SyncHealthReport, SyncStageResult } from '@/shared/types';
import { formatAbsolute, formatRelative } from '../syncStatus';

function StageChip({ stage }: { stage: SyncStageResult }) {
  const { locale, t } = useI18n();
  const color =
    stage.status === 'ok'
      ? 'var(--positive-ink)'
      : stage.status === 'error'
        ? 'var(--negative-ink)'
        : 'var(--warning-ink)';
  const stageKey = `wire.stage.${stage.stage}`;
  const statusKey = `wire.stageStatus.${stage.status}`;
  const stageLabel = isTranslationKey(stageKey) ? t(stageKey) : stage.stage;
  const statusLabel = isTranslationKey(statusKey) ? t(statusKey) : stage.status;

  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono-num text-[11px]"
      style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color }}
      title={stage.detail}
      lang={locale === 'ko' ? 'en' : undefined}
    >
      <span lang={locale === 'ko' ? 'ko' : undefined}>
        {stageLabel} · {statusLabel} · {stage.count}
      </span>
    </span>
  );
}

interface SyncRunHistoryProps {
  data: SyncHealthReport;
  nowTick: number;
}

export function SyncRunHistory({ data, nowTick }: SyncRunHistoryProps) {
  const { locale, t } = useI18n();
  const headingId = useId();

  return (
    <section
      className="vp-card rounded-2xl p-5 space-y-4"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <h2 id={headingId} className="font-display text-base font-bold">{t('sync.historyTitle')}</h2>
      {data.recentRuns.length === 0 ? (
        <EmptyState message={t('sync.noRuns')} compact />
      ) : (
        <DataTable aria-labelledby={headingId} className="w-full text-xs min-w-[680px]">
          <DataTableHead>
            <DataTableRow style={{ color: 'var(--ink-muted)' }}>
              <DataTableColumnHeader className="text-left font-bold uppercase tracking-wider py-2 pr-3">{t('sync.lastSync')}</DataTableColumnHeader>
              <DataTableColumnHeader className="text-left font-bold uppercase tracking-wider py-2 pr-3">{t('sync.trigger')}</DataTableColumnHeader>
              <DataTableColumnHeader className="text-left font-bold uppercase tracking-wider py-2 pr-3">{t('sync.status')}</DataTableColumnHeader>
              <DataTableColumnHeader className="text-left font-bold uppercase tracking-wider py-2">{t('sync.stages')}</DataTableColumnHeader>
            </DataTableRow>
          </DataTableHead>
          <DataTableBody>
            {data.recentRuns.map((run) => {
              const triggerKey = `sync.triggerSource.${run.triggerSource}`;
              const statusKey = `sync.runStatus.${run.status}`;
              return (
              <DataTableRow key={run.id} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <DataTableRowHeader className="py-2.5 pr-3 text-left font-normal whitespace-nowrap">
                  <span className="font-mono-num font-semibold">{formatAbsolute(run.completedAt, locale)}</span>{' '}
                  <span style={{ color: 'var(--ink-muted)' }}>
                    ({formatRelative(run.completedAt, nowTick, locale, t)})
                  </span>
                </DataTableRowHeader>
                <DataTableCell className="py-2.5 pr-3 font-mono-num">
                  {isTranslationKey(triggerKey) ? t(triggerKey) : run.triggerSource}
                </DataTableCell>
                <DataTableCell className="py-2.5 pr-3">
                  <span
                    className="inline-flex px-2 py-0.5 rounded-full font-bold"
                    style={{
                      color: run.status === 'completed' ? 'var(--positive-ink)' : 'var(--warning-ink)',
                      background: run.status === 'completed' ? 'var(--positive-soft)' : 'var(--warning-soft)',
                    }}
                  >
                    {isTranslationKey(statusKey) ? t(statusKey) : run.status}
                  </span>
                </DataTableCell>
                <DataTableCell className="py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {run.stepSummary.map((st) => (
                      <StageChip key={`${run.id}-${st.stage}`} stage={st} />
                    ))}
                  </div>
                </DataTableCell>
              </DataTableRow>
              );
            })}
          </DataTableBody>
        </DataTable>
      )}
    </section>
  );
}
