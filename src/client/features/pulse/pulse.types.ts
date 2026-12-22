import type { ExchangeSessionStatus } from '@/shared/timezone';
import type { AnchorEtf, DailyBriefing, NewsEventCluster, PulseTreemapSecurity, RegulatoryFiling } from '@/shared/types';

export interface PulseResponse {
  etfs: AnchorEtf[];
  exchangeSessions: ExchangeSessionStatus[];
  briefing: DailyBriefing;
  treemapSecurities: PulseTreemapSecurity[];
  catalystWire: NewsEventCluster[];
  recentFilings: RegulatoryFiling[];
  fx?: {
    asOfDate: string;
    rates: Record<string, number>;
  };
}
