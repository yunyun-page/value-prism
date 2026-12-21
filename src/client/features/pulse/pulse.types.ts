import type { ExchangeSessionStatus } from '@/shared/timezone';
import type { AnchorEtf, DailyBriefing, NewsEventCluster, RegulatoryFiling } from '@/shared/types';
import type { ScreenerRow } from '@/worker/db/repository';

export interface PulseResponse {
  etfs: AnchorEtf[];
  exchangeSessions: ExchangeSessionStatus[];
  briefing: DailyBriefing;
  treemapSecurities: ScreenerRow[];
  catalystWire: NewsEventCluster[];
  recentFilings: RegulatoryFiling[];
  fx?: {
    asOfDate: string;
    rates: Record<string, number>;
  };
}
