# 02. 유사 서비스·오픈소스 저장소 전수 발굴 및 선정 (Discovery & Selection)

> Phase 2 산출물. Phase 1 Baseline(`01-as-is-baseline.md`)의 본질적 문제·도메인·아키텍처를 기준으로 4개 카테고리 후보를 발굴하고 벤치마킹 가치 최고 대상을 자율 선정.
> 조사일: 2026-12-26. 스타 수·라이선스는 GitHub 저장소 페이지 실측(2026-12-26). Firecrawl 웹검색 한도 초과로 websearch 중단 후 webfetch·GitHub MCP로 1차 출처 직접 확인.

---

## 0. 선정 기준 (자동 결정)

- **기준 1 (문제 정합성)**: Phase 1에서 확정한 Value Prism의 본질 — (a) 23개 선진국 다국가 가치주 유니버스 리서치, (b) 1차 규제 공시+뉴스 촉매 와이어, (c) AI 배치 파이프라인(게이트·트라이지·임베딩·진단), (d) ETF 홀딩스/오버랩/X-ray, (e) 엣지 배치 아키텍처(Worker+D1+KV+GitHub Actions)
- **기준 2 (아키텍처 완성도/실전 검증)**: GitHub 저장소 실제 코드 구조, 릴리스·이슈 활성도
- **기준 3 (1차 소스 검증 가능성)**: 공식 문서/GitHub 코드·Issues·PR·Releases/공식 블로그 직접 확인 가능
- **기준 4 (차용 패턴의 구체성)**: UX·데이터동기화·성능·확장 구조에서 현재 코드베이스에 도입 가능한 명시적 패턴 보유
- 배제 원칙: 라이선스 호환 불가(AGPL-3.0 계열)는 "차용 시 주의"로 분리 선정 제외(OpenBB ODP Apache-2.0 확인 후 선정), 스타 수보다 설계 품질 우선

---

## 1. 카테고리 1 — 직접 경쟁 상용 서비스 (동일 문제 해결 시장 선도·신흥)

발굴 목록(가격은 공식 페이지 실측, 2026-12-26):

| 후보 | 포지션 | 1차 출처 | 가격 실측 |
|---|---|---|---|
| Koyfin | 데이터 터미널(대시보드·스크리너·포트폴리오) | koyfin.com/pricing 실측 | Free $0(2Y financials·1Y estimates·2 watchlists·2 screens·2 dashboards) / Plus $39/mo 연 $468(10Y·ETF holdings·stock&ETF screener·unlimited·80,000+ snapshots·filings·transcripts) / Premium $79(500 alerts·custom formulas·ETF valuation) / Advisor $209~299 |
| StockAnalysis.com | 저가 전수 데이터 플랫폼 | stockanalysis.com/pro 실측 | Free $0 / Pro $6.58/mo 연 $79(150,000+ global stocks·brokerage sync·AI Analyst·100 alerts·300+ indicators·1000 rows·ETF holdings·dark mode) / Unlimited $16.58/mo 연 |
| Simply Wall St | 비주얼 리포트(스노우플레이크) | simplywall.st/plans + Trustpilot 4.3(4,948) | Free(5 reports/mo·top4 screener) / Premium $131.40/yr / Unlimited |
| Finviz | 고속 US 스크리너·맵 | finviz.com/elite(제3자 실측) | Free(20 rows/page·5 presets·1분 지연) / Elite $299.50/yr or $39.50/mo |
| TradingView | 글로벌 차트·스크리너·알림 | tradingview.com/pricing(제3자 실측) | Free(1 active filter·1 saved screen·delayed) / Essential $155.40/yr or $14.95/mo |
| Seeking Alpha | 애널리스트 콘텐츠·Quant Ratings | seekingalpha.com(제3자 실측) | Free Basic / Premium $299/yr |
| Morningstar Investor | 펀드·스톡 애널리스트 리포트 | morningstar.com(제3자 실측) | $20.75/mo 연 |
| Stock Rover | 딥 스크리닝(400~800+ metrics) | stockrover.com(제3자 실측) | Free / Premium $348/yr or $29/mo |
| GuruFocus·Tikr·Quiver·TipRanks | 틈새 | 제3자 실측 $29.95~359/yr | 보조 후보 |

