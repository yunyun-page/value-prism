import { Link } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { useTheme } from '@/client/lib/theme';
import { getCompareSeriesColors } from '@/client/components/charts/CompareReturnChart';
import type { CompareSecurityItem } from '@/shared/types';
import type { SearchRow } from '../compare.types';

interface ComparePickerProps {
  items: CompareSecurityItem[];
  figis: string[];
  query: string;
  onQueryChange: (next: string) => void;
  searchHits: SearchRow[];
  onAddFigi: (figi: string) => void;
  onRemoveFigi: (figi: string) => void;
}

export function ComparePicker({
  items,
  figis,
  query,
  onQueryChange,
  searchHits,
  onAddFigi,
  onRemoveFigi,
}: ComparePickerProps) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const seriesColors = getCompareSeriesColors(theme);

  return (
    <section
      className="vp-card rounded-2xl p-5 space-y-3"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {items.map((item, idx) => {
          const color = seriesColors[idx % seriesColors.length];
          return (
            <div
              key={item.security.shareClassFigi}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold"
              style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
              <Link
                to={`/stocks/${item.security.shareClassFigi}`}
                className="hover:underline"
                style={{ color: 'var(--ink-primary)' }}
              >
                <span className="font-mono-num mr-1.5" style={{ color: 'var(--accent-blue)' }}>
                  {item.primaryListing.localTicker}
                </span>
                {item.security.name} ({item.security.countryCode})
              </Link>
              {figis.length > 2 && (
                <button
                  type="button"
                  onClick={() => onRemoveFigi(item.security.shareClassFigi)}
                  className="p-0.5 rounded hover:opacity-75 cursor-pointer"
                  style={{ color: 'var(--ink-muted)' }}
                  aria-label={`Remove ${item.security.name}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {figis.length < 4 && (
        <div className="relative max-w-md">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border" style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-default)' }}>
            <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t('compare.addPlaceholder')}
              className="flex-1 min-w-0 bg-transparent text-sm outline-none"
              style={{ color: 'var(--ink-primary)' }}
            />
          </div>
          {searchHits.length > 0 && (
            <div
              className="absolute z-20 mt-1 w-full rounded-lg border divide-y overflow-hidden"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-default)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              {searchHits.map((h) => (
                <button
                  key={h.shareClassFigi}
                  type="button"
                  onClick={() => onAddFigi(h.shareClassFigi)}
                  className="w-full px-3 py-2 flex items-center justify-between text-left text-xs cursor-pointer hover:opacity-85"
                  style={{ background: 'var(--bg-surface)' }}
                >
                  <span>
                    <strong className="font-mono-num mr-1.5" style={{ color: 'var(--accent-blue)' }}>
                      {h.primaryTicker}
                    </strong>
                    {h.name} ({h.countryCode})
                  </span>
                  <Plus className="w-3.5 h-3.5" style={{ color: 'var(--accent-blue)' }} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
