import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { PulseTreemapSecurity } from '@/shared/types';
import { SectionHeading } from '@/client/components/ui/SectionHeading';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { useTheme } from '@/client/lib/theme';
import { formatPct } from '@/shared/currency';

type GroupMode = 'region' | 'gicsSector';
type ColorMetric = 'dayChangePct' | 'fwdPe' | 'piotroskiFScore';

interface ValueTreemapProps {
  securities: PulseTreemapSecurity[];
}

interface TileColors {
  bg: string;
  border: string;
  ink: string;
  sub: string;
  metric?: string;
}

function getTileColors(row: PulseTreemapSecurity, metric: ColorMetric, isDark: boolean): TileColors {
  if (metric === 'dayChangePct') {
    if (isDark) {
      if (row.dayChangePct >= 2)
        return { bg: 'rgba(0,122,80,0.88)', border: 'rgba(74,222,128,0.55)', ink: '#FFFFFF', sub: '#E6F7EF', metric: '#FFFFFF' };
      if (row.dayChangePct >= 0.5)
        return { bg: 'rgba(5,59,32,0.85)', border: 'rgba(74,222,128,0.38)', ink: '#BBF7D0', sub: '#86EFAC', metric: '#4ADE80' };
      if (row.dayChangePct > 0)
        return { bg: 'rgba(5,59,32,0.48)', border: 'rgba(74,222,128,0.28)', ink: '#BBF7D0', sub: '#86EFAC', metric: '#4ADE80' };
      if (row.dayChangePct <= -2)
        return { bg: 'rgba(187,15,67,0.85)', border: 'rgba(255,135,151,0.55)', ink: '#FFFFFF', sub: '#FFECEF', metric: '#FFFFFF' };
      if (row.dayChangePct <= -0.8)
        return { bg: 'rgba(103,0,32,0.82)', border: 'rgba(255,135,151,0.38)', ink: '#FFD9DC', sub: '#FFA8B5', metric: '#FF8797' };
      return { bg: 'rgba(103,0,32,0.46)', border: 'rgba(255,135,151,0.28)', ink: '#FFD9DC', sub: '#FFA8B5', metric: '#FF8797' };
    }
    if (row.dayChangePct >= 2) return { bg: '#006C45', border: '#004D30', ink: '#FFFFFF', sub: '#E6F7EF' };
    if (row.dayChangePct >= 0.5) return { bg: '#B4F0D5', border: '#4CD399', ink: '#004D30', sub: '#006C45' };
    if (row.dayChangePct > 0) return { bg: '#E6F7EF', border: '#A7E3C6', ink: '#004D30', sub: '#006C45' };
    if (row.dayChangePct <= -2) return { bg: '#BB0F43', border: '#80072B', ink: '#FFFFFF', sub: '#FFECEF' };
    if (row.dayChangePct <= -0.8) return { bg: '#FFC5D1', border: '#F58AA0', ink: '#80072B', sub: '#80072B' };
    return { bg: '#FFECEF', border: '#F8B8C6', ink: '#80072B', sub: '#BB0F43' };
  }
  if (metric === 'fwdPe') {
    if (isDark) {
      if (row.fwdPe <= 9.0) return { bg: '#0B3D91', border: 'rgba(46,196,241,0.58)', ink: '#EAF2FF', sub: '#92E3FF', metric: '#2EC4F1' };
      if (row.fwdPe <= 13.0) return { bg: 'rgba(11,61,145,0.45)', border: 'rgba(46,196,241,0.34)', ink: '#D6E8FF', sub: '#92E3FF', metric: '#78D1FF' };
      return { bg: '#0F1E3A', border: '#2E528F', ink: '#D6E8FF', sub: '#8AA7D1', metric: '#BDD3F2' };
    }
    if (row.fwdPe <= 9.0) return { bg: '#0B3D91', border: '#082E6E', ink: '#FFFFFF', sub: '#C7E8FF' };
    if (row.fwdPe <= 13.0) return { bg: '#D6EEFF', border: '#75C9EB', ink: '#0B3D91', sub: '#006689' };
    return { bg: '#EEF6FF', border: '#CBE2FA', ink: '#0B192E', sub: '#4A638A' };
  }
  // piotroskiFScore
  if (isDark) {
    if (row.piotroskiFScore >= 8) return { bg: 'rgba(5,59,32,0.85)', border: 'rgba(74,222,128,0.45)', ink: '#BBF7D0', sub: '#86EFAC', metric: '#4ADE80' };
    if (row.piotroskiFScore >= 6) return { bg: '#0B3D91', border: 'rgba(46,196,241,0.42)', ink: '#D6E8FF', sub: '#92E3FF', metric: '#2EC4F1' };
    return { bg: 'rgba(77,40,0,0.82)', border: 'rgba(251,191,36,0.45)', ink: '#FDE68A', sub: '#FCD34D', metric: '#FBBF24' };
  }
  if (row.piotroskiFScore >= 8) return { bg: '#E6F7EF', border: '#8FD9B6', ink: '#004D30', sub: '#006C45' };
  if (row.piotroskiFScore >= 6) return { bg: '#E2F3FF', border: '#8CD7F2', ink: '#0B3D91', sub: '#006689' };
  return { bg: '#FFF2E5', border: '#F5C496', ink: '#662C00', sub: '#9B4500' };
}