**선정 (핵심 5)**: Koyfin, StockAnalysis.com, Simply Wall St, Finviz, TradingView
- 제외 사유: Seeking Alpha/Morningstar/Stock Rover는 유료 콘텐츠·리서치 보고서 중심으로 UI/아키텍처 벤치마크 가치 낮음(가격만 참조). TipRanks 등은 스코어 중심 단일 기능.
- 선정 근거: Value Prism의 6대 화면(스크리너·차트·ETF·와이어·포트폴리오)과 1:1 대조 가능한 기능·가격 구조 보유(Koyfin=terminal dashboards, StockAnalysis=cheap global data+AI Analyst, SWS=visual report+a11y 레퍼런스, Finviz=screener speed, TradingView=charting+global screener+alerts)

---

## 2. 카테고리 2 — 최상위 오픈소스 저장소 (GitHub 실측 2026-12-26)

발굴 목록:

| 저장소 | stars | 언어 | 라이선스 | 핵심 |
|---|---|---|---|---|
| openbq-org/OpenBB(ODP) | 77.0k | Python | Apache-2.0(LICENSE 원문 확인, GitHub metadata NOASSERTION) | 데이터 플랫폼: provider adapter 표준화·REST·CLI·MCP·Workspace |
| TauricResearch/TradingAgents | 127.4k | TypeScript | Apache-2.0(LICENSE 원문+SPDX 헤더 확인) | Agentic Finance Research |
| ZhuLinsen/daily_stock_analysis | 78.8k | Python | MIT(LICENSE Copyright 2026 ZhuLinsen) | LLM 다국가 분석+배치+푸시(WebUI/Desktop/backtest) |
| Fincept-Corporation/FinceptTerminal | 35.1k | C++/Qt | AGPL-3.0 | 데스크톱 터미널 — **라이선스 차용 불가, 아키텍처만 참조** |
| QuantConnect/Lean | 23.2k | C# | Apache-2.0(LICENSE Copyright 2014 QuantConnect Corporation) | 백테스팅 엔진 |
| microsoft/qlib | 51.5k | Python | MIT | AI 퀀트 플랫폼 |
| vnpy/vnpy | 46.9k | Python | MIT(미확정) | 트레이딩 프레임워크 |
| maybe-finance/maybe | 54.1k | Ruby | AGPL(미확정) | self-hosted personal finance |
| actualbudget/actual | 31.1k | TypeScript | MIT(LICENSE.txt Copyright James Long) | local-first personal finance |
| dgunning/edgartools | 3.0k | Python | MIT(LICENSE.txt Copyright Dwight Gunning) | SEC filings ingest |
| sec-edgar/sec-edgar | 1.4k | Python | MIT(미확정) | EDGAR downloader |
| domechn/etf-overlap | 1 | TypeScript | **명시 없음(LICENSE 파일·package.json 필드 없음, all-rights-reserved 기본) 차용 주의** | ETF overlap calculator iShares full holdings |
| TalyxTerminal/TalyxTerminal | 422 | Python | 미확인 | local open financial terminal modules |
| Libre Terminal(samlazs/libre-terminal) | 신규 | TS | 미확인 | OpenBB Platform V5 기반 무료 로컬 터미널 UI(Reddit 2026-11-23) |
| maxgfr/crible | 13 | Python | 미확인 | self-hosted fundamental screener 150k equities zero API keys |

**선정 (핵심 6)**: OpenBB(ODP), TradingAgents, daily_stock_analysis, edgartools, QuantConnect/Lean, domechn/etf-overlap
- 제외 사유: FinceptTerminal AGPL-3.0(차용 시 라이선스 충돌·데스크톱 C++ Qt로 스택 이질), qlib/vnpy(트레이딩·백테스트 도메인 과도 이탈), maybe-finance AGPL+Ruby 스택, Libre Terminal 신생(2026-11) 실전검증 부족, crible 13 stars 설계 검증 불가
- 선정 근거: OpenBB=어댑터·확장 아키텍처 직접 차용 후보(현재 value-prism 어댑터 8종과 1:1), TradingAgents=AI 리서치 에이전트 파이프라인(현재 Gemini 배치 3단계 대조), daily_stock_analysis=배치+푸시·다국가 데이터소스 폴백 패턴(현재 알림 부재 대조), edgartools=SEC filings 수집(현재 7 issuer hardcode 대조), Lean=백테스트 부재 대조, domechn/etf-overlap=ETF overlap 웹 구현(현재 OverlapMatrix 대조)

---

## 3. 카테고리 3 — 인접 도메인 베스트 프랙티스 (도메인 상이, UX·동기화·성능 차용)

