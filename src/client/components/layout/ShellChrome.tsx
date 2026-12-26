import { useId, useRef, type RefObject } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Search, Sun, Moon, UserCheck, Menu, X, type LucideIcon } from 'lucide-react';
import type { ThemeMode } from '@/client/lib/theme';
import { useI18n } from '@/client/lib/i18n';
import { useStickyScrollPadding } from '@/client/lib/useStickyScrollPadding';
import { AnchorRibbon } from './AnchorRibbon';
import { ModalDialog } from './ModalDialog';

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
  readonly onOpenMenu: () => void;
  readonly mobileNavOpen: boolean;
}

/** Value Prism refracted-ray brand mark (emerald, blue, and theme ink). */
export function PrismMarkBlue({
  className,
  attrSize = 32,
}: {
  readonly className: string;
  readonly attrSize?: number;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      width={attrSize}
      height={attrSize}
      className={className}
    >
      <line x1="6.5" y1="24.5" x2="17.2" y2="7.5" stroke="#10B981" strokeWidth="4.4" strokeLinecap="round" />
      <line x1="6.5" y1="24.5" x2="23.8" y2="14.9" stroke="#2563EB" strokeWidth="4.4" strokeLinecap="round" />
      <line x1="6.5" y1="24.5" x2="25.5" y2="24.5" stroke="currentColor" strokeWidth="4.4" strokeLinecap="round" />
    </svg>
  );
}