export function ValueTreemap({ securities }: ValueTreemapProps) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const navigate = useNavigate();
  const [groupBy, setGroupBy] = useState<GroupMode>('region');
  const [metric, setMetric] = useState<ColorMetric>('dayChangePct');

  const groups = new Map<string, PulseTreemapSecurity[]>();
  for (const s of securities) {
    const key = groupBy === 'region' ? s.region : s.gicsSector;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }

  const orderedGroups = Array.from(groups.entries()).sort((a, b) => {
    const sumA = a[1].reduce((acc, s) => acc + s.marketCapUsdBillions, 0);
    const sumB = b[1].reduce((acc, s) => acc + s.marketCapUsdBillions, 0);
    return sumB - sumA;
  });

  return (
    <div className="vp-card-focal rounded-2xl overflow-hidden h-full flex flex-col">
      <div
        className="vp-halftone-cyan flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b"
        style={{ borderColor: 'var(--border-default)' }}
      >
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-0.5" style={{ color: 'var(--accent-blue)' }}>
            {t('pulse.treemapEyebrow')}
          </div>
          <h2 className="font-display text-lg font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('pulse.treemap')}
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {t('pulse.treemapSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t('pulse.treemapGroupMode')}
            className="inline-flex rounded-full border p-1 text-xs"
            style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface)' }}
          >
            <button
              type="button"
              aria-pressed={groupBy === 'region'}
              onClick={() => setGroupBy('region')}
              className="px-3 min-h-[44px] sm:min-h-[32px] rounded-full font-semibold cursor-pointer transition-colors"
              style={{
                background: groupBy === 'region' ? 'var(--brand-cobalt)' : 'transparent',
                color: groupBy === 'region' ? '#FFFFFF' : 'var(--ink-muted)',
                outline: groupBy === 'region' ? '2px solid var(--brand-cobalt)' : undefined,
                outlineOffset: groupBy === 'region' ? '1px' : undefined,
              }}
            >
              {t('pulse.treemapByRegion')}
            </button>
            <button
              type="button"
              aria-pressed={groupBy === 'gicsSector'}
              onClick={() => setGroupBy('gicsSector')}
              className="px-3 min-h-[44px] sm:min-h-[32px] rounded-full font-semibold cursor-pointer transition-colors"
              style={{
                background: groupBy === 'gicsSector' ? 'var(--brand-cobalt)' : 'transparent',
                color: groupBy === 'gicsSector' ? '#FFFFFF' : 'var(--ink-muted)',
                outline: groupBy === 'gicsSector' ? '2px solid var(--brand-cobalt)' : undefined,
                outlineOffset: groupBy === 'gicsSector' ? '1px' : undefined,
              }}
            >
              {t('pulse.treemapBySector')}
            </button>
          </div>

          <div
            role="group"
            aria-label={t('pulse.treemapMetric')}
            className="inline-flex rounded-full border p-1 text-xs"
            style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface)' }}
          >
            {(
              [
                ['dayChangePct', t('pulse.metric1d')],
                ['fwdPe', t('pulse.metricFwdPe')],
                ['piotroskiFScore', t('pulse.metricFScore')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={metric === id}
                onClick={() => setMetric(id)}
                className="px-3 min-h-[44px] sm:min-h-[32px] rounded-full font-semibold cursor-pointer transition-colors"
                style={{
                  background: metric === id ? 'var(--brand-cobalt)' : 'transparent',
                  color: metric === id ? '#FFFFFF' : 'var(--ink-muted)',
                  outline: metric === id ? '2px solid var(--brand-cobalt)' : undefined,
                  outlineOffset: metric === id ? '1px' : undefined,
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-5 space-y-4 flex-1">
        {orderedGroups.map(([groupName, items]) => {
          const totalCap = items.reduce((acc, s) => acc + s.marketCapUsdBillions, 0);
          const groupKey = groupBy === 'region' ? `region.${groupName}` : `sector.${groupName}`;
          const displayGroupName = isTranslationKey(groupKey) ? t(groupKey) : groupName;
          return (
            <div key={groupName}>
              <div className="flex items-center justify-between mb-1.5">
                <SectionHeading as="h3" variant="eyebrow" style={{ color: 'var(--ink-secondary)' }}>
                  {displayGroupName}
                </SectionHeading>
                <span className="text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                  {items.length} {t('pulse.stocksUnit')} · ${totalCap.toFixed(0)}B
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {items.map((row) => {
                  const colors = getTileColors(row, metric, isDark);
                  const flexGrow = Math.max(1, Math.round(Math.sqrt(row.marketCapUsdBillions)));
                  const flexBasisPx = Math.max(116, Math.min(216, Math.round(row.marketCapUsdBillions * 0.45)));
                  const compact = flexBasisPx < 150;
                  const metricText =
                    metric === 'dayChangePct'
                      ? formatPct(row.dayChangePct)
                      : metric === 'fwdPe'
                        ? `${row.fwdPe.toFixed(1)}x`
                        : `F ${row.piotroskiFScore}/9`;

                  return (
                    <button
                      key={row.shareClassFigi}
                      type="button"
                      onClick={() => navigate(`/stocks/${row.shareClassFigi}`)}
                      className="rounded-xl border px-3 py-2.5 text-left cursor-pointer transition-opacity hover:opacity-90 min-w-[114px]"
                      style={{
                        flexGrow,
                        flexBasis: `${flexBasisPx}px`,
                        maxWidth: `${Math.round(flexBasisPx * 1.65)}px`,
                        background: colors.bg,
                        borderColor: colors.border,
                      }}
                      title={t('pulse.treemapTileTitle', {
                        name: row.name,
                        country: row.countryCode,
                        change: formatPct(row.dayChangePct),
                        pe: row.fwdPe,
                        fScore: row.piotroskiFScore,
                        etfs: row.etfOverlapCount,
                      })}
                      aria-label={t('pulse.treemapTileTitle', {
                        name: row.name,
                        country: row.countryCode,
                        change: formatPct(row.dayChangePct),
                        pe: row.fwdPe,
                        fScore: row.piotroskiFScore,
                        etfs: row.etfOverlapCount,
                      })}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono-num text-[15px] font-extrabold tracking-tight" style={{ color: colors.ink }}>
                          {row.primaryListing.localTicker}
                        </span>
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                          style={{
                            background: isDark
                              ? 'rgba(0,0,0,0.35)'
                              : colors.ink === '#FFFFFF'
                                ? 'rgba(0,0,0,0.25)'
                                : 'rgba(255,255,255,0.72)',
                            color: colors.ink,
                          }}
                        >
                          {row.countryCode}
                        </span>
                      </div>
                      {!compact && (
                        <div className="text-xs truncate mt-0.5" style={{ color: colors.sub }}>
                          {row.name}
                        </div>
                      )}
                      <div
                        className={`flex items-center justify-between text-xs font-mono-num font-bold tabular-nums${compact ? ' mt-1' : ' mt-1.5'}`}
                        style={{ color: colors.metric ?? colors.ink }}
                      >
                        <span>{metricText}</span>
                        {!compact && (
                          <span className="text-[11px] font-medium tabular-nums" style={{ color: colors.sub }}>
                            {t('pulse.etfsUnit', { count: row.etfOverlapCount })}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
