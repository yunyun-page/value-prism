import { Link } from 'react-router-dom';
import { ExternalLink, FileText } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { RegulatoryFiling } from '@/shared/types';

interface RecentFilingsProps {
  filings: RegulatoryFiling[];
}

export function RecentFilings({ filings }: RecentFilingsProps) {
  const { t } = useI18n();

  return (
    <section className="lg:col-span-4 vp-card rounded-2xl overflow-hidden">
      <div
        className="vp-halftone-cyan flex items-center justify-between px-5 py-3.5 border-b"
        style={{ borderColor: 'var(--border-default)' }}
      >
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-0.5" style={{ color: 'var(--accent-blue)' }}>
            {t('pulse.filingsEyebrow')}
          </div>
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
              {t('pulse.primaryFilings')}
            </h2>
          </div>
        </div>
        <Link to="/wire" className="text-xs font-semibold hover:underline" style={{ color: 'var(--accent-blue-ink)' }}>
          {t('pulse.viewAll')}
        </Link>
      </div>

      <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
        {filings.length === 0 && (
          <div className="px-4 py-6">
            <EmptyState message={t('common.empty')} compact />
          </div>
        )}
        {filings.map((f) => (
          <div key={f.id} className="px-4 py-3 space-y-1.5 vp-row-hover transition-colors">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                {f.regime.replace('_', ' ')} · {f.docCode}
              </span>
              <Link
                to={`/stocks/${f.shareClassFigi}`}
                className="font-mono-num font-bold hover:underline"
                style={{ color: 'var(--ink-primary)' }}
              >
                {f.primaryTicker}
              </Link>
            </div>
            <div className="text-[13px] font-semibold leading-snug" style={{ color: 'var(--ink-primary)' }}>
              {f.title}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              {f.aiSummary}
            </p>
            <a
              href={f.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
              style={{ color: 'var(--accent-blue)' }}
            >
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
              {t('wire.officialSource')}
            </a>
          </div>
        ))}
      </div>
    </section>
  );
}
