import { Search, X } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import type { QuickSearchControls } from './useQuickSearch';

interface QuickSearchModalProps {
  controls: QuickSearchControls;
}

export function QuickSearchModal({ controls }: QuickSearchModalProps) {
  const { t } = useI18n();
  const {
    searchOpen,
    searchQuery,
    setSearchQuery,
    searchEtfHits,
    searchLoading,
    searchError,
    activeSearchIdx,
    setActiveSearchIdx,
    closeSearch,
    filteredSearch,
    totalSearchItems,
    navigateSearchItem,
  } = controls;

  if (!searchOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('nav.search')}
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4"
      style={{ background: 'rgba(15, 23, 42, 0.45)' }}
      onClick={() => closeSearch(true)}
    >
      <div
        className="w-full max-w-lg rounded-xl border overflow-hidden"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <Search className="w-4 h-4" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
          <input
            type="text"
            autoFocus
            role="combobox"
            aria-expanded={true}
            aria-controls="quick-search-results"
            aria-activedescendant={
              totalSearchItems > 0 ? `quick-search-option-${activeSearchIdx}` : undefined
            }
            aria-label={t('nav.search')}
            autoComplete="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && totalSearchItems > 0) {
                e.preventDefault();
                setActiveSearchIdx((idx) => (idx + 1) % totalSearchItems);
              } else if (e.key === 'ArrowUp' && totalSearchItems > 0) {
                e.preventDefault();
                setActiveSearchIdx((idx) => (idx - 1 + totalSearchItems) % totalSearchItems);
              } else if (e.key === 'Enter' && totalSearchItems > 0) {
                e.preventDefault();
                navigateSearchItem(activeSearchIdx);
              }
            }}
            placeholder={t('nav.search')}
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--ink-primary)' }}
          />
          <button
            type="button"
            onClick={() => closeSearch(true)}
            className="p-1 rounded cursor-pointer"
            style={{ color: 'var(--ink-muted)' }}
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div
          id="quick-search-results"
          role="listbox"
          aria-label={t('nav.search')}
          className="max-h-96 overflow-y-auto divide-y"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {searchEtfHits.length > 0 && (
            <div>
              <div
                className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider"
                style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}
              >
                {t('nav.etfs')}
              </div>
              {searchEtfHits.map((etfHit, idx) => (
                <button
                  key={etfHit.ticker}
                  id={`quick-search-option-${idx}`}
                  role="option"
                  aria-selected={activeSearchIdx === idx}
                  type="button"
                  onMouseEnter={() => setActiveSearchIdx(idx)}
                  onClick={() => navigateSearchItem(idx)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-left cursor-pointer transition-colors"
                  style={{
                    background: activeSearchIdx === idx ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
                  }}
                >
                  <div>
                    <div className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      <span className="font-mono-num mr-2" style={{ color: 'var(--accent-blue)' }}>
                        {etfHit.ticker}
                      </span>
                      {etfHit.name}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                      {etfHit.issuer} · {etfHit.strategyType.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <span className="font-mono-num text-xs" style={{ color: 'var(--ink-muted)' }}>
                    P/E {etfHit.weightedPe.toFixed(1)}x
                  </span>
                </button>
              ))}
            </div>
          )}

          {filteredSearch.map((row, idx) => {
            const flatIdx = searchEtfHits.length + idx;
            return (
              <button
                key={row.shareClassFigi}
                id={`quick-search-option-${flatIdx}`}
                role="option"
                aria-selected={activeSearchIdx === flatIdx}
                type="button"
                onMouseEnter={() => setActiveSearchIdx(flatIdx)}
                onClick={() => navigateSearchItem(flatIdx)}
                className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:opacity-90 transition-colors"
                style={{
                  background: activeSearchIdx === flatIdx ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
                }}
              >
                <div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
                    <span className="font-mono-num mr-2" style={{ color: 'var(--accent-blue)' }}>
                      {row.primaryTicker}
                    </span>
                    {row.name}
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                    {row.countryCode} · {row.primaryMic} · {row.gicsSector}
                  </div>
                </div>
                <span className="font-mono-num text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {row.shareClassFigi}
                </span>
              </button>
            );
          })}
          {searchError ? (
            <div role="alert" className="px-4 py-6 text-center text-sm" style={{ color: 'var(--negative-ink)' }}>
              {searchError}
            </div>
          ) : searchLoading && totalSearchItems === 0 ? (
            <div role="status" className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
              {t('shell.searching')}
            </div>
          ) : totalSearchItems === 0 && searchQuery.trim() === '' ? (
            <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
              {t('shell.searchPrompt')}
            </div>
          ) : totalSearchItems === 0 ? (
            <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
              {t('shell.noSearchMatch')}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
