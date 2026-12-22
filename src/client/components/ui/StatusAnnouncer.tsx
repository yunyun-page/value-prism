import type { ReactNode } from 'react';

export interface StatusAnnouncerProps {
  children?: ReactNode;
  message?: string;
  visuallyHidden?: boolean;
  className?: string;
  as?: 'div' | 'span' | 'p';
}

export function StatusAnnouncer({
  children,
  message,
  visuallyHidden = false,
  className,
  as = 'div',
}: StatusAnnouncerProps) {
  const Component = as;
  const combinedClassName = visuallyHidden
    ? ['sr-only', className].filter(Boolean).join(' ')
    : className;

  return (
    <Component
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={combinedClassName || undefined}
    >
      {children ?? message ?? ''}
    </Component>
  );
}
