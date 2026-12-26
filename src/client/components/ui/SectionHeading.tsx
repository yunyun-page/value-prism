import type { HTMLAttributes } from 'react';

export type SectionHeadingLevel = 'h2' | 'h3' | 'h4';
export type SectionHeadingVariant = 'eyebrow' | 'subsection' | 'mono' | 'cardBar';

const VARIANT_CLASSES: Record<SectionHeadingVariant, string> = {
  eyebrow: 'text-[11px] font-bold uppercase tracking-wider',
  subsection: 'text-xs font-bold uppercase tracking-wider',
  mono: 'font-mono-num font-bold text-sm',
  cardBar: 'flex items-center gap-1.5 px-4 py-2.5 border-b text-[11px] font-bold uppercase tracking-wider',
};

export interface SectionHeadingProps extends HTMLAttributes<HTMLHeadingElement> {
  as: SectionHeadingLevel;
  variant?: SectionHeadingVariant;
}

/**
 * Semantic section/subsection heading primitive (WCAG 2.2 SC 1.3.1 / G115 / H101).
 * Requires an explicit heading level (`h2`–`h4`) while preserving compact dashboard
 * typography variants without altering visual layout.
 */
export function SectionHeading({
  as: Tag,
  variant,
  className,
  children,
  ...rest
}: SectionHeadingProps) {
  const variantClass = variant ? VARIANT_CLASSES[variant] : undefined;
  const combinedClassName = [variantClass, className].filter(Boolean).join(' ') || undefined;

  return (
    <Tag className={combinedClassName} {...rest}>
      {children}
    </Tag>
  );
}
