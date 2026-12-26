import { Globe2 } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import type { ExchangeSessionStatus } from '@/shared/timezone';

interface SessionClocksProps {
  sessions: ExchangeSessionStatus[];
}

/**
 * Compact session-clock segment inside the unified Pulse Command Status Bar.
 */
export function SessionClocks({ sessions }: SessionClocksProps) {
  const { t } = useI18n();

  return (
    <section
      className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 min-w-0"
      aria-label={t('pulse.sessions')}
    >
      <span className="inline-flex items-center gap-1.5 shrink-0">
        <Globe2 className="w-3.5 h-3.5" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
        <span className="text-[11px] font-bold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
          {t('pulse.sessionsShort')}
        </span>
      </span>
      {sessions.map((ex) => {
        const isOpen = ex.status === 'OPEN';
        const statusLabel = t(`pulse.sessionStatus.${ex.status}`);
        return (
          <span key={ex.mic} className="inline-flex items-center gap-1.5 whitespace-nowrap" title={`${ex.label} · ${statusLabel}`}>
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: isOpen ? 'var(--positive)' : 'var(--ink-muted)', opacity: isOpen ? 1 : 0.45 }}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
              {ex.city}
            </span>
            <span className="text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
              {ex.label} {ex.localTime}
            </span>
            <span
              className="text-[10px] font-bold tracking-wide"
              style={{ color: isOpen ? 'var(--positive)' : 'var(--ink-muted)' }}
            >
              {statusLabel}
            </span>
          </span>
        );
      })}
    </section>
  );
}
