import { Globe2, Layers } from 'lucide-react';
import { useId } from 'react';
import { useI18n } from '@/client/lib/i18n';
import type { EtfDetailResponse } from '../etfDetail.types';

interface ExposureBreakdownsProps {
  sectorBreakdown: EtfDetailResponse['sectorBreakdown'];
  countryBreakdown: EtfDetailResponse['countryBreakdown'];
}

export function ExposureBreakdowns({ sectorBreakdown, countryBreakdown }: ExposureBreakdownsProps) {
  const { t } = useI18n();
  const sectorHeadingId = useId();
  const countryHeadingId = useId();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section aria-labelledby={sectorHeadingId} className="vp-card rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2 pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <Layers className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
          <h2 id={sectorHeadingId} className="font-display text-sm font-bold">{t('etfDetail.sectorAllocation')}</h2>
        </div>
        <div className="space-y-2.5">
          {sectorBreakdown.map((s) => (
            <div key={s.sector} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>{s.sector}</span>
                <span className="font-mono-num font-bold">{s.weightPct.toFixed(1)}%</span>
              </div>
              <div aria-hidden="true" className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface-subtle)' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, s.weightPct)}%`, background: 'var(--accent-blue)' }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby={countryHeadingId} className="vp-card rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2 pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <Globe2 className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
          <h2 id={countryHeadingId} className="font-display text-sm font-bold">{t('etfDetail.countryExposure')} ({countryBreakdown.length} {t('etfDetail.markets')})</h2>
        </div>
        <div className="space-y-2.5">
          {countryBreakdown.slice(0, 8).map((c) => (
            <div key={c.countryCode} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  <span className="font-mono-num font-bold mr-1.5">{c.countryCode}</span>
                  {c.region} ({c.count})
                </span>
                <span className="font-mono-num font-bold">{c.weightPct.toFixed(1)}%</span>
              </div>
              <div aria-hidden="true" className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface-subtle)' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, c.weightPct)}%`, background: 'var(--accent-blue)' }} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
