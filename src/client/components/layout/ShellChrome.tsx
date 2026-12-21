import { useId, type RefObject } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Search, Sun, Moon, UserCheck, type LucideIcon } from 'lucide-react';
import type { ThemeMode } from '@/client/lib/theme';
import { useI18n } from '@/client/lib/i18n';
import { AnchorRibbon } from './AnchorRibbon';

/**
 * Global header chrome: Option B single-row sticky navigation bar on desktop
 * (`lg+`, 56px) with a responsive horizontal-scroll menu row on tablet/mobile.
 * No backdrop blur, no gradients, uniform nav font weight so neighbours never shift.
 */

export interface ShellNavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly end: boolean;
}

export interface ShellChromeState {
  readonly theme: ThemeMode;
  readonly locale: string;
  readonly navItems: readonly ShellNavItem[];
  readonly onOpenSearch: () => void;
  readonly searchTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onCycleTier: () => void;
  readonly searchLabel: string;
  readonly tierLabel: string;
  readonly tierActive: boolean;
  readonly onToggleLocale: () => void;
  readonly onToggleTheme: () => void;
}

/** Faceted prism brand mark, blue facets. */
export function PrismMarkBlue({
  className,
  attrSize = 32,
}: {
  readonly className: string;
  readonly attrSize?: number;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      width={attrSize}
      height={attrSize}
      className={className}
    >
      <path d="M16 3L28 14L16 29L4 14L16 3Z" fill="#1E3A8A" />
      <path d="M16 3L28 14H16V3Z" fill="#60A5FA" />
      <path d="M16 3L4 14H16V3Z" fill="#3B82F6" />
      <path d="M16 14H28L16 29V14Z" fill="#2563EB" />
      <path d="M16 14H4L16 29V14Z" fill="#1D4ED8" />
    </svg>
  );
}

/** Faceted prism brand mark, monochrome zinc facets. */
export function PrismMarkMono({
  className,
  onDark = false,
}: {
  readonly className: string;
  readonly onDark?: boolean;
}) {
  const fills = onDark
    ? ['#52525B', '#E4E4E7', '#A1A1AA', '#71717A', '#3F3F46']
    : ['#18181B', '#71717A', '#52525B', '#3F3F46', '#27272A'];
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <path d="M16 3L28 14L16 29L4 14L16 3Z" fill={fills[0]} />
      <path d="M16 3L28 14H16V3Z" fill={fills[1]} />
      <path d="M16 3L4 14H16V3Z" fill={fills[2]} />
      <path d="M16 14H28L16 29V14Z" fill={fills[3]} />
      <path d="M16 14H4L16 29V14Z" fill={fills[4]} />
    </svg>
  );
}

/** Yunyun hub mark <img> (theme-switched). */
export function HubMark({
  className,
  theme,
  attrSize = 24,
}: {
  readonly className: string;
  readonly theme: ThemeMode;
  readonly attrSize?: number;
}) {
  return (
    <img
      src={
        theme === 'dark' ? 'https://yunyun.page/logo-mark.svg' : 'https://yunyun.page/favicon.svg'
      }
      alt=""
      width={attrSize}
      height={attrSize}
      draggable={false}
      className={className}
    />
  );
}

/** Dual-logo lockup leading the global header. */
export function BrandLockup({ theme }: { readonly theme: ThemeMode }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0 select-none [-webkit-user-drag:none]">
      <a
        href="https://yunyun.page"
        draggable={false}
        className="inline-flex items-center shrink-0 select-none [-webkit-user-drag:none] opacity-[0.78] hover:opacity-100 focus-visible:opacity-100 transition-opacity"
      >
        <HubMark
          theme={theme}
          attrSize={32}
          className="block w-7 h-7 sm:w-8 sm:h-8 select-none [-webkit-user-drag:none]"
        />
        <span className="sr-only">{t('shell.hubLink')}</span>
      </a>
      <span
        aria-hidden="true"
        className="h-4 sm:h-[18px] shrink-0 select-none"
        style={{ width: '1px', background: 'currentColor', opacity: 0.2 }}
      />
      <Link
        to="/"
        draggable={false}
        className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 select-none [-webkit-user-drag:none]"
      >
        <PrismMarkBlue className="block w-7 h-7 sm:w-8 sm:h-8 shrink-0 select-none [-webkit-user-drag:none]" />
        <span
          className="text-[15px] sm:text-[17px] font-bold tracking-tight whitespace-nowrap"
          style={{ color: 'var(--ink-primary)' }}
        >
          Value Prism
        </span>
      </Link>
    </div>
  );
}

export interface HeaderUtilitiesProps {
  readonly chrome: ShellChromeState;
}

