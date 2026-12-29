import { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { ModalDialog } from './ModalDialog';
import { useComboboxListbox } from './useComboboxListbox';
import type { QuickSearchControls } from './useQuickSearch';

interface QuickSearchModalProps {
  controls: QuickSearchControls;
}

const LISTBOX_ID = 'quick-search-results';
const OPTION_ID_PREFIX = 'quick-search-option';
const ETF_GROUP_LABEL_ID = 'quick-search-group-etfs';
const EQUITIES_GROUP_LABEL_ID = 'quick-search-group-equities';

export function QuickSearchModal({ controls }: QuickSearchModalProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const {
    searchOpen,
    searchQuery,
    setSearchQuery,
    searchEtfHits,
    searchLoading,
    searchError,
    closeSearch,
    handleAfterClose,
    filteredSearch,
    totalSearchItems,
    navigateSearchItem,
  } = controls;

  const resultSignature = `${searchQuery}:${searchEtfHits.map((e) => e.ticker).join(',')}:${filteredSearch.map((r) => r.shareClassFigi).join(',')}`;

  const {
    activeIndex,
    setActiveIndex,
    getOptionId,
    activeDescendantId,
    handleKeyDown,
  } = useComboboxListbox({
    itemCount: totalSearchItems,
    optionIdPrefix: OPTION_ID_PREFIX,
    isOpen: searchOpen,
    onSelect: navigateSearchItem,
    resetKey: resultSignature,
  });

  const hasResults = totalSearchItems > 0;

  let statusAnnouncement: string;
  if (searchError) {
    statusAnnouncement = '';
  } else if (searchLoading) {
    statusAnnouncement = t('shell.searching');
  } else if (!hasResults && searchQuery.trim() === '') {
    statusAnnouncement = t('shell.searchPrompt');
  } else if (!hasResults) {
    statusAnnouncement = t('shell.noSearchMatch');
  } else {
    statusAnnouncement = t('shell.searchResultsSummary', {
      total: totalSearchItems,
      etfs: searchEtfHits.length,
      equities: filteredSearch.length,
    });
  }

  return (
    <ModalDialog
      open={searchOpen}
      onClose={closeSearch}
      onAfterClose={handleAfterClose}
      ariaLabel={t('nav.search')}
      initialFocusRef={inputRef}
      className="vp-quick-search-dialog"
      panelClassName="w-full rounded-2xl border overflow-hidden"
      panelStyle={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
        boxShadow: 'var(--shadow-elevated)',
      }}
    >
      <div className="flex items-center gap-2.5 px-4 py-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={hasResults}
          aria-controls={LISTBOX_ID}
          aria-activedescendant={activeDescendantId}
          aria-label={t('nav.search')}
          autoComplete="off"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('nav.search')}
          className="flex-1 bg-transparent text-sm rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          style={{ color: 'var(--ink-primary)' }}
        />
        <button
          type="button"
          onClick={closeSearch}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded cursor-pointer"
          style={{ color: 'var(--ink-muted)' }}
          aria-label={t('shell.closeSearch')}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusAnnouncement}
      </div>

      <div
        id={LISTBOX_ID}
        role="listbox"
        aria-label={t('nav.search')}
        hidden={!hasResults}
        className="max-h-96 overflow-y-auto divide-y divide-[var(--border-subtle)]"
      >
        {searchEtfHits.length > 0 && (
          <div role="group" aria-labelledby={ETF_GROUP_LABEL_ID}>
            <div
              id={ETF_GROUP_LABEL_ID}
              role="presentation"
              className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider"
              style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}
            >
              {t('nav.etfs')}
            </div>
            {searchEtfHits.map((etfHit, idx) => (
              <div
                key={etfHit.ticker}
                id={getOptionId(idx)}
                role="option"
                tabIndex={-1}
                aria-selected={activeIndex === idx}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => navigateSearchItem(idx)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-left cursor-pointer transition-colors"
                style={{
                  background: activeIndex === idx ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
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
              </div>
            ))}
          </div>
        )}

        {filteredSearch.length > 0 && (
          <div role="group" aria-labelledby={EQUITIES_GROUP_LABEL_ID} className="divide-y divide-[var(--border-subtle)]">
            <div id={EQUITIES_GROUP_LABEL_ID} role="presentation" className="sr-only">
              {t('shell.searchEquitiesGroup')}
            </div>
            {filteredSearch.map((row, idx) => {
              const flatIdx = searchEtfHits.length + idx;
              return (
                <div
                  key={row.shareClassFigi}
                  id={getOptionId(flatIdx)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={activeIndex === flatIdx}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIndex(flatIdx)}
                  onClick={() => navigateSearchItem(flatIdx)}
                  className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:opacity-90 transition-colors"
                  style={{
                    background: activeIndex === flatIdx ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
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
                </div>
              );
            })}
          </div>
        )}
      </div>

      {searchError ? (
        <div role="alert" className="px-4 py-6 text-center text-sm" style={{ color: 'var(--negative-ink)' }}>
          {searchError}
        </div>
      ) : searchLoading && !hasResults ? (
        <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
          {t('shell.searching')}
        </div>
      ) : !hasResults && searchQuery.trim() === '' ? (
        <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
          {t('shell.searchPrompt')}
        </div>
      ) : !hasResults ? (
        <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
          {t('shell.noSearchMatch')}
        </div>
      ) : null}
    </ModalDialog>
  );
}
