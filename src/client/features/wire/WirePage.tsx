import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { ErrorState } from '@/client/components/AsyncState';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { useI18n } from '@/client/lib/i18n';
import type { FilingRegime } from '@/shared/types';
import { useWire } from './useWire';
import { PipelineStatusStrip } from './components/PipelineStatusStrip';
import { WireFilingsList } from './components/WireFilingsList';
import { WireFilters } from './components/WireFilters';
import { WireHeader } from './components/WireHeader';
import { WireNewsList } from './components/WireNewsList';

/**
 * Wire feature composition root. State/data live in useWire; batches run in
 * GitHub Actions, so WireHeader is title-only.
 */
export function WirePage() {
  const { t } = useI18n();
  const wire = useWire();
  const {
    data,
    syncStatus,
    regime,
    setRegime,
    catalystType,
    setCatalystType,
    q,
    setQ,
    wireLoading,
    wireError,
    syncMessage,
    loadWire,
    loadSyncStatus,
  } = wire;

  const interactedRef = useRef(false);
  const [filterAnnouncement, setFilterAnnouncement] = useState('');

  useEffect(() => {
    if (!interactedRef.current || wireLoading || wireError) return;
    setFilterAnnouncement(
      t('wire.filterResultsSummary', {
        news: data.newsTotal ?? data.news.length,
        filings: data.filingsTotal ?? data.filings.length,
      }),
    );
  }, [data, wireLoading, wireError, t]);

  const handleQChange = (next: string) => {
    interactedRef.current = true;
    setQ(next);
  };
  const handleRegimeChange = (next: '' | FilingRegime) => {
    interactedRef.current = true;
    setRegime(next);
  };
  const handleCatalystTypeChange = (next: string) => {
    interactedRef.current = true;
    setCatalystType(next);
  };

  return (
    <div className="space-y-5">
      <WireHeader />

      {syncMessage && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium rounded-lg border px-3 py-2"
          style={{
            color: 'var(--warning-ink)',
            background: 'var(--warning-soft)',
            borderColor: 'var(--warning)',
          }}
        >
          <StatusAnnouncer message={syncMessage} />
          <button
            type="button"
            onClick={loadSyncStatus}
            className="inline-flex items-center gap-1.5 min-h-[24px] px-2.5 py-1 rounded-md border font-semibold cursor-pointer"
            style={{
              borderColor: 'var(--warning)',
              color: 'var(--warning-ink)',
              background: 'var(--bg-surface)',
            }}
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            {t('common.retry')}
          </button>
        </div>
      )}

      {wireError && <ErrorState compact message={wireError} onRetry={loadWire} />}

      {/* 6-Stage Batch Pipeline Status Strip */}
      {syncStatus && <PipelineStatusStrip syncStatus={syncStatus} />}

      {/* Filters */}
      <WireFilters
        q={q}
        onQChange={handleQChange}
        catalystType={catalystType}
        onCatalystTypeChange={handleCatalystTypeChange}
        regime={regime}
        onRegimeChange={handleRegimeChange}
        facets={data.facets}
      />

      {wireLoading && (
        <div className="h-0.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--bg-surface-subtle)' }} aria-hidden="true">
          <div className="h-full w-1/3 animate-pulse rounded-full" style={{ background: 'var(--accent-blue)' }} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" aria-busy={wireLoading}>
        <WireNewsList data={data} loading={wireLoading} />
        <WireFilingsList data={data} loading={wireLoading} />
      </div>

      <StatusAnnouncer message={filterAnnouncement} visuallyHidden />
    </div>
  );
}
