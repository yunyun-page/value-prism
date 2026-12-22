import { useI18n } from '@/client/lib/i18n';

/**
 * Batches run in GitHub Actions and write D1/KV directly, so the browser has
 * no sync trigger to offer — the header is title/subtitle only.
 */
export function WireHeader() {
  const { t } = useI18n();

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
          {t('wire.title')}
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          {t('wire.subtitle')}
        </p>
      </div>
    </div>
  );
}
