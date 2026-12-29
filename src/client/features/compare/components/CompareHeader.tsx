import { Check, Copy } from 'lucide-react';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { useI18n } from '@/client/lib/i18n';

interface CompareHeaderProps {
  copied: boolean;
  onCopyShareUrl: () => void;
}

export function CompareHeader({ copied, onCopyShareUrl }: CompareHeaderProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold" style={{ color: 'var(--ink-primary)' }}>
          {t('compare.title')}
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          {t('compare.subtitle')}
        </p>
      </div>

      <button
        type="button"
        onClick={onCopyShareUrl}
        className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-9 px-3.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
      >
        {copied ? (
          <Check className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} aria-hidden="true" />
        ) : (
          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        {copied ? t('compare.copied') : t('compare.copyLink')}
      </button>
      <StatusAnnouncer visuallyHidden message={copied ? t('compare.copied') : ''} />
    </div>
  );
}
