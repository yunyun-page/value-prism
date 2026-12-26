import { ErrorState } from '@/client/components/AsyncState';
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
  } = wire;

  return (
    <div className="space-y-5">
      <WireHeader />

      {syncMessage && (
        <p
          role="alert"
          className="text-xs font-medium rounded-lg border px-3 py-2"
          style={{
            color: 'var(--negative-ink)',
            background: 'var(--negative-soft)',
            borderColor: 'var(--negative)',
          }}
        >
          {syncMessage}
        </p>
      )}

      {wireError && <ErrorState compact message={wireError} onRetry={loadWire} />}

      {/* 6-Stage Batch Pipeline Status Strip */}
      {syncStatus && <PipelineStatusStrip syncStatus={syncStatus} />}

      {/* Filters */}
      <WireFilters
        q={q}
        onQChange={setQ}
        catalystType={catalystType}
        onCatalystTypeChange={setCatalystType}
        regime={regime}
        onRegimeChange={setRegime}
        facets={data.facets}
      />

      <div
        className={`grid grid-cols-1 lg:grid-cols-12 gap-6 transition-opacity ${wireLoading ? 'opacity-60' : ''}`}
        aria-busy={wireLoading}
      >
        <WireNewsList data={data} loading={wireLoading} />
        <WireFilingsList data={data} loading={wireLoading} />
      </div>
    </div>
  );
}
