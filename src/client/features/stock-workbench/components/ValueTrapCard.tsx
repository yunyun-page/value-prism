import { AlertTriangle } from 'lucide-react';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import { useI18n } from '@/client/lib/i18n';
import type { ValueTrapReport } from '@/shared/types';

interface ValueTrapCardProps {
  report: ValueTrapReport | null;
}

/**
 * Value Thesis vs. Value Trap diagnostic module using the same unified AI Indigo
 * framing (`.vp-card-ai` + `.vp-ai-header`) as the Pulse Daily Gemini Brief.
 */
export function ValueTrapCard({ report: valueTrapReport }: ValueTrapCardProps) {
  const { locale, t } = useI18n();
  if (!valueTrapReport) return null;
  const enLang = locale === 'ko' ? 'en' : undefined;

  return (
    <section className="vp-card-ai rounded-2xl overflow-hidden">
      <div className="vp-ai-header px-5 py-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AiProvenanceBadge provenance={valueTrapReport.aiProvenance} />
          <span className="text-[11px] font-mono-num font-medium opacity-85">
            {t('ai.euActArt50')}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-ai)' }}>
              {t('valueTrap.heading')}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span
                className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase"
                style={{
                  background:
                    valueTrapReport.thesisStatus === 'strengthening'
                      ? 'var(--positive-soft)'
                      : valueTrapReport.thesisStatus === 'value_trap_risk'
                        ? 'var(--negative-soft)'
                        : valueTrapReport.thesisStatus === 'watch_caution'
                          ? 'var(--warning-soft)'
                          : 'var(--accent-blue-soft)',
                  color:
                    valueTrapReport.thesisStatus === 'strengthening'
                      ? 'var(--positive-ink)'
                      : valueTrapReport.thesisStatus === 'value_trap_risk'
                        ? 'var(--negative-ink)'
                        : valueTrapReport.thesisStatus === 'watch_caution'
                          ? 'var(--warning-ink)'
                          : 'var(--accent-blue-ink)',
                }}
              >
                {t(`thesis.${valueTrapReport.thesisStatus}`)}
              </span>
              <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                {t('valueTrap.capAlloc')}{' '}
                <strong className="uppercase">{t(`valueTrap.capAlloc.${valueTrapReport.capitalAllocationScore}`)}</strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--positive)' }}>
            {t('valueTrap.bullCase')}
          </div>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }} lang={enLang}>
            {valueTrapReport.bullCaseSummary}
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--negative)' }}>
            {t('valueTrap.bearCase')}
          </div>
          <ul className="list-disc pl-5 text-xs space-y-1 leading-relaxed" style={{ color: 'var(--ink-secondary)' }} lang={enLang}>
            {valueTrapReport.bearCaseAndTrapRisks.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            {t('valueTrap.catalysts12m')}
          </div>
          <div className="flex flex-wrap gap-1.5" lang={enLang}>
            {valueTrapReport.keyCatalystsNext12m.map((cat) => (
              <span
                key={cat}
                className="text-xs px-2.5 py-1 rounded-md border"
                style={{
                  background: 'var(--bg-surface-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {cat}
              </span>
            ))}
          </div>
        </div>

        {valueTrapReport.missingContextFlags.length > 0 && (
          <div
            className="rounded-md border p-3 text-xs space-y-1"
            style={{ background: 'var(--warning-soft)', borderColor: 'var(--warning)', color: 'var(--warning-ink)' }}
          >
            <div className="font-bold inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              {t('valueTrap.missingContext')}
            </div>
            <ul className="list-disc pl-4 space-y-0.5" lang={enLang}>
              {valueTrapReport.missingContextFlags.map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
