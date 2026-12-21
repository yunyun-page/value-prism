import { useI18n } from '@/client/lib/i18n';
import { ErrorState } from '@/client/components/AsyncState';
import { CompareReturnChart } from '@/client/components/charts/CompareReturnChart';
import { useCompare } from './useCompare';
import { CompareHeader } from './components/CompareHeader';
import { ComparePicker } from './components/ComparePicker';
import { SignalAndEtfMatrices } from './components/SignalAndEtfMatrices';
import { ValuationMatrix } from './components/ValuationMatrix';

/**
 * Compare feature composition root. State/data live in useCompare and the
 * valuation-row derivation in valuation.ts; sections are feature-local.
 */
export function ComparePage() {
  const { t } = useI18n();
  const compare = useCompare();
  const {
    figis,
    range,
    setRange,
    items,
    compareError,
    loading,
    refetchCompare,
    query,
    setQuery,
    searchHits,
    copied,
    addFigi,
    removeFigi,
    copyShareUrl,
  } = compare;

  return (
    <div className="space-y-6">
      <CompareHeader copied={copied} onCopyShareUrl={copyShareUrl} />

      {/* Active Comparison Chips + Add Security Search */}
      <ComparePicker
        items={items}
        figis={figis}
        query={query}
        onQueryChange={setQuery}
        searchHits={searchHits}
        onAddFigi={addFigi}
        onRemoveFigi={removeFigi}
      />

      {compareError && items.length === 0 ? (
        <ErrorState message={compareError.message} onRetry={refetchCompare} />
      ) : loading && items.length === 0 ? (
        <div className="h-80 rounded-2xl animate-pulse" style={{ background: 'var(--bg-surface-subtle)' }} />
      ) : (
        <>
          {/* Normalized Return Chart (TV v5) */}
          <CompareReturnChart
            items={items}
            range={range}
            onRangeChange={setRange}
            title={t('compare.returnChart')}
          />

          {/* Valuation & Shareholder Return Matrix */}
          <ValuationMatrix items={items} range={range} />

          {/* Piotroski 9-Signal Side-by-Side + 7-ETF Membership */}
          <SignalAndEtfMatrices items={items} />
        </>
      )}
    </div>
  );
}
