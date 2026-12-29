import { SectionHeading } from '@/client/components/ui/SectionHeading';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import type { EtfsResponse } from '../etf.types';

interface SectorExposureProps {
  sectorBreakdownByEtf: EtfsResponse['sectorBreakdownByEtf'];
}

export function SectorExposure({ sectorBreakdownByEtf }: SectorExposureProps) {
  const { t } = useI18n();

  return (
    <section className="vp-card rounded-2xl p-5 space-y-4">
      <div>
        <h2 className="font-display text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('etfs.methodologyTitle')}
        </h2>
        <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          {t('etfs.methodologyBody')}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {['IWVL', 'VLUE', 'DFIV', 'EFV'].map((ticker) => {
          const sectors = sectorBreakdownByEtf[ticker] ?? [];
          return (
            <div key={ticker} className="rounded-lg border p-4 space-y-2.5" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}>
              <SectionHeading as="h3" variant="mono" style={{ color: 'var(--accent-blue)' }}>
                {t('etfs.topSectors', { ticker })}
              </SectionHeading>
              {sectors.slice(0, 4).map((s) => {
                const sectorKey = `sector.${s.sector}`;
                const sectorLabel = isTranslationKey(sectorKey) ? t(sectorKey) : s.sector;
                return (
                <div key={s.sector} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--ink-secondary)' }}>{sectorLabel}</span>
                    <span className="font-mono-num font-semibold">{s.weightPct}%</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden" aria-hidden="true" style={{ background: 'var(--bg-surface)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, s.weightPct)}%`,
                        background: ticker === 'IWVL' || ticker === 'VLUE' ? 'var(--accent-blue)' : 'var(--positive)',
                      }}
                    />
                  </div>
                </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
