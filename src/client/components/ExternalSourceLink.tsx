import type { AnchorHTMLAttributes } from 'react';
import { ExternalLink } from 'lucide-react';

export interface ExternalSourceLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> {
  href: string;
  /** Concise visible label (e.g. "Official Source"). */
  label: string;
  /** Issuer ticker for screen-reader disambiguation. */
  ticker: string;
  /** Regulatory filing regime (e.g. "SEC EDGAR", "EDINET"). */
  regime: string;
  /** Regulatory filing document code (e.g. "10-K", "8-K"). */
  docCode: string;
}

/**
 * Outbound filing link that keeps the concise visible label for visual and
 * voice-control users while appending `sr-only` issuer, regime, and document
 * code context for WCAG 2.2 SC 2.4.4 Link Purpose (In Context).
 */
export function ExternalSourceLink({
  href,
  label,
  ticker,
  regime,
  docCode,
  target = '_blank',
  rel = 'noopener noreferrer',
  className,
  style,
  ...rest
}: ExternalSourceLinkProps) {
  const normalizedRegime = regime.replace(/_/g, ' ');
  return (
    <a
      href={href}
      target={target}
      rel={rel}
      className={className ?? 'inline-flex items-center gap-1 text-xs font-medium hover:underline'}
      style={style ?? { color: 'var(--accent-blue)' }}
      {...rest}
    >
      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
      <span className="sr-only">{` — ${ticker} (${normalizedRegime} ${docCode})`}</span>
    </a>
  );
}
