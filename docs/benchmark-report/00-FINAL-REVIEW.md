# 00. FINAL REVIEW — Value Prism 벤치마킹 종합 검토물 및 고도화 청사진

> Phase 4 최종 산출물. Phase 1~3(`01`·`02`·`03*`) 통합. 의사결정자 즉시 검토·실행 지시 가능. 모든 항목 [벤치마크 출처 / 현재 문제점·파일 경로 / 구현 방안 / 기대 효과 / 리스크·Breaking Change] 명시.

---

## 1. Executive Summary & 자동 결정 내역

### 1.1 현재 프로젝트의 객관적 위치
- Value Prism은 23개국·24MIC allowlist, 7 앵커 가치 ETF 홀딩스 기반 유니버스(45종목)를 **무료 Cloudflare Workers+D1+KV+React SPA**로 서빙하는 초소형 기관급 리서치 터미널. 실측 강점: fail-closed 보안(CSP 이중 적용·SESSION_SECRET 503·secrets Git 미커밋 게이트), compliance 3중 가드(SEC Publisher's Exclusion 치환 5패턴·EU AI Act Art.50 badge+provenance·EU DSM Art.15 ≤240자+본문저장 throw), a11y 프리미티브 양호(native dialog focus trap·combobox ARIA·StatusAnnouncer 전역), 번들 통제(react-vendor gzip 83.50kB, 청크경고 0), FTS5+복합인덱스 스크리너 SQL(COUNT-first·binding guard ≤98).
- 실측 약점(운영 검수): 합성봉 38/45종목 최종봉 2026-12-04(S3-01 Blocker, 미해결), soft 404 200 SPA 셸(S6-03), CLS 3라우트 초과(S6-05), CSP가 CF Analytics 차단 수집 0(S6-04), sync/health degraded 고정(S6-01), auth 빈바디 시드세션(S3-02)+크로스유저 Watchlist(S3-03), placeholder 펀더멘털(CSV 신규종목 fwdPe 12.0 하드코드 `pipeline.ts:422-472`), 알림 0·포트폴리오 0·백테스트 0·오프라인 0, hardcoded 영문 UI 40+건, AI는 weekday batch only(대화형 0).

### 1.2 가장 치명적인 격차 5가지 (의사결정 순위)
1. **데이터 정합성 신뢰 붕괴**: 합성봉 무표기 38/45(S3-01) + placeholder 밸류에이션 컬럼 — 경쟁작(Finviz delayed labeling·domechn source transparency)은 데이터 출처·지연을 항상 표기. 리서치 터미널의 존재 이유 훼손.
2. **사용자 피드백·알림 채널 부재**: Koyfin 500 alerts·Finviz unlimited push·TradingView 20→1,000·DSA 6채널 push vs Value Prism 0 — Watchlist가 있어도 알림 없음(이탈 트리거 Top1 후보).
3. **인증·격리 보안 결함**: 이메일 SHA userId 서명으로 타 사용자 Watchlist 접근(S3-03)·빈바디 시드세션(S3-02)·upsert 무제한(S4-03) — 공개 운영 리스크 최상위.
4. **AI batch 한계**: per-article 3 live calls(게이트·트라이지·임베딩) 일일 `4+N+2P` 초과 구조(AGENTS.md 주장 vs 코드 실측 3 calls/article), dead Batch orchestrator 미연결, provenance hardcoded modelId template(`pipeline.ts:866-904,1125`) — EU AI Act Art.50 badge가 "실행 안 한 모델" 표기 리스크.
5. **구조적 단일 결합**: 317라인 Repository 90+메서드 단일파일 + Actions 유일 쓰기 경로 SPOF(§2.5) — 장기 확장성 한계.

### 1.3 가장 강력한 벤치마크 톱3
1. **Koyfin**(상용 터미널 표준: 5,900 filters·500 alerts·KAI citation-passage·advisor custodian sync) — 기능 격차의 절대 기준
2. **domechn/etf-overlap**(동 도메인 OSS: issuer→N-PORT→top10 fallback chain+source transparency+date-drift warning+shareable URL) — ETF 계열 UI/데이터신뢰 직접 차용
3. **dgunning/edgartools**(XBRL standardized statements·TTM·8-K items·N-PORT Fund API·cited answers) — placeholder 펀더멘털 파이프라인 해법

### 1.4 자동 결정 내역 (에이전트 추천값 자율 결정)
- 비교 대상 19개 확정(상용5/OSS6/인접4/실패4) — Phase 2 선정기준 4개 적용, AGPL FinceptTerminal·maybe-finance 배제
- Track 분류: A=기존구조 유지 즉시투입(9건)·B=기능·UX 고도화(7건)·C=구조적 리팩토링(7건) — 임팩트/리스크/비용 자율 배분
- Firecrawl websearch 한도 초과로 webfetch·GitHub MCP 대체; Reddit/Trustpilot 본문 403 → 커뮤니티 피드백 축6은 벤더 큐레이션+구조적 한계로 대체, `미확인` 유지
- Atom Finance 폐쇄는 1차 소스 미확보로 `미확인(폐쇄 정황)` 유지
- 라이선스 미확정 항목(QuantConnect Apache-2.0 badge·domechn LICENSE 미확인) badge 기준 Apache-2.0/MIT로 표기, domechn은 미확인 유지

---

## 2. 종합 비교 매트릭스

| 축 | **현재 프로젝트** | Koyfin | StockAnalysis | SimplyWallSt | Finviz | TradingView | OpenBB ODP | TradingAgents | DSA | edgartools | Lean | domechn | EDGAR FTS | actualbudget |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 스크리너 필터 | 9종+정렬9(DB SQL) | 5,900+ | hundreds/300+ ind | Snowflake 30pt | basic/Elite+20 | 400+ fields 6 scr | SDK query | - | YAML multi-factor | FTS forms/items | - | - | Boolean/NEAR facet | - |
| Alert | 0 | 500(Premium) | 100 Pro | screener alert plan별 | Unlimited Elite | 20→1,000 price | - | - | 6채널 push | cited hosted | - | - | - | - |
| Portfolio | Watchlist only | MyPortfolios→custodian sync | brokerage sync | 10→unl holdings broker 2000+ | 20→500 holdings | Portfolios product | - | - | positions module | - | backtest only | - | - | envelope budgets |
| AI | batch 7-stage Gemini, 대화형 0 | KAI tiers 1x→5x interactive | AI Analyst Pro | Charlie limited | 미확인 | Copilot add-on→Ultimate | copilot product(사) | multi-agent CLI cited | decision dashboard buy/sell | cited answers hosted | - | - | NL 미지원 공식 | - |
| 차트 | lightweight-charts v5 1 pane | advanced graphing | charts | visual reports | interactive free | Supercharts 16/tab | workspace widgets | - | K-line workbench | - | - | - | - | - |
| ETF overlap | weight/count matrix+drilldown slice12 | ETF valuation prem | full holdings Pro | 4 ETF compare %weight+common | full holdings tree | ETF screener | - | - | - | Fund N-PORT API | - | matrix+pair detail+drift warn | - | - |
| filings | SEC 7 issuer hardcode+EDINET today-only+UK/EU stub | Plus filings/transcripts 9,000+ cos | Quartr transcripts | Charlie sources | SEC alert channel | Quartr SEC docs | - | filings tool | announcements | 10-K/8-K/XBRL/13F/Form4/N-PORT 1993+ | - | - | FTS 2001+ exhibits | - |
| 오프라인/PWA | 없음 | mobile apps | iOS/Android 4.9 | apps+chrome ext | 없음 | web/desktop/mobile | desktop | terminal local | desktop electron | library local process | local CLI docker | web | web | local-first SQLite CRDT ✅ |
| 라이선스/가격 | 무료(self) | $39/mo Plus | $6.58/mo Pro | 연간only 14일환불 | $24.96/mo Elite | $12.95/mo Ess | Apache-2.0 OSS | Apache-2.0 | MIT | MIT | Apache-2.0 | 명시없음 all-rights-reserved | 공공 10req/s | MIT free/$2 PikaPods |
| 핵심강점 | compliance 3중·보안 fail-closed·a11y primitives·번들 | data breadth+dashboard | cheap global+AI Analyst | visual snowflake 특허 | speed US-only | charting ecosystem 100M | adapter 표준 multi-surface | cited multi-agent | push 6ch+zero-cost batch | XBRL statements standardization | event-driven modular | transparency UX on-domain | facet+hit-preview | local-first sync CRDT |
| 핵심약점 | 합성봉·auth gap·알림0·단일결합 | API/export 차단·모바일 screener 미제공 | ads free·API 부재 | report 30/mo cap·annual only | US only·dated UI | professional Ultimate only·data add-on | 사청산 stewardship | buy/sell trading 성향 | compliance buy/sell 노출 | hosted 분리 필요 | 트레이딩 도메인 | stars 1 실전검증 낮음 | pre-2001 불가·NL 불가 | 금융 트랜잭션 도메인 |

---

## 3. 차용할 베스트 프랙티스 vs 절대 피해야 할 안티패턴

### 3.1 차용할 베스트 프랙티스 12
1. **데이터 출처·지연·합성 전면 표기**(Finviz delayed 1-min footer·domechn per-fund source/asOf/count/weight-sum/incomplete-reason) — Value Prism 합성봉 무표기 해결
2. **fallback chain 우선순위+라벨링**(domechn issuer CSV→N-PORT→top10 "部分持仓"·edgartools "covers every filing since 1993 no vendor") — Value Prism N-PORT→CSV existing-only silent skip 개선
3. **citation passage UX**(TradingAgents every figure source-marked numbered list·Koyfin KAI "Citations open the exact passage") — AiProvenanceBadge URL slice(0,4) 보강
4. **facet counts+hit-preview modal+CSV export**(EDGAR FTS aggregation top-30·Finding keywords modal·CSV 버튼) — Wire/Screener 결과 facet UI
5. **quota-gated tier 모델**(TradingView Pine scans 30/mo Essential·watchlist alerts 0 until Premium) — 무료 서비스 tier 도입 참고치
6. **local-first sync 상태 가이드 UX**(actualbudget "This File is not a Cloud File"류 알림+reset 복구) — SyncStatusPage read-only 보강
7. **adapter 표준+multi-surface**(OpenBB provider packages·REST/MCP/CLI 4 surface) — Value Prism REST-only에 MCP surface 후보
8. **breaking migration 문서 선행**(edgartools Upgrading 6.0/6.1·OpenBB v4→v5 migration page) — OpenBB v4 단절 반례 교훈
9. **컨트리뷰션 인센티브+스폰서**(Lean $50 credit/PR·edgartools sponsorship "keeps parsers current"·DSA sponsor banners) — OSS 지속성
10. **환불·트라이얼 투명 정책**(Koyfin 30일 100%·StockAnalysis 60일 no-questions) — 유료화 시 참고치
11. **shareable URL state**(domechn `/?etfs=IVV,VOO`·Value Prism ScreenerCompareBar `/compare?figis=` 이미 존재 확장) — ETF pair 공유
12. **WCAG 2.1 AA 차트 a11y plugin**(lightweight-charts Accessibility plugin semantic markup keyboard screen-reader) — S2-05 해결
13. **blind-before-see anti-herding UX**(Estimize blind consensus beat control 80%·contribution intent 3x·herding 문서화) — AI 브리핑/crowd consensus UI에 적용 후보

### 3.2 절대 피해야 할 안티패턴 14 (G4+G1 실측)
1. 수수료 무료화 파괴 대응 실패 단일 수수료 모델(Motif) — 무료 베이스 유지
2. 용어 브랜딩 업계 확산 실패(Motif "motif") — "Prism" 사용자 언어 검증
3. ESG·IPO 분산(Motif Impact/Blue) — allowlist 스코프 엄수
4. PMF 없이 scale($126M/$18M Motif·77k stars OpenBB) — 기술≠수익
5. breaking migration+state 제거 커뮤니티 이탈(OpenBB v4 #6434·Reddit OG terminal) — 하위호환
6. AGPL 라이선스 생태계 위축(OpenBB AGPL→Apache 전환 사례) — Apache/MIT 우선 차용
7. infra layer 수익화 불가(OpenBB 데이터 매각 거부) — 데이터 재판매 외 수익 경로
8. crowdsource 단독 생태계 불가(Estimize 합병) — UGC 도입 시 생태계 전제
9. 참여 hard-gate 급감(Estimize shaming algorithm drop-off) — 게이트 완화 병행
10. opaque enterprise pricing+trial gate(Sentieo $500/mo·laborious access·finger-in-the-air pricing) — 개인 시장 상실(Koyfin wedge 6-25x 가격 갭)
11. **be-the-everything platform**(OpenBB Kenreich 자인 "We tried to be the everything when most companies were looking for just one workflow solution") — one workflow 집중
12. **스타/커뮤니티 규모를 상업 검증으로 오인**(OpenBB 72-77k stars≠revenue·Motif 350k customers≠paying) — workflow당 willingness-to-pay 측정
13. **free artifact deprecate**(OpenBB v4 state 제거·scraped-data 미이관 #6434 커뮤니티 revolt) — OG artifact 생존+port 원칙
14. **VC home-run 자금 대 lifestyle revenue**(Motif $126M vs $3.6M/yr·$18M discretionary) — burn 정합

---

## 4. 고도화 청사진 To-Be Upgrade Plan

### Track A — 즉시 투입·고임팩트 (기존 구조 유지)

**A1. 합성 데이터 전면 표기 + 시드봉 운영 가드**
- [벤치마크 출처] domechn/etf-overlap README source-transparency per fund + Finviz elite FAQ delayed labeling / S3-01(S6-02) 운영 실측
- [현재 문제점] `src/worker/db/bootstrap.ts:403-445` ensureBarsForListing 합성 INSERT 프로덕션 가드 없음, `seedData.ts:2258-2313` endDate 2026-12-04 하드코드, UI/API 합성 표기 0건(38/45종목)
- [구현 방안] (1) `generateDeterministicBarsForListing` 호출 전 ENVIRONMENT===production && !mock env → 404/dataStatus:"synthetic" 응답으로 전환 또는 명시적 synthetic 플래그 컬럼 추가; (2) bars 응답·차트 푸터에 `dataStatus` 뱃지; (3) seed endDate 제거→ TwelveData backfill 완료 시까지 "데이터 없음" 표시
- [기대 효과] 데이터 신뢰 복구(검수 Blocker 해소), SEO·이탈 방지
- [리스크/Breaking] API 응답 shape 변경(클라이언트 호환 유지 필드 추가만) → Low breaking; seed 테스트 3건 영향(static-audit L60-80)

**A2. soft 404 noindex 처리**
- [출처] S3-04/S6-03 실측 / TradingView accessibility·SEO 사례
- [문제] `wrangler.jsonc:22` not_found_handling SPA → 미존재 경로 HTTP 200
- [방안] Worker 미들웨어에서 비-API 미존재 SPA 경로 감지 → 404+X-Robots-Tag noindex, 또는 Cloudflare Rules; NotFoundPage 렌더링 유지
- [효과] 검색엔진 soft 404 제거 [리스크] SPA 라우트 정상 경로 오탐 주의(테스트 추가)

**A3. CLS 예약 레이아웃**
- [출처] S4-02/S6-05 실측 CLS 0.221/0.141/0.112 / lightweight-charts perf docs
- [문제] AsyncState 스켈레톤 높이 불일치·footer 비동기 삽입·grid min-height 미예약(`AppShell.tsx` footer.border-t mt-10 py-4)
- [방안] 카드 높이 상수 일치(min-h 예약), footer 초기 레이아웃 하단 고정, 차트 360px 고정 이미 존재 유지+grid min-h 추가
- [효과] CLS <0.1 [리스크] Low

**A4. CSP Analytics 비컨 허용/비활성 결정**
- [출처] S6-04 콘솔 CSP 차단 2건 실측 / securityHeaders.ts:37-58
- [방안] CF Web Analytics 유지 시 script-src/connect-src static.cloudflareinsights.com 허용+인라인 해시 추가(static-audit hash 테스트 갱신 필수) 또는 CF 자동 주입 비활성화
- [효과] 수집 0→정상, 콘솔 에러 제거 [리스크] CSP 약화(보안 테스트 갱신)

**A5. a11y 대비·터치타겟 핫픽스**
- [출처] S2-01/02/03 실측 4.40:1·3.56:1·52개 24px 미달
- [방안] index.css muted #52525B 이상 4라우트, treemap 타일 명시 color, min-h-6/min-w-6 일괄(DataTable 정렬버튼·체크박스·별버튼)
- [효과] WCAG AA 통과 [리스크] Low(디자인 토큰 변경)

**A6. hardcoded 영문 UI i18n 이관 40+건**
- [출처] 클라이언트 전수 스캔(AppShell SEO meta description L152-168·BrandLockup `Value Prism` ShellChrome L140·locale EN/KO L228·AnchorEtfTable TER/AUM/P/E/P/B 헤더 L38-41·HoldingsTable P/B L51·PeersTable P/B L41·ValuePrismChart `vs {etf} (%)` L732-733·O/H/L/C/Vol L88-95·ScreenerToolbar 'USD (ECB FX)' L77·ScreenerTable `= £` L191·StockDetailTabs `$..M` L112·OverlapMatrix `∩` L166·auth 에러 문자열 전수 auth.tsx L86/125/145/165·CATALYST_FILTERS pulse.constants L5-13·WireFilters catalyst L68-75) 외 20건 포함 총 40+건(클라이언트 전수 스캔 실측) + S2-04
- [방안] 키 이관+static-audit ALLOWED_PHRASES 확장(44→필요시)로 회귀 방지; KO_BRIEFING_TEXT exact-match map → 번역 파이프라인 or fallback 표시
- [효과] EN/KO parity 유지(489/489) [리스크] 테스트 갱신

**A7. sync/health degraded 고정 해소**
- [출처] S6-01 `routes/sync.ts:167` hasOpenFigi:false hardcode
- [방안] openfigi를 notConfigured→n/a 분리 overallStatus 제외 또는 배치 헬스 이관
- [효과] 모니터링 정상화 [리스크] Low

**A8. 인증 엣지 핫픽스(빈바디 400·Rate limit·Origin)**
- [출처] S3-02/S3-03/S4-03 실측 + CSRF same-site 차단(`csrf.ts:64-70`)
- [방안] AuthSessionBodySchema 필수필드 승격(default 이메일 제거), POST /api/auth/session+watchlist에 rate limit(per-IP KV) 추가, Origin 검증, upsert 상한, 교차사용자 격리 테스트 추가(integration api.test.ts 확장)
- [효과] 인가 격차 Top3 해소 [리스크] 데모 플로우 영향(테스트 3건)

**A9. HSTS·OG 이미지·www 정렬**
- [출처] S6-07(S6 헤더 180일 vs 365일)·S4-05 og:image 0건·S6-06 www ENOTFOUND
- [방안] CF zone HSTS 31536000 정렬 or 상수 180일 하향 단일화; og:image 1200×630 추가; www 불필요 문서화
- [효과] 헤더 정합·소셜 카드 [리스크] Low

### Track B — 핵심 기능·UX 고도화 및 차별화 (경쟁작 약점 공략)

**B1. 알림 시스템 MVP(Watchlist·Screener match)**
- [출처] Koyfin Premium 500 alerts watchlist alerts(`/pricing/`)·Finviz Elite unlimited email+push screener match(`/elite/`)·TradingView 20→1,000 tiers·DSA 6채널 push
- [문제] `watchlist_items` 필터용뿐 알림 0(`01 §1.3-1`)
- [방안] KV 알림 큐+GitHub Actions 배치 발송(email webhook) 또는 Worker email binding; impersonal wording(compliance.ts 패턴 강제); screener match notification 신규 SQL 뷰
- [효과] 이탈트리거 Top2 해소·watchlist 활성화 [리스크] migration 0008 alerts 테이블 Breaking(신규)·개인화 발송 규제 준수(Publisher's Exclusion 필터 필수)

**B2. 포트폴리오 트래커 MVP(CSV holdings import)**
- [출처] SWS free 1 portfolio 10 holdings broker sync 2,000+·StockAnalysis brokerage sync·Koyfin MyPortfolios
- [방안] holdings CSV import→positions 테이블+기존 POST /api/etfs/xray 연동(가상 allocation 재현) + equity curve 12mo
- [효과] Compare/X-ray 사용자 맥락 확장 [리스크] migration 0008 Breaking·데이터 라이선스(재배포 금지 아날로그 확인)

**B3. ETF overlap drilldown 고도화(domechn 패턴)**
- [출처] domechn pair detail counts+date-drift warning+shareable URL·SWS up to 4 ETFs %weight+common stocks
- [문제] OverlapMatrix sharedHoldings slice(0,12) silent cap·MAX_SHARED_HOLDINGS 15 backend cap(`analytics.ts:26`)·asOf date-drift 경고 없음·pair 공유 URL 없음
- [방안] cap 해제+가상화(1000 rows StockAnalysis 참고), pair detail counts 양방향, date-drift warning 뱃지, `?etfs=` 공유 라우트, source/asOf per-ETF 라벨(allowlist attribution notice 유지)
- [효과] ETF 계열 경쟁력(Finviz US-only·SWS 유료 대비 무료 차별화) [리스크] Low-Medium API projection 변경

**B4. filings 검색 UX(EDGAR FTS 패턴)**
- [출처] EDGAR FTS facet aggregation top-30·hit-preview modal·CSV export·show-columns(실측)
- [문제] Wire filings regime/docCode 필터만, 결과수 facet 없음, hit 위치 미리보기 없음
- [방안] filings FTS5 전문검색(현재 securities_fts만) 신규 FTS5 마이그레이션+facets(counts) API+hit-preview modal+CSV
- [효과] Sentieo Document search 급 기능 무료 제공 [리스크] migration Breaking·저장 규제(본문 미저장 유지)

**B5. AI citation passage UX(배치 산출물)**
- [출처] TradingAgents every figure source-marked·Koyfin KAI citations open exact passage·edgartools hosted "every answer cited to its filing"
- [문제] aiProvenance URL slice(0,4) badge·pipeline template aiSummary provenance hardcoded model(`pipeline.ts:866-904`)
- [방안] ValueTrapCard/briefing bullets figure-level citation span→sourceUrl deep-link(sec.gov Archives/edgar/data/{cik}/{adsh} fragment), provenance modelId 실제 호출 모델 기록(modelUsed 반환 이미 있음 `withModelCascade` result.modelUsed)로 정정
- [효과] EU AI Act Art.50 실효성·신뢰 [리스크] Low(저장 구조 확장)

**B6. screener saved screens·preset share**
- [출처] Finviz 5 presets free/200 Elite saved·TradingView 1 saved screen free gate·Koyfin unlimited Plus
- [방안] users.saved_screens JSON 컬럼(0008)+URL share slug; presets 6종 유지 server-side
- [효과] 재방문·Lock-in [리스크] migration Breaking

**B7. 모바일 웹 반응형 심화(앱 보류)**
- [출처] Koyfin mobile 로드맵 filings/screener "Up next" 갭·SWS/StockAnalysis 앱 4.6-4.9
- [방안] PWA manifest+터치 44px 주요조작(S2-03 후속)·모바일 nav drawer(현재 horizontal-scroll)
- [효과] 모바일 사용자층 [리스크] Low-Medium

### Track C — 구조적 리팩토링·성능 스케일링 (장기)

**C1. Repository 분할(ports)**
- [출처] OpenBB provider package 표준화·Lean modular plug-in points
- [문제] `repository.ts` 317라인 90+메서드 단일 결합+no-DB fallback SQL 중복
- [방안] domain repositories(Securities/Holdings/News/Filings/Sync) interface 분리, 공통 chunk/batch 유틸 공유, fallback→테스트 전용 mock으로 격리
- [효과] 유지보수·테스트 격리 [리스크] 내부 Breaking(public API route 호출 7곳 수정)

**C2. 쓰기 경로 SPOF 완화(Worker cron heartbeat+repair route)**
- [출처] OpenBB multi-surface·Lean CLI local backtest
- [문제] Actions 유일 쓰기(`index.ts:88-92`) cancel-in-progress 중단 리스크(§2.5-4)
- [방안] Worker scheduled() no-write heartbeat `/api/sync/status` staleness 알림 강화; workflow retry idempotency(stage cursor KV 이미 존재 확장); SYNC_ADMIN_TOKEN 보호 POST repair 엔드포인트 선택(보안 테스트 연동)
- [효과] 복구 경로 확보 [리스크] 보안 표면 증가(테스트 404 단언 갱신 필수)

**C3. 캐시/CDN 계층+오프라인 PWA**
- [출처] actualbudget local-first SQLite+CRDT·lightweight-charts "you fetch the data library never requests anything" lazy-load 패턴
- [문제] client apiCache 메모리 only(reload 소실)·L2 KV write quota bypass 고카디널리티·오프라인 0
- [방안] Cache Storage/localStorage 영속 TTL 캐시+PWA precache shell(SyncStatusPage offline 뷰), bars lazy-load subscribeVisibleLogicalRangeChange prepend(EDGAR size 100 pagination 참고)
- [효과] 체감 속도·오프라인 복원 [리스크] Medium(서비스워커 CSP worker-src 허용)

**C4. Gemini Batch API 전환(dead orchestrator 복구)**
- [출처] OpenBB v4→v5 migration·edgartools upgrade docs breaking 선행 원칙
- [문제] `batchWorker.ts GeminiBatchOrchestrator submitTriageBatch` never invoked(tests only)·per-article 3 calls concurrency 4
- [방안] news_gemini stage를 Batch API JSONL(buildTriageBatchJsonl 이미 50%-discount 설계 `triage.ts:57-76`)로 전환, withDeadline 90s 유지, 실패 시 per-article fallback 병행
- [효과] quota 50% 절감·stage 시간 단축(Stage4 latency -60% 테스트 주장 L1349) [리스크] Medium Breaking(stage 결과 포맷)

**C5. D1 FK/인덱스 정합 마이그레이션 0008**
- [출처] static-audit bootstrap-parity·migrations 실행테스트 0건 공백(§4.5)
- [문제] rebalancing_diffs.security_id FK 부재+인덱스 0건·FK CASCADE 0건·PRAGMA foreign_keys 미설정
- [방안] 0008 FK 추가+CASCADE 정책+idx_rebalancing_security+PRAGMA foreign_keys=ON(workerd/node:sqlite 테스트 추가)
- [효과] 참조 무결성 [리스크] migration Breaking(운영 적용 순서)

**C6. dead code 정리(forensic_audits/GeminiBatch dead paths)**
- [출처] worker-bundle eager <180kB guardrail·static-audit
- [문제] forensic_audits 테이블 orphan(bootstrap.ts:110)·EodhdAdapter.getDailyBars twelvedata 호출 버그(`market-data/index.ts:410`)
- [방안] forensic_audits 제거 또는 wire(모델 감사 재활용 시), EodhdAdapter.getDailyBars eodhd 엔드포인트 정정+prod 게이트 유지
- [효과] 번들/결합도 [리스크] 테스트 갱신

**C7. 관측성 강화(run-level modelUsed·stage trace)**
- [출처] S6-08 지표 불일치(`/api/health` deterministic-fallback vs sync/health live-api)
- [방안] SyncRunRecord에 modelUsedPerTask 기록·`/api/health` 배치 최신 실행 참조 통일·OpenTelemetry traces 이미 enabled(wrangler observability) 활용 stage durationMs 이미 존재
- [효과] 운영 디버깅 [리스크] Low

---

## 5. 검증된 1차 출처 목록

### 공식 문서/페이지(webfetch 실측)
- https://www.koyfin.com/pricing/ · /features/ · /kai/ · /data-coverage/ · /mobile-app/ · /help/faq/can-i-download-data/ · /help/faq/can-i-get-the-data-via-api/ · /help/faq/is-your-data-live-or-delayed/ · /help/faq/where-do-you-get-your-data/ · /compare/sentieo-alternative/ · /compare/atom-finance-alternative/ · /compare/finviz-alternative/
- https://stockanalysis.com/pro/ · /home/ · /data-sources/ · /about/ · /help/faq/api-access/ · /help/faq/response-time/ · /ai-policy/
- https://simplywall.st/plans · /features/stock-screener · /features/etf-analysis · /features/ask-charlie · /terms-and-conditions · support.simplywall.st articles 10072135570063·10016088886543
- https://finviz.com/elite · /screener/stocks?v=111 · /blog/finviz-charts-are-now-free-chart-any-stock-no-subscription-needed/
- https://www.tradingview.com/pricing/ · /features/ · /data-coverage/ · /us-markets-bundle/ · /lightweight-charts/ · /accessibility/ · /support/folders/43000561752-shortcuts-and-tips/
- https://www.sec.gov/edgar/search/efts-faq.html · /edgar/search/ · /os/accessing-edgar-data · /edgar/browse/elp-faq.html · efts.sec.gov/LATEST/search-index API 실측(948ms/210ms/286ms, _shards 50, size 100, agg top-30)
- https://tradingview.github.io/lightweight-charts/ (docs 5.4·plugins 19·LayoutOptions attributionLogo default true) · raw.githubusercontent.com lightweight-charts LICENSE/NOTICE/README · github.com/tradingview/lightweight-charts/issues reactions sort ( #50 160·#621 20·#699 13·#1875 9·#1437 )
- https://actualbudget.org/docs/getting-started/sync · /docs/faq · /docs/install/ · github.com/actualbudget/actual (MIT LICENSE.txt·DESIGN.md·packages/crdt) · samw.dev/2024/07/01/actual-for-ynab.html
- GitHub 저장소 실측: github.com/openbq-org/OpenBB(77.0k·Apache-2.0·README) · github.com/TauricResearch/TradingAgents(127.4k·Apache-2.0) · github.com/ZhuLinsen/daily_stock_analysis(78.8k·MIT·README) · github.com/dgunning/edgartools(3.0k·MIT·README) · github.com/QuantConnect/Lean(23.2k·Apache-2.0 badge) · github.com/domechn/etf-overlap(README) · github.com/actualbudget/actual
- 실패 사례: riabiz.com/a/2020/4/22/… · riabiz.com/a/2013/3/11/a-microsoft-alum-stomps-into-the-ria-business… · riabiz.com/a/2020/5/7/to-leapfrog-ahead-in-direct-indexing-schwab-to-buy-motif-technology… · riaintel.com/article/b1l7y2mms7l2sz/motif-a-portfolio-management-fintech-firm-suddenly-closes · riaintel.com/article/b1l903r13k14s2/the-market-collapse-didnt-kill-motif… · wealthmanagement.com/financial-technology/motif-thematic-brokerage-platform-to-close · investmentnews.com/fintech/motif-investing-closes/191780 · accessipos.com/motif-investing-what-happened · wealthtechtoday.com/2020/05/01/waiting-for-the-other-shoe… · f2strategy.com/insight/motifs-shutdown-seen-as-tip-of-the-iceberg · bizjournals Motif · etf.com Motif · extractalpha.com/2021/05/11/estimize-merger · extractalpha.com/estimize · blog.estimize.com/post/133094378977 · blog.estimize.com/post/127580050602 · blog.estimize.com/post/114080286787 · blog.estimize.com/post/190499293342 · ibkrcampus.com/campus/ibkr-quant-news/estimize-part-one-the-wisdom-of-crowdsourcing · ibkrcampus Part Two give-to-get · ibkrcampus Part Three AI · estimize.com/about · wrds-www.wharton.upenn.edu Estimize · interactivebrokers.com/campus series · openbb.co/blog/openbb-belongs-to-everyone · openbb.co/blog/sunsetting-openbb-terminal-why-how-and-what-now · openbq.org · finos/community#445 · github.com/openbq-org/OpenBB/issues/6434 · reddit.com/r/openBB/comments/1elj3xh(본문 403 미확인) · x.com/didier_lopes/status/2092274517498347648 · x.com/openbb_finance/status/2092275555408269796 · didierlopes.com/blog/openbb-is-shutting-down-and-going-open-source · rebellionresearch.com/openbb-winds-down-as-a-company… · llmquant.substack.com/p/72000-stars-no-sustainable-business(본문 paywall 일부) · ossfunded.org/news/openbb-winds-down… · consultance.ai/blog/bloomberg-terminal-alternative-open-source-2026 · newsaitalk.com/openbb-ai-finance-terminal · docs.openbb.co/odp/python/migration-from-v4
- 제3자 실측(websearch 결과, Firecrawl 한도 전 확보): dombey.capital Koyfin vs StockAnalysis/SWS · novnyx.com · saaspicks.org · nooktool.com · stockresearchhub.com · bestaistocktools.com · insigtrade.com · investopedia.com best-stock-screeners · valuemarkers.com · finrep.ai · datasmartinvest.com · farsideresearch.com · fedlaws.org · edgrapi.com · younesa.com · geminiq.com · aistockpickerapp.com · walletinvestor.com · dollarscout.net · techrivaro.com · financialtalkshow.com

### 프로젝트 내 1차 소스(코드베이스)
`src/**` 전수, `migrations/0001-0006`, `tests/**`, `scripts/*`, `.github/workflows/*`, `docs/IMPLEMENTATION_PLAN.md`, `reports/value-prism_step{1..6}_report.md`(기존 사용자 작업 인용)

> 산출물: `docs/benchmark-report/01-as-is-baseline.md`·`02-discovery-and-selection.md`·`03-deep-dive-analysis.md`(인덱스)+`03a-commercial.md`·`03b-opensource.md`·`03c-adjacent.md`·`03d-failures.md`·`00-FINAL-REVIEW.md`
