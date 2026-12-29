import { Sparkles } from 'lucide-react';
import { FilterChipGroup } from '@/client/components/ui/FilterChipGroup';
import { useI18n } from '@/client/lib/i18n';
import { ANCHOR_ETFS, COUNTRIES, GICS_SECTORS, REGIONS, VALUE_PRESETS, VALUE_STYLES } from '../screener.constants';
import type { ScreenerFilterControls } from '../useScreenerFilters';

interface ScreenerFilterBarProps {
  controls: ScreenerFilterControls;
  error: string | null;
}

export function ScreenerFilterBar({ controls, error }: ScreenerFilterBarProps) {
  const { t } = useI18n();
  const {
    selectedCountries,
    setSelectedCountries,
    selectedRegions,
    setSelectedRegions,
    selectedSectors,
    setSelectedSectors,
    selectedEtfs,
    setSelectedEtfs,
    selectedStyles,
    setSelectedStyles,
    minFScore,
    setMinFScore,
    minOverlap,
    setMinOverlap,
    maxFwdPe,
    setMaxFwdPe,
    maxPb,
    setMaxPb,
    minFcfYield,
    setMinFcfYield,
    minShareholderYield,
    setMinShareholderYield,
    thesisStatus,
    setThesisStatus,
    q,
    setQ,
    applyPreset,
  } = controls;

  const fScoreOptions = [0, 6, 7, 8].map((score) => ({
    value: score,
    label: score === 0 ? t('common.all') : `≥ ${score}`,
  }));
  const overlapOptions = [0, 2, 3, 4].map((cnt) => ({
    value: cnt,
    label: cnt === 0 ? t('common.all') : `≥ ${cnt}`,
  }));
  const regionOptions = REGIONS.map((reg) => ({ value: reg, label: t(`region.${reg}`) }));
  const sectorOptions = GICS_SECTORS.map((sec) => ({ value: sec, label: t(`sector.${sec}`) }));
  const countryOptions = COUNTRIES.map((c) => ({ value: c, label: c }));
  const etfOptions = ANCHOR_ETFS.map((e) => ({ value: e, label: e }));
  const styleOptions = VALUE_STYLES.map((st) => ({ value: st.id, label: t(st.labelKey) }));
  const invalidMaxFwdPe = error !== null && maxFwdPe.trim() !== '' && !Number.isFinite(Number(maxFwdPe));
  const invalidMaxPb = error !== null && maxPb.trim() !== '' && !Number.isFinite(Number(maxPb));
  const invalidMinFcfYield = error !== null && minFcfYield.trim() !== '' && !Number.isFinite(Number(minFcfYield));
  const invalidMinShYield = error !== null && minShareholderYield.trim() !== '' && !Number.isFinite(Number(minShareholderYield));

  return (
    <section
      className="vp-card rounded-2xl p-5 space-y-4"
    >
      {/* One-Click Common Value Presets */}
      <div className="flex flex-wrap items-center gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider mr-1" style={{ color: 'var(--ink-muted)' }}>
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
          {t('screener.presets')}:
        </span>
        {VALUE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => applyPreset(preset)}
            className="inline-flex items-center min-h-[44px] sm:min-h-8 px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer transition-colors hover:opacity-85"
            style={{
              background: 'var(--bg-surface-subtle)',
              borderColor: 'var(--border-default)',
              color: 'var(--ink-primary)',
            }}
          >
            {t(preset.labelKey)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label htmlFor="screener-search" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.searchLabel')}
          </label>
          <input
            id="screener-search"
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('screener.searchPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
        </div>

        <FilterChipGroup
          label={t('screener.fScoreGuard')}
          mode="single"
          variant="segmented"
          options={fScoreOptions}
          value={minFScore}
          onChange={setMinFScore}
        />

        <div>
          <label htmlFor="screener-max-pe" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.maxFwdPe')}
          </label>
          <input
            id="screener-max-pe"
            type="number"
            step="0.5"
            aria-invalid={invalidMaxFwdPe ? true : undefined}
            aria-describedby={invalidMaxFwdPe ? 'screener-max-pe-error' : undefined}
            value={maxFwdPe}
            onChange={(e) => setMaxFwdPe(e.target.value)}
            placeholder={t('screener.pePlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: invalidMaxFwdPe ? 'var(--negative)' : 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
          {invalidMaxFwdPe && (
            <p id="screener-max-pe-error" className="sr-only">{t('screener.error.numeric')}</p>
          )}
        </div>

        <div>
          <label htmlFor="screener-thesis" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.thesisLabel')}
          </label>
          <select
            id="screener-thesis"
            value={thesisStatus}
            onChange={(e) => setThesisStatus(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
          >
            <option value="">{t('screener.allThesisStates')}</option>
            <option value="strengthening">{t('thesis.strengthening')}</option>
            <option value="intact">{t('thesis.intact')}</option>
            <option value="watch_caution">{t('thesis.watch_caution')}</option>
            <option value="value_trap_risk">{t('thesis.value_trap_risk')}</option>
          </select>
        </div>
      </div>

      {/* Extended Quantitative Filters */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <div>
          <label htmlFor="screener-max-pb" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.maxPb')}
          </label>
          <input
            id="screener-max-pb"
            type="number"
            step="0.1"
            aria-invalid={invalidMaxPb ? true : undefined}
            aria-describedby={invalidMaxPb ? 'screener-max-pb-error' : undefined}
            value={maxPb}
            onChange={(e) => setMaxPb(e.target.value)}
            placeholder={t('screener.pbPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: invalidMaxPb ? 'var(--negative)' : 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
          {invalidMaxPb && (
            <p id="screener-max-pb-error" className="sr-only">{t('screener.error.numeric')}</p>
          )}
        </div>

        <div>
          <label htmlFor="screener-min-fcf" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.minFcfYield')}
          </label>
          <input
            id="screener-min-fcf"
            type="number"
            step="0.5"
            aria-invalid={invalidMinFcfYield ? true : undefined}
            aria-describedby={invalidMinFcfYield ? 'screener-min-fcf-error' : undefined}
            value={minFcfYield}
            onChange={(e) => setMinFcfYield(e.target.value)}
            placeholder={t('screener.fcfPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: invalidMinFcfYield ? 'var(--negative)' : 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
          {invalidMinFcfYield && (
            <p id="screener-min-fcf-error" className="sr-only">{t('screener.error.numeric')}</p>
          )}
        </div>

        <div>
          <label htmlFor="screener-min-sh" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.minShYield')}
          </label>
          <input
            id="screener-min-sh"
            type="number"
            step="0.5"
            aria-invalid={invalidMinShYield ? true : undefined}
            aria-describedby={invalidMinShYield ? 'screener-min-sh-error' : undefined}
            value={minShareholderYield}
            onChange={(e) => setMinShareholderYield(e.target.value)}
            placeholder={t('screener.shPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: invalidMinShYield ? 'var(--negative)' : 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
          {invalidMinShYield && (
            <p id="screener-min-sh-error" className="sr-only">{t('screener.error.numeric')}</p>
          )}
        </div>

        <FilterChipGroup
          label={t('screener.minOverlap')}
          mode="single"
          variant="segmented"
          options={overlapOptions}
          value={minOverlap}
          onChange={setMinOverlap}
        />
      </div>

      <div className="flex flex-wrap gap-6 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <FilterChipGroup
          label={t('screener.regions')}
          mode="multiple"
          tone="positive"
          options={regionOptions}
          value={selectedRegions}
          onChange={setSelectedRegions}
        />

        <FilterChipGroup
          label={t('screener.sectors')}
          mode="multiple"
          tone="blue"
          options={sectorOptions}
          value={selectedSectors}
          onChange={setSelectedSectors}
        />
      </div>

      <div className="flex flex-wrap gap-6 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <FilterChipGroup
          label={t('screener.developedMarkets')}
          mode="multiple"
          tone="blue"
          chipClassName="font-mono-num font-semibold"
          options={countryOptions}
          value={selectedCountries}
          onChange={setSelectedCountries}
        />

        <FilterChipGroup
          label={t('screener.anchorEtfMembership')}
          mode="multiple"
          tone="blue"
          options={etfOptions}
          value={selectedEtfs}
          onChange={setSelectedEtfs}
        />

        <FilterChipGroup
          label={t('screener.valueStyle')}
          mode="multiple"
          tone="ai"
          options={styleOptions}
          value={selectedStyles}
          onChange={setSelectedStyles}
        />
      </div>
    </section>
  );
}
