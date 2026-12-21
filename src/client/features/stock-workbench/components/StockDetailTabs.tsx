import { ExternalLink } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import { Tabs, type TabItem } from '@/client/components/ui/Tabs';
import type { EtfHoldingSnapshot, NewsEventCluster, RegulatoryFiling } from '@/shared/types';
import type { StockDetailTab } from '../stock.types';

interface StockDetailTabsProps {
  news: NewsEventCluster[];
  filings: RegulatoryFiling[];
  etfHoldings: EtfHoldingSnapshot[];
  activeTab: StockDetailTab;
  onTabChange: (tab: StockDetailTab) => void;
}

export function StockDetailTabs({ news, filings, etfHoldings, activeTab, onTabChange }: StockDetailTabsProps) {
  const { t } = useI18n();
  const formatRegime = (regime: string) => {
    const key = `regime.${regime}`;
    const label = t(key);
    return label === key ? regime.replace(/_/g, ' ') : label;
  };
  const formatCatalyst = (catalystType: string) => {
    const key = `catalyst.${catalystType}`;
    const label = t(key);
    return label === key ? catalystType.replace(/_/g, ' ') : label;
  };

  const tabItems: TabItem<StockDetailTab>[] = [
    {
      id: 'news',
      label: `${t('stock.tabNews')} (${news.length})`,
      content: (
        <div className="space-y-4">
          {news.map((n) => (
            <div key={n.id} className="space-y-1.5 pb-4 border-b last:border-b-0 last:pb-0" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase" style={{ color: 'var(--accent-blue)' }}>
                  {formatCatalyst(n.catalystType)}
                </span>
                <AiProvenanceBadge provenance={n.aiProvenance} />
              </div>
              <div className="text-sm font-bold">{n.englishHeadline}</div>
              <ul className="list-disc pl-5 text-xs space-y-1" style={{ color: 'var(--ink-secondary)' }}>
                {n.aiSummaryBullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3 pt-1">
                {n.sources.map((s) => (
                  <a
                    key={s.id}
                    href={s.canonicalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                    style={{ color: 'var(--accent-blue)' }}
                  >
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    {s.sourceDomain}
                  </a>
                ))}
              </div>
            </div>
          ))}
          {news.length === 0 && <EmptyState message={t('common.empty')} compact />}
        </div>
      ),
    },
    {
      id: 'filings',
      label: `${t('stock.tabFilings')} (${filings.length})`,
      content: (
        <div className="space-y-3">
          {filings.map((f) => (
            <div key={f.id} className="rounded-lg border p-3.5 space-y-1.5" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                  {formatRegime(f.regime)} · {f.docCode}
                </span>
                <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                  {f.filedAt.slice(0, 10)}
                </span>
              </div>
              <div className="text-sm font-semibold">{f.title}</div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>{f.aiSummary}</p>
              <a
                href={f.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                style={{ color: 'var(--accent-blue)' }}
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                {t('stock.openFiling')}
              </a>
            </div>
          ))}
          {filings.length === 0 && <EmptyState message={t('common.empty')} compact />}
        </div>
      ),
    },
    {
      id: 'etfs',
      label: `${t('stock.tabEtfs')} (${etfHoldings.length})`,
      content: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {etfHoldings.length === 0 && (
            <div className="sm:col-span-2">
              <EmptyState message={t('common.empty')} compact />
            </div>
          )}
          {etfHoldings.map((h) => (
            <div key={h.id} className="rounded-lg border p-3.5 flex items-center justify-between" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}>
              <div>
                <div className="font-mono-num font-bold text-sm">{h.etfTicker}</div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>{t('stock.asOf')} {h.asOfDate}</div>
              </div>
              <div className="text-right font-mono-num">
                <div className="text-base font-bold" style={{ color: 'var(--accent-blue)' }}>{h.weightPct.toFixed(2)}%</div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>${h.marketValueUsdMillions.toFixed(1)}M</div>
              </div>
            </div>
          ))}
        </div>
      ),
    },
  ];

  return (
    <section
      className="rounded-xl border overflow-hidden"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <Tabs
        items={tabItems}
        activeId={activeTab}
        onChange={onTabChange}
        ariaLabel={t('stock.detailTabsLabel')}
      />
    </section>
  );
}
