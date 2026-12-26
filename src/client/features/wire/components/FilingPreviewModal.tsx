import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { ExternalSourceLink } from '@/client/components/ExternalSourceLink';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import type { RegulatoryFiling } from '@/shared/types';

interface FilingPreviewModalProps {
  filing: RegulatoryFiling;
  onClose: () => void;
}

/**
 * Track B4: accessible filing hit-preview dialog (Escape/backdrop close, labelled
 * dialog, focus restoration) showing the full title, AI summary, provenance link,
 * and the official outbound source.
 */
export function FilingPreviewModal({ filing, onClose }: FilingPreviewModalProps) {
  const { locale, t } = useI18n();
  const enLang = locale === 'ko' ? 'en' : undefined;
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const formatRegime = (regime: string) => {
    const key = `regime.${regime}`;
    return isTranslationKey(key) ? t(key) : regime.replace(/_/g, ' ');
  };

  useEffect(() => {
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(15, 23, 42, 0.55)' }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl border p-5 space-y-4"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
          boxShadow: 'var(--shadow-elevated)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
              {formatRegime(filing.regime)} · {filing.docCode} · {filing.primaryTicker} ({filing.countryCode})
            </div>
            <h2 id={titleId} className="font-display text-base font-bold leading-snug" lang={enLang}>
              {t('wire.filingPreviewTitle')}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[24px] min-w-[24px] p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--ink-muted)' }}
            aria-label={t('wire.closePreview')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-1">
          <div className="text-sm font-bold leading-snug" lang={enLang}>
            {filing.title}
          </div>
          <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            {t('wire.filedDate')}: <span className="font-mono-num">{filing.filedAt.slice(0, 10)}</span>
          </div>
        </div>

        <div className="space-y-1">
          <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            {t('wire.aiSummary')}
          </h3>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }} lang={enLang}>
            {filing.aiSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <ExternalSourceLink
            href={filing.sourceUrl}
            label={t('wire.previewSource')}
            ticker={filing.primaryTicker}
            regime={formatRegime(filing.regime)}
            docCode={filing.docCode}
            className="inline-flex items-center gap-1 min-h-[24px] min-w-[24px] py-1 text-xs font-medium hover:underline"
            style={{ color: 'var(--accent-blue)' }}
          />
          <span className="text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }} lang={enLang}>
            {filing.aiProvenance.modelId}
          </span>
        </div>
      </div>
    </div>
  );
}