/** Global header utilities: compact h-8 search pill, tier pill, locale and theme toggles. */
export function HeaderUtilities({ chrome }: HeaderUtilitiesProps) {
  const { t } = useI18n();
  const searchDescId = useId();
  const localeDescId = useId();
  const {
    theme,
    locale,
    onOpenSearch,
    searchTriggerRef,
    onCycleTier,
    searchLabel,
    tierLabel,
    tierActive,
    onToggleLocale,
    onToggleTheme,
  } = chrome;
  const boxStyle = {
    background: 'var(--bg-surface)',
    borderColor: 'var(--border-default)',
    color: 'var(--ink-secondary)',
  } as const;
  const tierTitle = 'Cycle demo session tier: Guest → Free (5/day) → Pro (50/day)';

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
      <button
        ref={searchTriggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-describedby={searchDescId}
        aria-keyshortcuts="Control+K Meta+K"
        onClick={onOpenSearch}
        className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors hover:bg-[var(--bg-surface-hover)]"
        style={{
          background: 'var(--bg-surface-subtle)',
          borderColor: 'var(--border-default)',
          color: 'var(--ink-secondary)',
        }}
      >
        <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only sm:inline sm:whitespace-nowrap">{searchLabel}</span>
        <kbd
          className="hidden xl:inline px-1.5 py-0.5 text-[11px] font-mono-num rounded border whitespace-nowrap leading-none"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-default)',
            color: 'var(--ink-muted)',
          }}
        >
          Ctrl K
        </kbd>
      </button>
      <span id={searchDescId} className="sr-only">
        {t('shell.searchDesc')}
      </span>
      <button
        type="button"
        onClick={onCycleTier}
        className="inline-flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors hover:bg-[var(--bg-surface-subtle)]"
        style={{
          ...boxStyle,
          color: tierActive ? 'var(--accent-blue)' : 'var(--ink-secondary)',
          borderColor: tierActive ? 'var(--accent-blue-border)' : 'var(--border-default)',
          background: tierActive ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
        }}
        title={tierTitle}
      >
        <UserCheck className="hidden sm:inline w-3.5 h-3.5" aria-hidden="true" />
        <span>{tierLabel}</span>
      </button>
      <button
        type="button"
        onClick={onToggleLocale}
        aria-describedby={localeDescId}
        className="inline-flex items-center justify-center h-8 px-2 sm:px-2.5 rounded-md border text-xs font-mono-num font-semibold cursor-pointer transition-colors hover:bg-[var(--bg-surface-subtle)]"
        style={boxStyle}
      >
        <span>{locale === 'en' ? 'EN' : 'KO'}</span>
      </button>
      <span id={localeDescId} className="sr-only">
        {t('shell.localeToggleDesc')}
      </span>
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
        className="inline-flex items-center justify-center w-8 h-8 rounded-md border cursor-pointer transition-colors hover:bg-[var(--bg-surface-subtle)]"
        style={boxStyle}
      >
        {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
      </button>
    </div>
  );
}

const navLinkClassName =
  'inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md border text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--bg-surface-subtle)]';

const getNavLinkStyle = ({ isActive }: { isActive: boolean }) =>
  isActive
    ? {
        background: 'var(--accent-blue-soft)',
        color: 'var(--accent-blue-ink)',
        borderColor: 'var(--accent-blue-border)',
      }
    : {
        color: 'var(--ink-secondary)',
        borderColor: 'transparent',
      };

export interface TopNavProps {
  readonly chrome: ShellChromeState;
}

/**
 * Secondary horizontal-scroll navigation row shown below the header bar on
 * viewports smaller than `lg` (tablet/mobile). Desktop (`lg+`) renders the
 * same links inline inside the single 56px GlobalHeader row.
 */
export function TopNav({ chrome }: TopNavProps) {
  return (
    <nav
      aria-label="Main navigation"
      className="lg:hidden border-t"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="max-w-[1560px] mx-auto px-3 sm:px-6 h-10 flex items-center gap-1 overflow-x-auto overflow-y-hidden scrollbar-none">
        {chrome.navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            className={navLinkClassName}
            style={getNavLinkStyle}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export interface GlobalHeaderProps {
  readonly chrome: ShellChromeState;
}

/**
 * Unified sticky global header (Option B Precision Research Workstation):
 * - Desktop (`lg+`): single 56px row (lockup + inline nav + utilities).
 * - Tablet/Mobile (`<lg`): 56px lockup/utilities row + 40px scrollable nav row.
 */
export function GlobalHeader({ chrome }: GlobalHeaderProps) {
  return (
    <header
      className="sticky top-0 z-40 border-b"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
    >
      <div className="max-w-[1560px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-4 xl:gap-6 min-w-0">
          <BrandLockup theme={chrome.theme} />
          <nav
            aria-label="Main navigation"
            className="hidden lg:flex items-center gap-1 min-w-0"
          >
            {chrome.navItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={label}
                className={navLinkClassName}
                style={getNavLinkStyle}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
        <HeaderUtilities chrome={chrome} />
      </div>
      <TopNav chrome={chrome} />
    </header>
  );
}

export interface RibbonStripProps {
  readonly variant?: 'inline' | 'inline-compact' | 'inline-xs';
  readonly xlOnly?: boolean;
}

/** Anchor-ETF ribbon strip directly under the global header (unified 36px height). */
export function RibbonStrip({ xlOnly = false }: RibbonStripProps) {
  return (
    <div className={xlOnly ? 'hidden xl:block' : ''}>
      <AnchorRibbon variant="standalone" />
    </div>
  );
}
