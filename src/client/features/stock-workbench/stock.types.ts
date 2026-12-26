import type {
  ChartEventMarker,
  DailyBar,
  EtfHoldingSnapshot,
  ExchangeListing,
  FactorPercentileProfile,
  NewsEventCluster,
  NormalizedReturnPoint,
  Range52W,
  RegulatoryFiling,
  Security,
  SmaPoint,
  ValueTrapReport,
} from '@/shared/types';

export interface StockDetailResponse {
  security: Security;
  listings: ExchangeListing[];
  etfHoldings: EtfHoldingSnapshot[];
  valueTrapReport: ValueTrapReport | null;
  sectorMedians: {
    fwdPe: number;
    pbRatio: number;
    evToCfo: number;
    fcfYieldPct: number;
    shareholderYieldPct: number;
  };
  factorPercentiles?: FactorPercentileProfile;
  peers: Array<Security & { primaryTicker: string; primaryMic: string; thesisStatus: string }>;
  news: NewsEventCluster[];
  filings: RegulatoryFiling[];
}

export interface StockBarsResponse {
  bars?: DailyBar[];
  markers?: ChartEventMarker[];
  sma20?: SmaPoint[];
  sma50?: SmaPoint[];
  range52w?: Range52W;
  benchmarkSeries?: { etfTicker: string; points: NormalizedReturnPoint[] } | null;
  dataStatus?: 'live' | 'stale_seed' | 'none';
  hasMore?: boolean;
}

export type StockDetailTab = 'news' | 'filings' | 'etfs';
