import { useI18n } from '@/client/lib/i18n';
import type { FilingRegime } from '@/shared/types';

interface WireFiltersProps {
  q: string;
  onQChange: (next: string) => void;
  catalystType: string;
  onCatalystTypeChange: (next: string) => void;
  regime: '' | FilingRegime;
  onRegimeChange: (next: '' | FilingRegime) => void;
}

export function WireFilters({
  q,
  onQChange,
  catalystType,
  onCatalystTypeChange,
  regime,
  onRegimeChange,
}: WireFiltersProps) {
  const { t } = useI18n();

  return (
    <section
      className="vp-card rounded-2xl p-4 flex flex-wrap items-center gap-3"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <input
        type="text"
        value={q}
        onChange={(e) => onQChange(e.target.value)}
        aria-label={t('wire.filterLabel')}
        placeholder={t('wire.filterPlaceholder')}
        className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border text-sm outline-none"
        style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
      />

      <select
        value={catalystType}
        onChange={(e) => onCatalystTypeChange(e.target.value)}
        aria-label={t('wire.catalystLabel')}
        className="px-3 py-2 rounded-lg border text-sm outline-none"
        style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
      >
        <option value="">{t('wire.allCatalysts')}</option>
        <option value="buyback">{t('catalyst.buyback')}</option>
        <option value="dividend">{t('catalyst.dividend')}</option>
        <option value="insider_cluster">{t('catalyst.insider_cluster')}</option>
        <option value="activist_stake">{t('catalyst.activist_stake')}</option>
        <option value="governance_reform">{t('catalyst.governance_reform')}</option>
        <option value="mna_spinoff">{t('catalyst.mna_spinoff')}</option>
        <option value="earnings_guidance">{t('catalyst.earnings_guidance')}</option>
      </select>

      <select
        value={regime}
        onChange={(e) => onRegimeChange(e.target.value as '' | FilingRegime)}
        aria-label={t('wire.regimeLabel')}
        className="px-3 py-2 rounded-lg border text-sm outline-none"
        style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
      >
        <option value="">{t('wire.allRegimes')}</option>
        <option value="SEC_EDGAR">{t('wire.regimeOption.SEC_EDGAR')}</option>
        <option value="JP_EDINET">{t('wire.regimeOption.JP_EDINET')}</option>
        <option value="UK_RNS">{t('wire.regimeOption.UK_RNS')}</option>
        <option value="EU_ESAP">{t('wire.regimeOption.EU_ESAP')}</option>
      </select>
    </section>
  );
}