| 레퍼런스 | 도메인 | 차용 축 | 1차 출처 |
|---|---|---|---|
| SEC EDGAR Full-Text Search(공식) | 규제 공시 검색 | filings search UX: Boolean·NEAR()·필터·date range·entity autocomplete | sec.gov/edgar/search/efts-faq.html 실측 |
| TradingView lightweight-charts v5 | 차트 | 성능(현재 사용 중인 v5의 공식 패턴 재확인) | lightweight-charts docs(AGENTS.md rule 2로 이미 고정) |
| Bloomberg Terminal | 금융 터미널 전통 | 키보드 중심 power UX(1차 소스 미확보 시 미확인) | koyfin.com/compare/bloomberg-alternative (간접) |
| actualbudget | local-first 개인금융 | 오프라인·동기화·CRDT 패턴 | github actualbudget/actual |
| TradingView 스크리너(제3자 실측) | 글로벌 스크리너 | 150+ exchanges·500+ fields free tier 제한 UX | stockresearchhub.com 실측 기사 |

**선정 (핵심 4)**: SEC EDGAR FTS 공식 UI, lightweight-charts v5 공식 가이드, actualbudget(local-first), TradingView 스크리너 무료 제한 모델
- 제외 사유: Bloomberg Terminal 공식 페이지 실측 불가(로그인 장벽) → 키보드 UX 주장은 제3자 간접 인용으로 `미확인` 처리 후 제외 목록 유지

---

## 4. 카테고리 4 — 실패·정체 사례 (유사 접근 시도 후 좌초)

| 사례 | 상태 | 원인(1차 출처) |
|---|---|---|
| Motif Investing | 2020-04 폐쇄(RIABiz·InvestmentNews·wealthmanagement.com 실측) | $126M VC 대비 $18M discretionary 자산(Form ADV 277051); Robinhood/Schwab 수수료 무료화로 차별화 소멸; "motif" 용어 자체 확산 실패; ESG(Motif Impact)·IPO 플랫폼 분산 |
| OpenBB(사) | 2026-08-25 청산(공식 X·blog·rebellionresearch 실측) | PMF 실패("didn't find PMF to make it a sustainable business"); 데이터 매각 거부→infrastructure lay어 최저 수익층; 72k stars→수익 無; v4 단절(이슈 #6434·Reddit "OG terminal" 반발)로 커뮤니티 이탈; OpenBQ 비영리 Apache-2.0 이관 |
| Estimize | 2021 ExtractAlpha 합병(extractalpha.com 실측) | crowdsourced estimates 단독 생태계 유지 실패; reciprocity(기여↔무료조회) 모델 유지 난항; "shaming algorithm"으로 참여자 급감 후 잔류자 선별 |
| Sentieo | 폐쇄·인수 **미확인**(sentieo.com dead, fetched sources acquirer 미기재) | $500/mo 시작 opaque 기업 가격·arduous onboarding(Koyfin compare page 실측)로 개인 시장 상실 |
| Atom Finance | 폐쇄 정황(atom.finance→go.atom.finance 404 실측) | $6.99 단일 플랜 데이터 제한·확장 불가(Koyfin compare page 실측) — 폐쇄 확정 1차 소스 미확보로 `미확인` |

**선정 (핵심 4)**: Motif Investing, OpenBB(전사 청산+커뮤니티 이탈), Estimize, Sentieo

---

## 5. 최종 벤치마킹 대상 확정 (Phase 3 1:1 대조 목록)

| 그룹 | 대상 | 파일 |
|---|---|---|
| G1 상용 | Koyfin·StockAnalysis.com·Simply Wall St·Finviz·TradingView | 03a-commercial.md |
| G2 오픈소스 | OpenBB ODP·TradingAgents·daily_stock_analysis·edgartools·QuantConnect/Lean·domechn/etf-overlap | 03b-opensource.md |
| G3 인접 | SEC EDGAR FTS 공식·lightweight-charts v5·actualbudget·TradingView screener free-model | 03c-adjacent.md |
| G4 실패 | Motif·OpenBB사 청산·Estimize·Sentieo | 03d-failures.md |
| 종합 | 매트릭스+청사진 | 00-FINAL-REVIEW.md |

## 6. 자동 결정 내역 (Phase 2)

- 상용 5·오픈소스 6·인접 4·실패 4 = 19개 확정(범위 축소 없이 전수 비교, 분량 초과 시 하위 파일 분할)
- 라이선스 미확정 항목(G1~G4 내)은 Phase 3에서 GitHub LICENSE 파일 직접 확인 후 표기
- Firecrawl 한도 초과로 websearch 불가 → webfetch/GitHub MCP로 대체 완료(영향 항목: Atom Finance 폐쇄 확정 1차 소스 미확보 → `미확인` 유지)
