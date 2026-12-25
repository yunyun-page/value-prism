import type { TranslationKey, TranslationParams } from '@/client/lib/i18n';
import { formatCurrencyValue, formatMultiple, formatPct } from '@/shared/currency';
import type { CompareSecurityItem } from '@/shared/types';

export interface ValuationRow {
  label: string;
  values: string[];
  best: number;
}

export function bestIdx(vals: number[], higherIsBetter: boolean): number {
  let best = -1;
  for (let i = 0; i < vals.length; i += 1) {
    const v = vals[i];
    if (!Number.isFinite(v) || (!higherIsBetter && v <= 0)) continue;
    if (best === -1 || (higherIsBetter ? v > vals[best] : v < vals[best])) {
      best = i;
    }
  }
  return best;
}

type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

export function buildValuationRows(
  items: CompareSecurityItem[],
  range: '1M' | '3M' | '6M' | '1Y',
  t: TranslateFn,
): ValuationRow[] {
  return [
    {
      label: t('compare.row.primaryPrice'),
      values: items.map((it) => formatCurrencyValue(it.primaryListing.lastPrice, it.primaryListing.currency)),
      best: -1,
    },
    {
      label: t('compare.row.periodReturn', { range }),
      values: items.map((it) => formatPct(it.periodReturnPct)),
      best: bestIdx(
        items.map((it) => it.periodReturnPct),
        true,
      ),
    },
    {
      label: t('compare.row.marketCap'),
      values: items.map((it) => `$${it.security.marketCapUsdBillions.toFixed(1)}B`),
      best: -1,
    },
    {
      label: t('scorecard.fwdPe'),
      values: items.map((it) => formatMultiple(it.security.fwdPe)),
      best: bestIdx(
        items.map((it) => it.security.fwdPe),
        false,
      ),
    },
    {
      label: t('scorecard.pb'),
      values: items.map((it) => formatMultiple(it.security.pbRatio)),
      best: bestIdx(
        items.map((it) => it.security.pbRatio),
        false,
      ),
    },
    {
      label: t('compare.row.evToCfo'),
      values: items.map((it) =>
        it.security.evToCfo > 0 ? formatMultiple(it.security.evToCfo) : t('compare.row.evToCfoNaFin'),
      ),
      best: bestIdx(
        items.map((it) => it.security.evToCfo),
        false,
      ),
    },
    {
      label: t('peers.colFcfYield'),
      values: items.map((it) => `${it.security.fcfYieldPct.toFixed(1)}%`),
      best: bestIdx(
        items.map((it) => it.security.fcfYieldPct),
        true,
      ),
    },
    {
      label: t('compare.row.dividendYield'),
      values: items.map((it) => `${it.security.dividendYieldPct.toFixed(2)}%`),
      best: bestIdx(
        items.map((it) => it.security.dividendYieldPct),
        true,
      ),
    },
    {
      label: t('compare.row.buybackYield'),
      values: items.map((it) => `${it.security.buybackYieldPct.toFixed(2)}%`),
      best: bestIdx(
        items.map((it) => it.security.buybackYieldPct),
        true,
      ),
    },
    {
      label: t('scorecard.totalShYield'),
      values: items.map((it) => `${it.security.shareholderYieldPct.toFixed(2)}%`),
      best: bestIdx(
        items.map((it) => it.security.shareholderYieldPct),
        true,
      ),
    },
    {
      label: t('compare.row.piotroskiFScore'),
      values: items.map((it) => `${it.security.piotroskiFScore} / 9`),
      best: bestIdx(
        items.map((it) => it.security.piotroskiFScore),
        true,
      ),
    },
    {
      label: t('compare.row.anchorEtfOverlap'),
      values: items.map((it) => `${it.security.etfOverlapCount} / 7`),
      best: bestIdx(
        items.map((it) => it.security.etfOverlapCount),
        true,
      ),
    },
    {
      label: t('compare.row.aiValueTrapStatus'),
      values: items.map((it) => t(`thesis.${it.valueTrapReport?.thesisStatus ?? 'intact'}`)),
      best: -1,
    },
  ];
}
