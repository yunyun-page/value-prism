import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Compass, Home, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

export function NotFoundPage() {
  const { t } = useI18n();

  // Benchmark Track A2: soft-404 pages must not be indexed. The worker now answers unknown
  // paths with HTTP 404 + `X-Robots-Tag: noindex` (src/worker/index.ts); this client-side
  // meta is defense-in-depth for client-side navigations and never carries over to valid
  // routes because it is removed on unmount.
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
      className="vp-card rounded-2xl p-6 sm:p-10 text-center space-y-4"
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
          className="vp-btn-primary inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold"
        >
          <Home className="w-3.5 h-3.5" aria-hidden="true" />
          {t('notfound.home')}
        </Link>
        <Link
          to="/screener"
          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold border"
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
