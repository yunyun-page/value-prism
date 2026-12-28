import { useEffect, useId, useState } from 'react';
import { Briefcase, LineChart, Upload } from 'lucide-react';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { fetchJson } from '@/client/lib/api';
import { useI18n } from '@/client/lib/i18n';
import type { PortfolioResponse } from '@/shared/types';

interface PortfolioTrackerCardProps {
  /** Applies the virtual anchor ETF allocation to the Portfolio X-Ray card. */
  onApplyAllocations: (weights: Record<string, number>) => void;
}

interface PortfolioImportResponse extends PortfolioResponse {
  saved: boolean;
  unrecognized?: string[];
  errors?: string[];
}

/**
 * Track B2: Portfolio Tracker MVP — CSV holdings import (ticker, shares, cost basis),
 * persisted positions, virtual anchor ETF allocation (apply to X-Ray), and a 12-month
 * normalized equity curve rendered as an accessible inline SVG.
 */
export function PortfolioTrackerCard({ onApplyAllocations }: PortfolioTrackerCardProps) {
  const { t } = useI18n();
  const csvId = useId();
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [unrecognized, setUnrecognized] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchJson<PortfolioResponse>('/api/portfolio')
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setData({ authenticated: false, positions: [], virtualAllocations: [], equityCurve: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyResult = (res: PortfolioImportResponse) => {
    setData({
      authenticated: true,
      positions: res.positions,
      virtualAllocations: res.virtualAllocations,
      equityCurve: res.equityCurve,
    });
    setUnrecognized(res.unrecognized ?? []);
    setErrors(res.errors ?? []);
    setMessage(t('portfolio.imported', { count: res.positions.length }));
  };

  const handleImport = async () => {
    setBusy(true);
    setErrors([]);
    setUnrecognized([]);
    setMessage('');
    try {
      const res = await fetchJson<PortfolioImportResponse>('/api/portfolio/positions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv }),
      });
      applyResult(res);
      setCsv('');
    } catch (err) {
      setErrors([err instanceof Error ? err.message : t('portfolio.error')]);
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setErrors([]);
    setUnrecognized([]);
    setMessage('');
    try {
      const res = await fetchJson<PortfolioImportResponse>('/api/portfolio/positions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ positions: [] }),
      });
      applyResult(res);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : t('portfolio.error')]);
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setCsv(await file.text());
  };

  const authenticated = data?.authenticated ?? false;
  const positions = data?.positions ?? [];
  const allocations = data?.virtualAllocations ?? [];
  const equityCurve = data?.equityCurve ?? [];

  let curveCoords = '';
  let curveLastPct = 0;
  if (equityCurve.length >= 2) {
    const values = equityCurve.map((point) => point.valuePct);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    curveCoords = equityCurve
      .map((point, idx) => {
        const x = (idx / (equityCurve.length - 1)) * 300;
        const y = 60 - ((point.valuePct - min) / span) * 56;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    curveLastPct = equityCurve[equityCurve.length - 1].valuePct;
  }

  const applyXray = () => {
    const weights: Record<string, number> = {};
    for (const allocation of allocations) {
      weights[allocation.ticker] = Math.round(allocation.weightPct);
    }
    onApplyAllocations(weights);
  };

  return (
    <section className="vp-card rounded-2xl p-5 space-y-4">
      <StatusAnnouncer visuallyHidden message={message} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
              {t('portfolio.title')}
            </h2>
          </div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {t('portfolio.subtitle')}
          </p>
        </div>
        {authenticated && positions.length > 0 && (
          <button
            type="button"
            onClick={() => void handleClear()}
            disabled={busy}
            className="px-3 py-1.5 rounded-full border text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
          >
            {t('portfolio.clear')}
          </button>
        )}
      </div>

      {!authenticated && (
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          {t('portfolio.signIn')}
        </p>
      )}

      {authenticated && (
        <div className="space-y-2">
          <label htmlFor={csvId} className="block text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            {t('portfolio.csvLabel')}
          </label>
          <textarea
            id={csvId}
            value={csv}
            onChange={(event) => setCsv(event.target.value)}
            rows={3}
            placeholder={t('portfolio.csvPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-control)', color: 'var(--ink-primary)' }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={busy || csv.trim().length === 0}
              className="vp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {t('portfolio.import')}
            </button>
            <label
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
            >
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
              {t('portfolio.fileLabel')}
            </label>
          </div>
        </div>
      )}

      {errors.length > 0 && (
        <div role="alert">
          <ul className="text-xs space-y-0.5" style={{ color: 'var(--negative-ink)' }}>
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}
      {unrecognized.length > 0 && (
        <p role="status" className="text-xs" style={{ color: 'var(--warning-ink)' }}>
          {t('portfolio.unrecognized', { list: unrecognized.join(', ') })}
        </p>
      )}

      {authenticated && positions.length === 0 && (
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          {t('portfolio.empty')}
        </p>
      )}

      {positions.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <caption className="sr-only">{t('portfolio.positions')}</caption>
            <thead>
              <tr className="text-left" style={{ color: 'var(--ink-muted)' }}>
                <th scope="col" className="py-1.5 pr-3 font-semibold">{t('portfolio.positions')}</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">{t('portfolio.shares')}</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">{t('portfolio.costBasis')}</th>
                <th scope="col" className="py-1.5 font-semibold">{t('portfolio.memberships')}</th>
              </tr>
            </thead>
            <tbody>
              {positions.map((pos) => (
                <tr key={pos.id} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-1.5 pr-3">
                    <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>{pos.ticker}</span>
                    <span className="ml-1.5" style={{ color: 'var(--ink-secondary)' }}>{pos.securityName}</span>
                  </td>
                  <td className="py-1.5 pr-3 font-mono-num">{pos.shares}</td>
                  <td className="py-1.5 pr-3 font-mono-num">{pos.costBasis ?? '—'}</td>
                  <td className="py-1.5 font-mono-num" style={{ color: 'var(--ink-secondary)' }}>
                    {pos.etfMemberships.map((m) => m.etfTicker).join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {allocations.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              {t('portfolio.virtualAllocation')}
            </h3>
            <button
              type="button"
              onClick={applyXray}
              className="px-3 py-1.5 rounded-full border text-xs font-semibold cursor-pointer"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
            >
              {t('portfolio.applyXray')}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allocations.map((allocation) => (
              <span
                key={allocation.ticker}
                className="px-2.5 py-1 rounded-full text-xs font-mono-num font-semibold border"
                style={{ background: 'var(--accent-blue-soft)', borderColor: 'var(--accent-blue-border)', color: 'var(--accent-blue-ink)' }}
              >
                {`${allocation.ticker} ${allocation.weightPct.toFixed(1)}%`}
              </span>
            ))}
          </div>
        </div>
      )}

      {equityCurve.length >= 2 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              <LineChart className="w-3.5 h-3.5" aria-hidden="true" />
              {t('portfolio.equityCurve')}
            </h3>
            <span className="text-xs font-mono-num font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              {`${curveLastPct.toFixed(1)}%`}
            </span>
          </div>
          <svg viewBox="0 0 300 64" role="img" aria-label={t('portfolio.equityCurveAria')} className="w-full h-16">
            <polyline fill="none" stroke="var(--accent-blue)" strokeWidth="2" points={curveCoords} />
          </svg>
        </div>
      )}
    </section>
  );
}
