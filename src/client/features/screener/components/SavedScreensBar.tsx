import { useId, useState } from 'react';
import { Bookmark, Copy, Trash2 } from 'lucide-react';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { useI18n } from '@/client/lib/i18n';
import type { SavedScreen } from '@/shared/types';

interface SavedScreensBarProps {
  authenticated: boolean;
  screens: SavedScreen[];
  onSave: (name: string) => Promise<void>;
  onApply: (screen: SavedScreen) => void;
  onDelete: (id: string) => Promise<void>;
}

/**
 * Track B6: saved screener screens bar — names and persists the current filter
 * snapshot per signed-in user, applies saved screens in one click, copies the
 * shareable `/screener?<slug>` URL, and deletes screens.
 */
export function SavedScreensBar({
  authenticated,
  screens,
  onSave,
  onApply,
  onDelete,
}: SavedScreensBarProps) {
  const { t } = useI18n();
  const nameId = useId();
  const [name, setName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      await onSave(trimmed);
      setName('');
      setSaveError(null);
    } catch {
      setSaveError(t('screener.screenSaveError'));
    }
  };

  const shareScreen = (screen: SavedScreen) => {
    const url = `${window.location.origin}/screener${screen.slug ? `?${screen.slug}` : ''}`;
    try {
      void navigator.clipboard.writeText(url);
      setCopiedId(screen.id);
      setAnnouncement(t('screener.screenLinkCopied'));
      window.setTimeout(() => setCopiedId((prev) => (prev === screen.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard failures
    }
  };

  return (
    <section
      aria-label={t('screener.savedScreens')}
      className="vp-card rounded-2xl p-4 space-y-3"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <label
            htmlFor={nameId}
            className="block text-xs font-bold uppercase tracking-wider mb-1.5"
            style={{ color: 'var(--ink-muted)' }}
          >
            {t('screener.screenNameLabel')}
          </label>
          <input
            id={nameId}
            type="text"
            value={name}
            maxLength={60}
            disabled={!authenticated}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('screener.screenNamePlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
        </div>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!authenticated || name.trim().length === 0}
          className="inline-flex items-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-9 sm:min-w-6 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
        >
          <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
          {t('screener.saveScreen')}
        </button>
      </div>

      {saveError && (
        <p role="alert" className="text-xs" style={{ color: 'var(--negative-ink)' }}>
          {saveError}
        </p>
      )}

      {!authenticated && (
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          {t('screener.savedScreensSignIn')}
        </p>
      )}

      {authenticated && screens.length === 0 && (
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          {t('screener.noSavedScreens')}
        </p>
      )}

      {authenticated && screens.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {screens.map((screen) => (
            <li
              key={screen.id}
              className="inline-flex items-center gap-0.5 rounded-full border pl-1 pr-1.5 py-0.5 text-xs"
              style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
            >
              <button
                type="button"
                onClick={() => onApply(screen)}
                className="inline-flex items-center min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6 px-2.5 py-0.5 rounded-full font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--ink-primary)' }}
              >
                {screen.name}
              </button>
              <button
                type="button"
                onClick={() => shareScreen(screen)}
                aria-label={`${t('screener.shareScreen')}: ${screen.name}`}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6 p-1 rounded-full cursor-pointer"
                style={{ color: copiedId === screen.id ? 'var(--positive)' : 'var(--ink-muted)' }}
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void onDelete(screen.id)}
                aria-label={`${t('screener.deleteScreen')}: ${screen.name}`}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6 p-1 rounded-full cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <StatusAnnouncer visuallyHidden message={announcement} />
    </section>
  );
}