/** Value Prism refracted-ray brand mark, monochrome zinc strokes. */
export function PrismMarkMono({
  className,
  onDark = false,
}: {
  readonly className: string;
  readonly onDark?: boolean;
}) {
  const strokes = onDark ? ['#A1A1AA', '#D4D4D8', '#F4F4F5'] : ['#52525B', '#3F3F46', '#18181B'];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <line x1="6.5" y1="24.5" x2="17.2" y2="7.5" stroke={strokes[0]} strokeWidth="4.4" strokeLinecap="round" />
      <line x1="6.5" y1="24.5" x2="23.8" y2="14.9" stroke={strokes[1]} strokeWidth="4.4" strokeLinecap="round" />
      <line x1="6.5" y1="24.5" x2="25.5" y2="24.5" stroke={strokes[2]} strokeWidth="4.4" strokeLinecap="round" />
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
        className="hidden sm:inline-flex items-center shrink-0 select-none [-webkit-user-drag:none] opacity-[0.78] hover:opacity-100 focus-visible:opacity-100 transition-opacity"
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
        className="hidden sm:block h-4 sm:h-[18px] shrink-0 select-none"
        style={{ width: '1px', background: 'currentColor', opacity: 0.2 }}
      />
      <Link
        to="/"
        draggable={false}
        className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 select-none [-webkit-user-drag:none]"
      >
        <PrismMarkBlue
          className={`block w-7 h-7 sm:w-8 sm:h-8 shrink-0 select-none [-webkit-user-drag:none] ${
            theme === 'dark' ? 'text-slate-50' : 'text-slate-900'
          }`}
        />
        <span
          className="font-display text-[15px] sm:text-[17px] font-extrabold tracking-tight whitespace-nowrap"
          style={{ color: 'var(--accent-blue-ink)' }}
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
    onOpenMenu,
    mobileNavOpen,
  } = chrome;
  const boxStyle = {
    background: 'var(--bg-surface)',
    borderColor: 'var(--border-default)',
    color: 'var(--ink-secondary)',
  } as const;
  const tierTitle = t('shell.tierTitle');

  return (
    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label={t('shell.openMenu')}
        aria-haspopup="dialog"
        aria-expanded={mobileNavOpen}
        aria-controls="vp-mobile-nav-drawer"
        className="lg:hidden inline-flex items-center justify-center w-[44px] h-[44px] rounded-full border cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
        style={{ ...boxStyle, background: 'var(--bg-surface-subtle)' }}
      >
        <Menu className="w-4 h-4" aria-hidden="true" />
      </button>
      <button
        ref={searchTriggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-describedby={searchDescId}
        aria-keyshortcuts="Control+K Meta+K"
        onClick={onOpenSearch}
        className="inline-flex items-center gap-1.5 h-[44px] min-w-[44px] px-2.5 sm:h-9 sm:min-w-0 sm:px-3.5 rounded-full border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors hover:border-[var(--brand-cyan)]"
        style={{
          background: 'var(--bg-surface-subtle)',
          borderColor: 'var(--border-default)',
          color: 'var(--ink-secondary)',
        }}
      >
        <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
        <span className="sr-only sm:not-sr-only sm:inline sm:whitespace-nowrap">{searchLabel}</span>
        <kbd
          className="hidden xl:inline px-1.5 py-0.5 text-[11px] font-mono-num rounded-full border whitespace-nowrap leading-none"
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
        className="hidden sm:inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2.5 sm:px-3.5 rounded-full border text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors hover:border-[var(--brand-cyan)]"
        style={{
          ...boxStyle,
          color: tierActive ? 'var(--accent-blue-ink)' : 'var(--ink-secondary)',
          borderColor: tierActive ? 'var(--accent-blue-border)' : 'var(--border-default)',
          background: tierActive ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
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
        className="hidden sm:inline-flex items-center justify-center h-9 px-2.5 sm:px-3 rounded-full border text-xs font-mono-num font-semibold cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
        style={{ ...boxStyle, background: 'var(--bg-surface-subtle)' }}
      >
        <span>{locale === 'en' ? 'EN' : 'KO'}</span>
      </button>
      <span id={localeDescId} className="sr-only">
        {t('shell.localeToggleDesc')}
      </span>
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={t(theme === 'light' ? 'shell.switchToDark' : 'shell.switchToLight')}
        className="inline-flex items-center justify-center w-[44px] h-[44px] sm:w-9 sm:h-9 rounded-full border cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
        style={{ ...boxStyle, background: 'var(--bg-surface-subtle)' }}
      >
        {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
      </button>
    </div>
  );
}

const navLinkClassName =
  'inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full border text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors';

const getNavLinkStyle = ({ isActive }: { isActive: boolean }) =>
  isActive
    ? {
        background: 'var(--brand-cobalt)',
        color: '#FFFFFF',
        borderColor: 'var(--brand-cobalt)',
      }
    : {
        color: 'var(--ink-secondary)',
        borderColor: 'transparent',
      };

export interface MobileNavDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly chrome: ShellChromeState;
}

/**
 * Mobile/tablet navigation drawer (shown below `lg` where the inline desktop
 * nav is hidden). Built on the native `<dialog>` ModalDialog for focus trapping,
 * Escape dismissal, and background inertness. All links and utility actions
 * meet the 44px touch-target minimum.
 */
export function MobileNavDrawer({ open, onClose, chrome }: MobileNavDrawerProps) {
  const { t } = useI18n();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const { locale, onToggleLocale, onCycleTier, tierLabel, tierActive } = chrome;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel={t('shell.mainNav')}
      initialFocusRef={closeButtonRef}
      className="vp-mobile-nav-drawer"
      panelClassName="h-full flex flex-col"
    >
      <div
        id="vp-mobile-nav-drawer"
        className="h-full flex flex-col"
        style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }}
      >
        <div
          className="flex items-center justify-between px-4 h-16 border-b shrink-0"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <span className="font-display text-base font-bold">{t('shell.menuTitle')}</span>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={t('shell.closeMenu')}
            className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full border cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
            style={{
              background: 'var(--bg-surface-subtle)',
              borderColor: 'var(--border-default)',
              color: 'var(--ink-secondary)',
            }}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <nav aria-label={t('shell.mainNav')} className="flex-1 overflow-y-auto p-3 space-y-1">
          {chrome.navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className="flex items-center gap-3 min-h-[44px] px-3 rounded-lg border text-sm font-medium transition-colors"
              style={({ isActive }) =>
                isActive
                  ? {
                      background: 'var(--brand-cobalt)',
                      color: '#FFFFFF',
                      borderColor: 'var(--brand-cobalt)',
                    }
                  : {
                      color: 'var(--ink-secondary)',
                      borderColor: 'transparent',
                    }
              }
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div
          className="border-t p-3 flex flex-col gap-2 shrink-0"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <button
            type="button"
            onClick={onToggleLocale}
            className="inline-flex items-center justify-between min-h-[44px] px-3 rounded-lg border text-sm font-semibold cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
            style={{
              background: 'var(--bg-surface-subtle)',
              borderColor: 'var(--border-default)',
              color: 'var(--ink-secondary)',
            }}
          >
            <span>{t('shell.localeToggleDesc')}</span>
            <span className="font-mono-num">{locale === 'en' ? 'EN' : 'KO'}</span>
          </button>
          <button
            type="button"
            onClick={onCycleTier}
            className="inline-flex items-center justify-between min-h-[44px] px-3 rounded-lg border text-sm font-semibold cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
            style={{
              background: tierActive ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
              borderColor: tierActive ? 'var(--accent-blue-border)' : 'var(--border-default)',
              color: tierActive ? 'var(--accent-blue-ink)' : 'var(--ink-secondary)',
            }}
            title={t('shell.tierTitle')}
          >
            <span>{t('shell.tierTitle')}</span>
            <span className="font-mono-num">{tierLabel}</span>
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}

export interface GlobalHeaderProps {
  readonly chrome: ShellChromeState;
}

/**
 * Unified sticky global header (Option B Precision Research Workstation):
 * - Desktop (`lg+`): single 56px row (lockup + inline nav + utilities).
 * - Tablet/Mobile (`<lg`): 64px lockup/utilities row with a 44px menu button
 *   that opens the MobileNavDrawer instead of a horizontal-scroll nav row.
 */
export function GlobalHeader({ chrome }: GlobalHeaderProps) {
  const { t } = useI18n();
  const headerRef = useRef<HTMLElement | null>(null);
  useStickyScrollPadding(headerRef, { edge: 'top' });

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
    >
      <div className="vp-brand-bar" aria-hidden="true" />
      <div className="max-w-[1560px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-4 xl:gap-6 min-w-0">
          <BrandLockup theme={chrome.theme} />
          <nav
            aria-label={t('shell.mainNav')}
            className="hidden lg:flex items-center gap-1 min-w-0 rounded-full p-1 border"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}
          >
            {chrome.navItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={label}
                className={`${navLinkClassName} hover:bg-[var(--bg-surface)]`}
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
