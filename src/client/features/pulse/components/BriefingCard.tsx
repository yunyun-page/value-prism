import { useId } from 'react';
import { Circle } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import type { DailyBriefing } from '@/shared/types';

interface BriefingCardProps {
  briefing: DailyBriefing;
}

const KO_BRIEFING_TEXT: Record<string, string> = {
  'Global Developed Value Rotation Brief — Tokyo → Europe → North America':
    '글로벌 선진 가치주 로테이션 브리핑 — 도쿄 → 유럽 → 북미',
  'Sector-Relative Enhanced Value (IWVL/VLUE) and Deep Absolute Value (DFIV/EFV) continue to diverge across IT vs. Financials/Energy exposures while high-F-Score capital returners lead developed value flows.':
    '섹터 상대 인핸스드 밸류(IWVL/VLUE)와 딥 앱솔루트 밸류(DFIV/EFV)가 IT와 금융·에너지 노출에서 차별화를 이어가는 가운데, 높은 F-Score의 자본환원 기업이 선진 가치주 흐름을 주도하고 있습니다.',
  'Cross-regional developed value flows show clear divergence between Sector-Relative Enhanced Value (IWVL +0.84%, VLUE +1.12% led by Micron HBM4 momentum) and Deep Absolute Value (DFIV +0.91% supported by Shell buybacks and Japanese bank BOJ normalization). Value-trap screening remains critical in European cyclical chemicals and leveraged energy.':
    '지역별 선진 가치주 흐름은 섹터 상대 인핸스드 밸류(IWVL +0.84%, VLUE +1.12% — Micron HBM4 모멘텀 주도)와 딥 앱솔루트 밸류(DFIV +0.91% — Shell 자사주 매입과 일본 금융주 BOJ 정상화 지원) 사이에 뚜렷한 차이를 보이고 있습니다. 유럽 경기민감 화학주와 레버리지 에너지종목에서는 밸류트랩 스크리닝이 여전히 중요합니다.',
  'Tokyo & Sydney developed value session handoff.': '도쿄·시드니 선진 가치주 세션 인계 구간입니다.',
  'London, Frankfurt & Paris deep-value majors.': '런던·프랑크푸르트·파리 딥밸류 대형주가 주도합니다.',
  'US Enhanced Value & cap-weighted value leaders.': '미국 인핸스드 밸류와 시총가중 밸류 리더주가 주도합니다.',
  'Tokyo TSE value rallied on MUFG (+1.94%) and Toyota (+1.38%) buyback disclosures; BHP (+1.22%) lifted ASX Materials.':
    '도쿄 TSE는 MUFG(+1.94%)와 Toyota(+1.38%)의 자사주 매입 공시에 올랐고, BHP(+1.22%)가 ASX 소재주를 견인했습니다.',
  'LSE/Euronext energy majors (Shell +1.14%, TotalEnergies +0.76%) offset German cyclical drag (BASF -0.95%, Mercedes -0.78%).':
    'LSE·유로넥스트 에너지 대형주(Shell +1.14%, TotalEnergies +0.76%)가 독일 경기민감주 약세(BASF -0.95%, Mercedes -0.78%)를 상쇄했습니다.',
  'US Enhanced Value outperformed via Micron (+2.35%) and GM (+1.62%) insider cluster signal; JPM (+1.05%) led cap-weighted VTV.':
    '미국 인핸스드 밸류가 Micron(+2.35%)의 모멘텀과 GM(+1.62%) 내부자 클러스터 신호로 아웃퍼폼했고, JPM(+1.05%)이 시총가중 VTV를 주도했습니다.',
};

const KO_REGION_LABELS: Record<string, string> = {
  'Asia-Pacific': '아시아·태평양',
  'Western Europe': '서유럽',
  'North America': '북미',
};

/**
 * Dedicated AI Indigo synthesis module (Option B Light white+indigo frame /
 * Option C Dark indigo-obsidian frame) clearly separating Gemini synthesis
 * from factual market data with EU AI Act Art. 50 provenance.
 */
export function BriefingCard({ briefing }: BriefingCardProps) {
  const { locale, t } = useI18n();
  const headingId = useId();
  const localize = (text: string) => (locale === 'ko' ? (KO_BRIEFING_TEXT[text] ?? text) : text);
  const localizeLang = (text: string) => (locale === 'ko' && localize(text) === text ? 'en' : undefined);
  const regionLabel = (region: string) => (locale === 'ko' ? (KO_REGION_LABELS[region] ?? region) : region);

  return (
    <aside aria-labelledby={headingId} className="xl:col-span-4 vp-card-ai rounded-2xl overflow-hidden flex flex-col justify-between">
      <div>
        <div className="vp-ai-header px-5 py-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AiProvenanceBadge provenance={briefing.aiProvenance} />
            <span className="text-[11px] font-mono-num font-medium opacity-85">
              {t('ai.euActArt50')}
            </span>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider mb-0.5" style={{ color: 'var(--accent-ai)' }}>
              {t('pulse.briefing')}
            </div>
            <h2 id={headingId} className="font-display text-[15px] font-bold leading-snug" style={{ color: 'var(--ink-primary)' }} lang={localizeLang(briefing.title)}>
              {localize(briefing.title)}
            </h2>
            <div className="text-[11px] font-mono-num mt-1" style={{ color: 'var(--ink-muted)' }}>
              {t('pulse.briefingDate', { date: briefing.asOfDate })}
            </div>
          </div>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }} lang={localizeLang(briefing.summary)}>
            {localize(briefing.summary)}
          </p>

          <ul className="space-y-2 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {briefing.keyTakeaways.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Circle className="w-2 h-2 shrink-0 mt-1.5 fill-current" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
                <span lang={localizeLang(item)}>{localize(item)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="px-4 pb-4 space-y-2">
        <div
          className="text-[11px] font-bold uppercase tracking-wider pt-3 border-t"
          style={{ borderColor: 'var(--accent-ai-border)', color: 'var(--accent-ai)' }}
        >
          {t('pulse.sessionHandoff')}
        </div>
        <div className="space-y-1.5">
          {briefing.sessionHighlights.map((s) => (
            <div
              key={s.region}
              className="rounded-xl border px-3 py-2 text-xs leading-relaxed"
              style={{
                background: 'var(--bg-surface-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              <span className="font-bold mr-1.5 whitespace-nowrap" style={{ color: 'var(--ink-primary)' }}>
                {regionLabel(s.region)}:
              </span>
              <span lang={localizeLang(s.note)}>{localize(s.note)}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
