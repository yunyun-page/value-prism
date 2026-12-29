import { Link } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { useTheme } from '@/client/lib/theme';
import { getCompareSeriesColors } from '@/client/components/charts/CompareReturnChart';
import { SearchCombobox } from '@/client/components/ui/SearchCombobox';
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
      aria-label={t('compare.title')}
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
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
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
                  className="p-0.5 rounded hover:opacity-75 cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6 inline-flex items-center justify-center"
                  style={{ color: 'var(--ink-muted)' }}
                  aria-label={t('compare.removeSecurity', { name: item.security.name })}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {figis.length < 4 && (
        <SearchCombobox<SearchRow>
          label={t('compare.addLabel')}
          placeholder={t('compare.addPlaceholder')}
          value={query}
          onChange={onQueryChange}
          items={searchHits}
          getItemKey={(h) => h.shareClassFigi}
          onSelect={(h) => onAddFigi(h.shareClassFigi)}
          renderOption={(h) => (
            <>
              <span>
                <strong className="font-mono-num mr-1.5" style={{ color: 'var(--accent-blue)' }}>
                  {h.primaryTicker}
                </strong>
                {h.name} ({h.countryCode})
              </span>
              <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            </>
          )}
        />
      )}
    </section>
  );
}
