import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Compass, Home, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

export function NotFoundPage() {
  const { t } = useI18n();

  // Benchmark Track A2 (client-side half): soft-404 pages must not be indexed. The edge
  // still answers 200 for unknown SPA paths (single-page-application fallback), so this
  // injects a robots noindex meta while the NotFoundPage is mounted and removes it on
  // unmount so valid routes never carry the exclusion.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);
  return (
    <section
      className="vp-card rounded-2xl p-10 text-center space-y-4"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <Compass className="w-8 h-8 mx-auto" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
      <h1 className="font-display text-xl font-bold" style={{ color: 'var(--ink-primary)' }}>
        404 — {t('notfound.title')}
      </h1>
      <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--ink-secondary)' }}>
        {t('notfound.body')}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Link
          to="/"
          className="vp-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
        >
          <Home className="w-3.5 h-3.5" aria-hidden="true" />
          {t('notfound.home')}
        </Link>
        <Link
          to="/screener"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border"
          style={{
            borderColor: 'var(--border-default)',
            color: 'var(--ink-primary)',
            background: 'var(--bg-surface)',
          }}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          {t('notfound.screener')}
        </Link>
      </div>
    </section>
  );
}
