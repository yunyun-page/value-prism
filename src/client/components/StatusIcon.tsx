import type { ComponentType } from 'react';
import type { LucideProps } from 'lucide-react';

export interface StatusIconProps extends Omit<LucideProps, 'aria-label' | 'aria-hidden' | 'role'> {
  icon: ComponentType<LucideProps>;
  /** Required accessible name announced by screen readers for this semantic icon. */
  label: string;
}

/**
 * Semantic wrapper around `lucide-react` icons that exposes `role="img"` and
 * `aria-label` per WCAG 2.2 SC 1.3.1 (technique ARIA24).
 */
export function StatusIcon({ icon: Icon, label, ...props }: StatusIconProps) {
  return <Icon {...props} role="img" aria-label={label} />;
}
