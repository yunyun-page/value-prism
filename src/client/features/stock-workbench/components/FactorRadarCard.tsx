import { useId } from 'react';
import { EmptyState } from '@/client/components/AsyncState';
import { getChartPalette } from '@/client/components/charts/chartPalette';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { useTheme } from '@/client/lib/theme';
import type { FactorPercentileProfile, Security } from '@/shared/types';

interface FactorRadarCardProps {
  security: Security;
  factorPercentiles?: FactorPercentileProfile;
}

export function FactorRadarCard({ security, factorPercentiles }: FactorRadarCardProps) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const listId = useId();
  const palette = getChartPalette(theme);
  const radarFill = palette.radarFill;
  const radarStroke = palette.radarStroke;

  if (!factorPercentiles) {
    return (
      <section className="vp-card rounded-2xl p-5">
        <h2 className="font-display text-sm font-bold mb-4" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.factorRadar')}
        </h2>
        <EmptyState message={t('common.empty')} compact />
      </section>
    );
  }

  const axes = [
    { label: t('stock.radarAxisVal'), val: factorPercentiles.value },
    { label: t('stock.radarAxisFcf'), val: factorPercentiles.cashFlow },
    { label: t('stock.radarAxisQual'), val: factorPercentiles.quality },
    { label: t('stock.radarAxisYield'), val: factorPercentiles.shareholderReturn },
    { label: t('stock.radarAxisEtf'), val: factorPercentiles.etfConsensus },
  ];
  const cx = 90;
  const cy = 90;
  const rMax = 64;
  const toPoint = (idx: number, pct: number) => {
    const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
    const r = (pct / 100) * rMax;
    return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
  };
  const polygon = axes.map((a, i) => toPoint(i, a.val)).join(' ');

  return (
    <section className="vp-card rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.factorRadar')}
        </h2>
        <span className="text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
          {t('stock.radarPercentileVs')}{' '}
          {factorPercentiles.scope === 'sector'
            ? (() => {
                const key = `sector.${security.gicsSector}`;
                return isTranslationKey(key) ? t(key) : security.gicsSector;
              })()
            : t('stock.radarUniverse')}{' '}
          (n={factorPercentiles.sampleSize}) · {t('stock.radarImpersonal')}
        </span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-4 flex justify-center">
          <svg
            width="180"
            height="180"
            viewBox="0 0 180 180"
            role="img"
            aria-label={t('stock.radarAriaLabel')}
            aria-describedby={listId}
          >
            {[25, 50, 75, 100].map((ring) => (
              <polygon
                key={ring}
                points={axes.map((_, i) => toPoint(i, ring)).join(' ')}
                fill="none"
                stroke="var(--border-default)"
                strokeWidth="1"
              />
            ))}
            <polygon
              points={polygon}
              fill={radarFill}
              stroke={radarStroke}
              strokeWidth="2"
            />
            {axes.map((a, i) => {
              const angle = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
              const lx = cx + (rMax + 16) * Math.cos(angle);
              const ly = cy + (rMax + 16) * Math.sin(angle);
              return (
                <text
                  key={a.label}
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="10"
                  fontWeight="700"
                  fill="var(--ink-secondary)"
                >
                  {a.label}
                </text>
              );
            })}
          </svg>
        </div>
        <div id={listId} className="md:col-span-8 space-y-2.5">
          {[
            { label: t('stock.radarFullVal'), val: factorPercentiles.value },
            { label: t('stock.radarFullFcf'), val: factorPercentiles.cashFlow },
            { label: t('stock.radarFullQual'), val: factorPercentiles.quality },
            { label: t('stock.radarFullYield'), val: factorPercentiles.shareholderReturn },
            { label: t('stock.radarFullEtf'), val: factorPercentiles.etfConsensus },
          ].map((axis) => (
            <div key={axis.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span style={{ color: 'var(--ink-secondary)' }}>{axis.label}</span>
                <span className="font-mono-num font-bold" style={{ color: 'var(--ink-primary)' }}>
                  P{axis.val}
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface-subtle)' }}>
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${axis.val}%`,
                    background: radarStroke,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
