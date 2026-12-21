import { useId, useState } from 'react';
import { Sparkles, ExternalLink, ShieldCheck } from 'lucide-react';
import type { AiProvenance } from '@/shared/types';
import { PUBLISHER_EXCLUSION_DISCLAIMER } from '@/shared/compliance';
import { useI18n } from '@/client/lib/i18n';

interface AiProvenanceBadgeProps {
  provenance: AiProvenance;
}

export function AiProvenanceBadge({ provenance }: AiProvenanceBadgeProps) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  const descId = useId();
  const utcLabel = provenance.generatedAt.replace('T', ' ').slice(0, 16) + ' UTC';

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors border"
        style={{
          background: 'var(--accent-ai-soft)',
          color: 'var(--accent-ai)',
          borderColor: 'var(--accent-ai-border)',
        }}
        aria-expanded={open}
        aria-describedby={descId}
      >
        <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>AI-Generated</span>
        <span className="opacity-60" aria-hidden="true">
          ·
        </span>
        <span className="font-mono-num">{provenance.modelId}</span>
      </button>
      <span id={descId} className="sr-only">
        {t('ai.provenanceDesc')}
      </span>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl p-4 border z-50 text-left"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-default)',
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-ai)' }}>
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              EU AI Act Art. 50 Provenance
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs px-1.5 py-0.5 rounded cursor-pointer"
              style={{ color: 'var(--ink-muted)' }}
            >
              Close
            </button>
          </div>
          <div className="text-xs space-y-1.5 mb-3" style={{ color: 'var(--ink-secondary)' }}>
            <div>
              Model: <span className="font-mono-num font-semibold">{provenance.modelId}</span>
            </div>
            <div>
              Generated: <span className="font-mono-num">{utcLabel}</span>
            </div>
          </div>
          {provenance.sourceUrls.length > 0 && (
            <div className="mb-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--ink-muted)' }}>
                Primary Sources
              </div>
              <ul className="space-y-1">
                {provenance.sourceUrls.slice(0, 4).map((url) => (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs hover:underline break-all"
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
            {PUBLISHER_EXCLUSION_DISCLAIMER}
          </p>
        </div>
      )}
    </div>
  );
}
