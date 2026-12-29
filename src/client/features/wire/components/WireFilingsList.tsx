import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileCheck2, Eye } from 'lucide-react';
import { ExternalSourceLink } from '@/client/components/ExternalSourceLink';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { RegulatoryFiling } from '@/shared/types';
import type { WireResponse } from '../wire.types';
import { exportFilingsCsv } from '../exportCsv';
import { FilingPreviewModal } from './FilingPreviewModal';

interface WireFilingsListProps {
  data: WireResponse;
  loading?: boolean;
}

export function WireFilingsList({ data, loading = false }: WireFilingsListProps) {
  const { locale, t } = useI18n();
  const enLang = locale === 'ko' ? 'en' : undefined;
  const [previewFiling, setPreviewFiling] = useState<RegulatoryFiling | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewTriggerRef = useRef<HTMLElement | null>(null);
  const closePreview = useCallback(() => setPreviewOpen(false), []);
  const restorePreviewTriggerFocus = useCallback(() => {
    previewTriggerRef.current?.focus();
    previewTriggerRef.current = null;
  }, []);

  const formatRegime = (regime: string) => {
    const key = `regime.${regime}`;
    return isTranslationKey(key) ? t(key) : regime.replace(/_/g, ' ');
  };

  return (
    <section
      className="lg:col-span-5 vp-card rounded-2xl p-5 space-y-4"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileCheck2 className="w-4 h-4" style={{ color: 'var(--positive)' }} aria-hidden="true" />
          <h2 className="font-display text-base font-bold">
            {t('wire.officialFilings')} ({data.filingsTotal ?? data.filings.length})
            {(data.filingsTotal ?? data.filings.length) > data.filings.length && (
              <span className="font-mono-num text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                {t('wire.showingCount', { count: data.filings.length })}
              </span>
            )}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => exportFilingsCsv(data.filings)}
          disabled={data.filings.length === 0}
          className="inline-flex items-center gap-1.5 min-h-[24px] min-w-[24px] px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ borderColor: 'var(--border-default)', color: 'var(--ink-primary)', background: 'var(--bg-surface)' }}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          {t('wire.exportCsv')} ({data.filings.length})
        </button>
      </div>

      <div className="space-y-3">
        {loading && data.filings.length === 0 && (
          <div className="space-y-3 animate-pulse" role="status" aria-label={t('wire.loadingFilings')}>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-lg border p-4 space-y-2"
                style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="h-3.5 w-32 rounded" style={{ background: 'var(--bg-surface-hover)' }} />
                <div className="h-4 w-3/4 rounded" style={{ background: 'var(--bg-surface-hover)' }} />
                <div className="h-3 w-full rounded" style={{ background: 'var(--bg-surface-hover)' }} />
              </div>
            ))}
          </div>
        )}
        {!loading && data.filings.length === 0 && <EmptyState message={t('common.empty')} compact />}
        {data.filings.map((f) => (
          <div key={f.id} className="rounded-lg border p-4 space-y-2" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                {formatRegime(f.regime)} · {f.docCode}
              </span>
              <Link
                to={`/stocks/${f.shareClassFigi}`}
                className="inline-flex items-center font-mono-num font-bold hover:underline min-h-[44px] sm:min-h-[24px]"
              >
                {f.primaryTicker} ({f.countryCode})
              </Link>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-bold leading-snug" lang={enLang}>{f.title}</div>
              <button
                type="button"
                onClick={(e) => {
                  previewTriggerRef.current = e.currentTarget;
                  setPreviewFiling(f);
                  setPreviewOpen(true);
                }}
                className="inline-flex items-center gap-1 shrink-0 min-h-[24px] min-w-[24px] px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ borderColor: 'var(--border-default)', color: 'var(--ink-secondary)', background: 'var(--bg-surface)' }}
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
                {t('wire.preview')}
              </button>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }} lang={enLang}>
              {f.aiSummary}
            </p>
            <div className="flex items-center justify-between pt-1">
              <ExternalSourceLink
                href={f.sourceUrl}
                label={t('wire.officialSource')}
                ticker={f.primaryTicker}
                regime={formatRegime(f.regime)}
                docCode={f.docCode}
                className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[24px] text-xs font-medium hover:underline"
              />
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {f.filedAt.slice(0, 10)}
              </span>
            </div>
          </div>
        ))}
      </div>

      {previewFiling && (
        <FilingPreviewModal
          filing={previewFiling}
          open={previewOpen}
          onClose={closePreview}
          onAfterClose={restorePreviewTriggerFocus}
        />
      )}
    </section>
  );
}
