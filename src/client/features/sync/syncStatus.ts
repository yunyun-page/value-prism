import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  PauseCircle,
  PowerOff,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { Locale, TranslationKey } from '@/client/lib/i18n';
import type { SyncOverallStatus, SyncSourceStatus } from '@/shared/types';

export interface StatusMeta {
  icon: LucideIcon;
  color: string;
  background: string;
}

export function sourceStatusMeta(status: SyncSourceStatus): StatusMeta {
  switch (status) {
    case 'operational':
      return { icon: CheckCircle2, color: 'var(--positive-ink)', background: 'var(--positive-soft)' };
    case 'fallback':
    case 'stale':
      return { icon: status === 'stale' ? Clock : AlertTriangle, color: 'var(--warning-ink)', background: 'var(--warning-soft)' };
    case 'error':
      return { icon: XCircle, color: 'var(--negative-ink)', background: 'var(--negative-soft)' };
    case 'skipped':
      return { icon: PauseCircle, color: 'var(--ink-muted)', background: 'var(--bg-surface-subtle)' };
    case 'not_configured':
      return { icon: PowerOff, color: 'var(--ink-muted)', background: 'var(--bg-surface-subtle)' };
    case 'not_applicable':
      return { icon: HelpCircle, color: 'var(--ink-muted)', background: 'var(--bg-surface-subtle)' };
    default:
      return { icon: HelpCircle, color: 'var(--ink-muted)', background: 'var(--bg-surface-subtle)' };
  }
}

export function overallStatusMeta(status: SyncOverallStatus): StatusMeta {
  switch (status) {
    case 'operational':
      return { icon: CheckCircle2, color: 'var(--positive-ink)', background: 'var(--positive-soft)' };
    case 'outage':
      return { icon: XCircle, color: 'var(--negative-ink)', background: 'var(--negative-soft)' };
    case 'degraded':
      return { icon: AlertTriangle, color: 'var(--warning-ink)', background: 'var(--warning-soft)' };
    default:
      return { icon: HelpCircle, color: 'var(--ink-muted)', background: 'var(--bg-surface-subtle)' };
  }
}

export function formatAbsolute(iso: string | null, locale: Locale): string | null {
  if (!iso) return null;
  // Date-only evidence (e.g. ECB as-of date) is shown verbatim to avoid timezone shifting.
  if (iso.length === 10) return iso;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatRelative(
  iso: string | null,
  nowMs: number,
  locale: Locale,
  t: (key: TranslationKey) => string,
): string {
  if (!iso) return t('sync.never');
  const ms = Date.parse(iso.length === 10 ? `${iso}T00:00:00.000Z` : iso);
  if (!Number.isFinite(ms)) return t('sync.never');
  const diffSec = Math.floor((nowMs - ms) / 1000);
  if (diffSec < 60) return t('sync.justNow');
  const join = (n: number, key: TranslationKey) => (locale === 'ko' ? `${n}${t(key)}` : `${n} ${t(key)}`);
  if (diffSec < 3600) return join(Math.floor(diffSec / 60), 'sync.agoMin');
  if (diffSec < 172_800) return join(Math.floor(diffSec / 3600), 'sync.agoHours');
  return join(Math.floor(diffSec / 86_400), 'sync.agoDays');
}
