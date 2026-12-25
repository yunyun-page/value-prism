import type { AnchorHTMLAttributes } from 'react';
import { ExternalLink } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

interface ExternalSourceLinkBaseProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> {
  href: string;
  /** Concise visible label (e.g. "Official Source", "reuters.com"). */
  label: string;
  /** Placement of the decorative external-link icon (defaults to 'start'). */
  iconPosition?: 'start' | 'end';
}

export interface ExternalFilingLinkProps extends ExternalSourceLinkBaseProps {
  /** Issuer ticker for screen-reader disambiguation. */
  ticker: string;
  /** Regulatory filing regime (e.g. "SEC EDGAR", "EDINET"). */
  regime: string;
  /** Regulatory filing document code (e.g. "10-K", "8-K"). */
  docCode: string;
  context?: never;
}

export interface ExternalContextLinkProps extends ExternalSourceLinkBaseProps {
  /** Item-specific or reference context appended in sr-only (optional when label is already self-descriptive). */
  context?: string;
  ticker?: never;
  regime?: never;
  docCode?: never;
}

export type ExternalSourceLinkProps = ExternalFilingLinkProps | ExternalContextLinkProps;

/**
 * Formats concise screen-reader context for outbound news links without
 * truncating the ticker symbol when headlines are long.
 */
export function formatNewsSourceContext(
  ticker: string,
  headline: string,
  maxHeadlineLength = 80,
): string {
  const cleanTicker = ticker.trim();
  const cleanHeadline = headline.trim().replace(/\s+/g, ' ');
  const cappedHeadline =
    cleanHeadline.length > maxHeadlineLength
      ? `${cleanHeadline.slice(0, Math.max(1, maxHeadlineLength - 1)).trimEnd()}…`
      : cleanHeadline;

  if (cleanTicker && cappedHeadline) {
    return `${cleanTicker}: ${cappedHeadline}`;
  }
  return cleanTicker || cappedHeadline;
}

/**
 * Outbound link primitive that keeps the concise visible label in the first
 * `<span>` for visual and voice-control users (WCAG 2.2 SC 2.5.3 Label in Name)
 * while appending `sr-only` filing or item context (SC 2.4.4 Link Purpose) and
 * a localized new-tab notice when `target="_blank"` (Advisory Technique G201).
 */
export function ExternalSourceLink({
  href,
  label,
  ticker,
  regime,
  docCode,
  context,
  iconPosition = 'start',
  target = '_blank',
  rel = 'noopener noreferrer',
  className,
  style,
  ...rest
}: ExternalSourceLinkProps) {
  const { t } = useI18n();
  const srContext =
    ticker !== undefined && regime !== undefined && docCode !== undefined
      ? `${ticker} (${regime.replace(/_/g, ' ')} ${docCode})`
      : context?.trim() || '';
  const opensInNewTab = target === '_blank';

  return (
    <a
      href={href}
      target={target}
      rel={rel}
      className={className ?? 'inline-flex items-center gap-1 text-xs font-medium hover:underline'}
      style={style ?? { color: 'var(--accent-blue)' }}
      {...rest}
    >
      {iconPosition === 'start' && <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
      {srContext && <span className="sr-only">{` — ${srContext}`}</span>}
      {opensInNewTab && <span className="sr-only">{` (${t('common.opensInNewTab')})`}</span>}
      {iconPosition === 'end' && <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />}
    </a>
  );
}
