import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { ExternalSourceLink } from '@/client/components/ExternalSourceLink';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { RegulatoryFiling } from '@/shared/types';

interface RecentFilingsProps {
  filings: RegulatoryFiling[];
}

export function RecentFilings({ filings }: RecentFilingsProps) {
  const { locale, t } = useI18n();
  const enLang = locale === 'ko' ? 'en' : undefined;
  const formatRegime = (regime: string) => {
    const key = `regime.${regime}`;
    return isTranslationKey(key) ? t(key) : regime.replace(/_/g, ' ');
  };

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
          <span className="sr-only"> {t('pulse.primaryFilings')}</span>
        </Link>
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">
        {filings.length === 0 && (
          <div className="px-4 py-6">
            <EmptyState message={t('common.empty')} compact />
          </div>
        )}
        {filings.map((f) => (
          <div key={f.id} className="px-4 py-3 space-y-1.5 vp-row-hover transition-colors">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                {formatRegime(f.regime)} · {f.docCode}
              </span>
              <Link
                to={`/stocks/${f.shareClassFigi}`}
                className="inline-flex items-center min-h-[44px] sm:min-h-[24px] font-mono-num font-bold hover:underline"
                style={{ color: 'var(--ink-primary)' }}
              >
                {f.primaryTicker}
              </Link>
            </div>
            <div className="text-[13px] font-semibold leading-snug" style={{ color: 'var(--ink-primary)' }} lang={enLang}>
              {f.title}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }} lang={enLang}>
              {f.aiSummary}
            </p>
            <ExternalSourceLink
              href={f.sourceUrl}
              label={t('wire.officialSource')}
              ticker={f.primaryTicker}
              regime={f.regime.replace(/_/g, ' ')}
              docCode={f.docCode}
              className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[24px] text-xs font-medium hover:underline"
            />
          </div>
        ))}
      </div>
    </section>
  );
}
