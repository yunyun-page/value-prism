import { useEffect, useId, useRef, useState, type FocusEvent } from 'react';
import { Sparkles, ExternalLink, ShieldCheck } from 'lucide-react';
import type { AiProvenance } from '@/shared/types';
import { useI18n } from '@/client/lib/i18n';

interface AiProvenanceBadgeProps {
  provenance: AiProvenance;
}

export function AiProvenanceBadge({ provenance }: AiProvenanceBadgeProps) {
  const [open, setOpen] = useState(false);
  const { locale, t } = useI18n();
  const enLang = locale === 'ko' ? 'en' : undefined;
  const panelId = useId();
  const descId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const utcLabel = provenance.generatedAt.replace('T', ' ').slice(0, 16) + ' UTC';

  const closeAndRestoreFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);

  const handleContainerBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!open) return;
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && !containerRef.current?.contains(nextTarget)) {
      setOpen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative inline-block"
      onBlur={handleContainerBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors border"
        style={{
          background: 'var(--accent-ai-soft)',
          color: 'var(--accent-ai)',
          borderColor: 'var(--accent-ai-border)',
        }}
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={descId}
      >
        <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t('ai.generated')}</span>
        <span className="opacity-60" aria-hidden="true">
          ·
        </span>
        <span className="font-mono-num" lang={enLang}>{provenance.modelId}</span>
      </button>
      <span id={descId} className="sr-only">
        {t('ai.provenanceDesc')}
      </span>

      {open && (
        <div
          id={panelId}
          className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl p-4 border z-50 text-left"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--accent-ai-border)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-ai)' }}>
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {t('ai.euProvenanceTitle')}
            </span>
            <button
              type="button"
              onClick={closeAndRestoreFocus}
              className="inline-flex items-center justify-center min-h-[24px] min-w-[24px] px-2 py-1 text-xs rounded cursor-pointer"
              style={{ color: 'var(--ink-muted)' }}
            >
              {t('ai.close')}
            </button>
          </div>
          <div className="text-xs space-y-1.5 mb-3" style={{ color: 'var(--ink-secondary)' }}>
            <div>
              {t('ai.model')}{' '}
              <span className="font-mono-num font-semibold" lang={enLang}>
                {provenance.modelId}
              </span>
            </div>
            <div>
              {t('ai.generatedAt')} <span className="font-mono-num">{utcLabel}</span>
            </div>
          </div>
          {provenance.sourceUrls.length > 0 && (
            <div className="mb-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--ink-muted)' }}>
                {t('ai.primarySources')}
              </div>
              <ul className="space-y-1">
                {provenance.sourceUrls.slice(0, 4).map((url) => (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 min-h-[24px] min-w-[24px] py-0.5 text-xs hover:underline break-all"
                      style={{ color: 'var(--accent-blue)' }}
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{url.replace(/^https?:\/\//, '').slice(0, 44)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[11px] leading-relaxed pt-2 border-t" style={{ color: 'var(--ink-muted)', borderColor: 'var(--border-subtle)' }}>
            {t('compliance.publisherDisclaimer')}
          </p>
        </div>
      )}
    </div>
  );
}
