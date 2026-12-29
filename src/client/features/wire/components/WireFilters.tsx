import { useId } from 'react';
import { useI18n } from '@/client/lib/i18n';
import type { FilingRegime } from '@/shared/types';
import type { FilingFacets } from '../wire.types';

interface WireFiltersProps {
  q: string;
  onQChange: (next: string) => void;
  catalystType: string;
  onCatalystTypeChange: (next: string) => void;
  regime: '' | FilingRegime;
  onRegimeChange: (next: '' | FilingRegime) => void;
  facets?: FilingFacets;
}

export function WireFilters({
  q,
  onQChange,
  catalystType,
  onCatalystTypeChange,
  regime,
  onRegimeChange,
  facets,
}: WireFiltersProps) {
  const { t } = useI18n();
  const baseId = useId();
  const queryId = `${baseId}-query`;
  const catalystId = `${baseId}-catalyst`;
  const regimeId = `${baseId}-regime`;
  const withCount = (label: string, count: number | undefined) =>
    count !== undefined && count > 0 ? `${label} (${count})` : label;

  return (
    <section
      className="vp-card rounded-2xl p-4 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(180px,auto)_minmax(180px,auto)] gap-3 items-end"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <h2 className="sr-only">{t('wire.filterLabel')}</h2>
      <div className="min-w-0">
        <label
          htmlFor={queryId}
          className="block text-xs font-bold uppercase tracking-wider mb-1.5"
          style={{ color: 'var(--ink-muted)' }}
        >
          {t('wire.filterLabel')}
        </label>
        <input
          id={queryId}
          type="text"
          value={q}
          onChange={(e) => onQChange(e.target.value)}
          placeholder={t('wire.filterPlaceholder')}
          className="w-full px-3 py-2 rounded-lg border text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
        />
      </div>

      <div className="min-w-0">
        <label
          htmlFor={catalystId}
          className="block text-xs font-bold uppercase tracking-wider mb-1.5"
          style={{ color: 'var(--ink-muted)' }}
        >
          {t('wire.catalystLabel')}
        </label>
        <select
          id={catalystId}
          value={catalystType}
          onChange={(e) => onCatalystTypeChange(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
        >
          <option value="">{t('wire.allCatalysts')}</option>
          <option value="buyback">{withCount(t('catalyst.buyback'), facets?.catalystTypes.buyback)}</option>
          <option value="dividend">{withCount(t('catalyst.dividend'), facets?.catalystTypes.dividend)}</option>
          <option value="insider_cluster">{withCount(t('catalyst.insider_cluster'), facets?.catalystTypes.insider_cluster)}</option>
          <option value="activist_stake">{withCount(t('catalyst.activist_stake'), facets?.catalystTypes.activist_stake)}</option>
          <option value="governance_reform">{withCount(t('catalyst.governance_reform'), facets?.catalystTypes.governance_reform)}</option>
          <option value="mna_spinoff">{withCount(t('catalyst.mna_spinoff'), facets?.catalystTypes.mna_spinoff)}</option>
          <option value="earnings_guidance">{withCount(t('catalyst.earnings_guidance'), facets?.catalystTypes.earnings_guidance)}</option>
        </select>
      </div>

      <div className="min-w-0">
        <label
          htmlFor={regimeId}
          className="block text-xs font-bold uppercase tracking-wider mb-1.5"
          style={{ color: 'var(--ink-muted)' }}
        >
          {t('wire.regimeLabel')}
        </label>
        <select
          id={regimeId}
          value={regime}
          onChange={(e) => onRegimeChange(e.target.value as '' | FilingRegime)}
          className="w-full px-3 py-2 rounded-lg border text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
        >
          <option value="">{t('wire.allRegimes')}</option>
          <option value="SEC_EDGAR">{withCount(t('wire.regimeOption.SEC_EDGAR'), facets?.regimes.SEC_EDGAR)}</option>
          <option value="JP_EDINET">{withCount(t('wire.regimeOption.JP_EDINET'), facets?.regimes.JP_EDINET)}</option>
          <option value="UK_RNS">{withCount(t('wire.regimeOption.UK_RNS'), facets?.regimes.UK_RNS)}</option>
          <option value="EU_ESAP">{withCount(t('wire.regimeOption.EU_ESAP'), facets?.regimes.EU_ESAP)}</option>
        </select>
      </div>
    </section>
  );
}
