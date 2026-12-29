import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, XCircle } from 'lucide-react';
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

interface StageChipProps {
  stage: SyncStageResult;
  isExpanded: boolean;
  panelId: string;
  onToggle: (stageKey: string) => void;
  registerTrigger: (stageKey: string, el: HTMLButtonElement | null) => void;
}

function StageChip({ stage, isExpanded, panelId, onToggle, registerTrigger }: StageChipProps) {
  const { t } = useI18n();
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
  const hasDetail = (stage.detail?.trim() ?? '').length > 0;

  if (!hasDetail) {
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono-num text-[11px]"
        style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color }}
      >
        {stageLabel} · {statusLabel} · {stage.count}
      </span>
    );
  }

  return (
    <button
      ref={(el) => registerTrigger(stage.stage, el)}
      type="button"
      onClick={() => onToggle(stage.stage)}
      aria-expanded={isExpanded}
      aria-controls={panelId}
      className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-7 px-2 py-0.5 rounded border font-mono-num text-[11px] cursor-pointer transition-colors"
      style={{
        background: 'var(--bg-surface-subtle)',
        borderColor: isExpanded ? color : 'var(--border-subtle)',
        color,
      }}
    >
      <span>
        {stageLabel} · {statusLabel} · {stage.count}
      </span>
      <ChevronDown
        className={`w-3 h-3 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
        aria-hidden="true"
      />
    </button>
  );
}

function RunStagesCell({ runId, stages }: { runId: string; stages: SyncStageResult[] }) {
  const { locale, t } = useI18n();
  const [expandedStage, setExpandedStage] = useState<string | null>(null);
  const panelBaseId = useId();
  const cellRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  const registerTrigger = useCallback((stageKey: string, el: HTMLButtonElement | null) => {
    if (el) {
      triggerRefs.current.set(stageKey, el);
    } else {
      triggerRefs.current.delete(stageKey);
    }
  }, []);

  const activeStage = expandedStage
    ? stages.find((st) => st.stage === expandedStage && (st.detail?.trim() ?? '').length > 0) ?? null
    : null;

  const closeAndRestoreFocus = useCallback(() => {
    const stageToFocus = expandedStage;
    setExpandedStage(null);
    if (stageToFocus) {
      triggerRefs.current.get(stageToFocus)?.focus();
    }
  }, [expandedStage]);

  useEffect(() => {
    if (!activeStage) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      if (active && active !== document.body && !cellRef.current?.contains(active)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeStage, closeAndRestoreFocus]);

  const handleToggle = (stageKey: string) => {
    setExpandedStage((prev) => (prev === stageKey ? null : stageKey));
  };

  const activeStageKey = activeStage ? `wire.stage.${activeStage.stage}` : '';
  const activeStageLabel =
    activeStage && isTranslationKey(activeStageKey) ? t(activeStageKey) : (activeStage?.stage ?? '');

  return (
    <div ref={cellRef} className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {stages.map((st) => {
          const panelId = `${panelBaseId}-${st.stage}`;
          return (
            <StageChip
              key={`${runId}-${st.stage}`}
              stage={st}
              isExpanded={activeStage?.stage === st.stage}
              panelId={panelId}
              onToggle={handleToggle}
              registerTrigger={registerTrigger}
            />
          );
        })}
      </div>
      {activeStage && (
        <div
          id={`${panelBaseId}-${activeStage.stage}`}
          className="rounded-lg border px-2.5 py-2 text-xs space-y-1"
          style={{
            background: 'var(--bg-surface-subtle)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--ink-secondary)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
              {t('sync.stageDetailLabel', { stage: activeStageLabel })}
            </span>
            <button
              type="button"
              onClick={closeAndRestoreFocus}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 px-2 py-0.5 text-xs rounded border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
            >
              {t('common.close')}
            </button>
          </div>
          <p
            className="font-mono-num text-[11px] break-words"
            style={{ color: 'var(--ink-secondary)' }}
            lang={locale === 'ko' ? 'en' : undefined}
          >
            {activeStage.detail?.trim()}
          </p>
        </div>
      )}
    </div>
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
              const statusMeta =
                run.status === 'completed'
                  ? { color: 'var(--positive-ink)', background: 'var(--positive-soft)', Icon: CheckCircle2 }
                  : run.status === 'failed'
                    ? { color: 'var(--negative-ink)', background: 'var(--negative-soft)', Icon: XCircle }
                    : { color: 'var(--warning-ink)', background: 'var(--warning-soft)', Icon: AlertTriangle };
              const StatusIcon = statusMeta.Icon;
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
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold"
                    style={{ color: statusMeta.color, background: statusMeta.background }}
                  >
                    <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    {isTranslationKey(statusKey) ? t(statusKey) : run.status}
                  </span>
                </DataTableCell>
                <DataTableCell className="py-2.5">
                  <RunStagesCell runId={run.id} stages={run.stepSummary} />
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
