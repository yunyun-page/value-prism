import { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import { SectionHeading } from '@/client/components/ui/SectionHeading';
import type { ValueTrapReport } from '@/shared/types';

interface ValueTrapCardProps {
  report: ValueTrapReport | null;
}

/**
 * Value Thesis vs. Value Trap diagnostic module using the same unified AI Indigo
 * framing (`.vp-card-ai` + `.vp-ai-header`) as the Pulse Daily Gemini Brief.
 */
export function ValueTrapCard({ report: valueTrapReport }: ValueTrapCardProps) {
  const headingId = useId();
  if (!valueTrapReport) return null;

  return (
    <section aria-labelledby={headingId} className="vp-card-ai rounded-2xl overflow-hidden">
      <div className="vp-ai-header px-5 py-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AiProvenanceBadge provenance={valueTrapReport.aiProvenance} />
          <span className="text-[11px] font-mono-num font-medium opacity-85">
            EU AI Act Art. 50
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <SectionHeading
              as="h2"
              id={headingId}
              variant="eyebrow"
              style={{ color: 'var(--accent-ai)' }}
            >
              Value Thesis vs. Value Trap
            </SectionHeading>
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
                {valueTrapReport.thesisStatus.replace('_', ' ')}
              </span>
              <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Cap Alloc: <strong className="uppercase">{valueTrapReport.capitalAllocationScore}</strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="space-y-1">
          <SectionHeading as="h3" variant="eyebrow" style={{ color: 'var(--positive)' }}>
            Bull Case & Value Drivers
          </SectionHeading>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {valueTrapReport.bullCaseSummary}
          </p>
        </div>

        <div className="space-y-1.5">
          <SectionHeading as="h3" variant="eyebrow" style={{ color: 'var(--negative)' }}>
            Bear Case & Value-Trap Risks
          </SectionHeading>
          <ul className="list-disc pl-5 text-xs space-y-1 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {valueTrapReport.bearCaseAndTrapRisks.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-1.5">
          <SectionHeading as="h3" variant="eyebrow" style={{ color: 'var(--ink-muted)' }}>
            12-Month Catalysts
          </SectionHeading>
          <div className="flex flex-wrap gap-1.5">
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
            <SectionHeading as="h3" className="font-bold inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              Explicit Missing Context Flags (Anti-Hallucination)
            </SectionHeading>
            <ul className="list-disc pl-4 space-y-0.5">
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
