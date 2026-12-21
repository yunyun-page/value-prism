import { Sparkles } from 'lucide-react';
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
    toggleItem,
    applyPreset,
  } = controls;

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
            className="px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer transition-colors hover:opacity-85"
            style={{
              background: 'var(--bg-surface-subtle)',
              borderColor: 'var(--border-default)',
              color: 'var(--ink-primary)',
            }}
          >
            {preset.label}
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
            className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.fScoreGuard')}
          </label>
          <div className="flex gap-1.5">
            {[0, 6, 7, 8].map((score) => (
              <button
                key={score}
                type="button"
                aria-pressed={minFScore === score}
                onClick={() => setMinFScore(score)}
                className="flex-1 py-2 rounded-lg border text-xs font-mono-num font-semibold cursor-pointer"
                style={{
                  background: minFScore === score ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: minFScore === score ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
                  color: minFScore === score ? 'var(--accent-blue)' : 'var(--ink-secondary)',
                }}
              >
                {score === 0 ? t('common.all') : `≥ ${score}`}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="screener-max-pe" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.maxFwdPe')}
          </label>
          <input
            id="screener-max-pe"
            type="number"
            step="0.5"
            aria-invalid={error !== null && maxFwdPe.trim() !== '' && !Number.isFinite(Number(maxFwdPe)) ? true : undefined}
            value={maxFwdPe}
            onChange={(e) => setMaxFwdPe(e.target.value)}
            placeholder={t('screener.pePlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          />
        </div>

        <div>
          <label htmlFor="screener-thesis" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.thesisLabel')}
          </label>
          <select
            id="screener-thesis"
            value={thesisStatus}
            onChange={(e) => setThesisStatus(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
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
            aria-invalid={error !== null && maxPb.trim() !== '' && !Number.isFinite(Number(maxPb)) ? true : undefined}
            value={maxPb}
            onChange={(e) => setMaxPb(e.target.value)}
            placeholder="e.g., 1.5"
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          />
        </div>

        <div>
          <label htmlFor="screener-min-fcf" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.minFcfYield')}
          </label>
          <input
            id="screener-min-fcf"
            type="number"
            step="0.5"
            aria-invalid={error !== null && minFcfYield.trim() !== '' && !Number.isFinite(Number(minFcfYield)) ? true : undefined}
            value={minFcfYield}
            onChange={(e) => setMinFcfYield(e.target.value)}
            placeholder="e.g., 5.0"
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          />
        </div>

        <div>
          <label htmlFor="screener-min-sh" className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.minShYield')}
          </label>
          <input
            id="screener-min-sh"
            type="number"
            step="0.5"
            aria-invalid={error !== null && minShareholderYield.trim() !== '' && !Number.isFinite(Number(minShareholderYield)) ? true : undefined}
            value={minShareholderYield}
            onChange={(e) => setMinShareholderYield(e.target.value)}
            placeholder="e.g., 6.0"
            className="w-full px-3 py-2 rounded-lg border text-sm font-mono-num outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.minOverlap')}
          </label>
          <div className="flex gap-1.5">
            {[0, 2, 3, 4].map((cnt) => (
              <button
                key={cnt}
                type="button"
                aria-pressed={minOverlap === cnt}
                onClick={() => setMinOverlap(cnt)}
                className="flex-1 py-2 rounded-lg border text-xs font-mono-num font-semibold cursor-pointer"
                style={{
                  background: minOverlap === cnt ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: minOverlap === cnt ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
                  color: minOverlap === cnt ? 'var(--accent-blue)' : 'var(--ink-secondary)',
                }}
              >
                {cnt === 0 ? t('common.all') : `≥ ${cnt}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-6 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.regions')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REGIONS.map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => toggleItem(selectedRegions, reg, setSelectedRegions)}
                className="px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer"
                style={{
                  background: selectedRegions.includes(reg) ? 'var(--positive-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: selectedRegions.includes(reg) ? 'var(--positive)' : 'var(--border-subtle)',
                  color: selectedRegions.includes(reg) ? 'var(--positive-ink)' : 'var(--ink-secondary)',
                }}
              >
                {reg}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.sectors')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GICS_SECTORS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => toggleItem(selectedSectors, sec, setSelectedSectors)}
                className="px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer"
                style={{
                  background: selectedSectors.includes(sec) ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: selectedSectors.includes(sec) ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
                  color: selectedSectors.includes(sec) ? 'var(--accent-blue)' : 'var(--ink-secondary)',
                }}
              >
                {sec}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-6 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.developedMarkets')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {COUNTRIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => toggleItem(selectedCountries, c, setSelectedCountries)}
                className="px-2.5 py-1 rounded-md border text-xs font-mono-num font-semibold cursor-pointer"
                style={{
                  background: selectedCountries.includes(c) ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: selectedCountries.includes(c) ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
                  color: selectedCountries.includes(c) ? 'var(--accent-blue)' : 'var(--ink-secondary)',
                }}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.anchorEtfMembership')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ANCHOR_ETFS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => toggleItem(selectedEtfs, e, setSelectedEtfs)}
                className="px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer"
                style={{
                  background: selectedEtfs.includes(e) ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: selectedEtfs.includes(e) ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
                  color: selectedEtfs.includes(e) ? 'var(--accent-blue)' : 'var(--ink-secondary)',
                }}
              >
                {e}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
            {t('screener.valueStyle')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {VALUE_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => toggleItem(selectedStyles, st.id, setSelectedStyles)}
                className="px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer"
                style={{
                  background: selectedStyles.includes(st.id) ? 'var(--accent-ai-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: selectedStyles.includes(st.id) ? 'var(--accent-ai-border)' : 'var(--border-subtle)',
                  color: selectedStyles.includes(st.id) ? 'var(--accent-ai)' : 'var(--ink-secondary)',
                }}
              >
                {t(st.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
