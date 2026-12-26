# 01. As-Is Baseline — 현재 프로젝트 정밀 진단 (Value Prism)

> 조사 일자: 2026-12-26 | 기준 커밋: main @ 6b42f70 (워킹트리 클린, origin/main 동기)
> 본 파일은 Phase 1 산출물이다. 모든 근거는 실제 파일 경로·라인 번호·실측 값을 인용한다. 추측 항목은 `미확인`으로 표기한다.

---

## 0. 조사 범위 및 방법

- 대상 저장소: `C:\Users\qqeew\Projects\value-prism` (Cloudflare Workers + D1 + KV + React SPA)
- 읽기 전용 분석. `src/`, `migrations/`, `tests/`, `scripts/`, `.github/workflows/`, `docs/IMPLEMENTATION_PLAN.md`, `reports/*.md` 전수 스캔
- 기존 검수 리포트(`reports/value-prism_step{1..6}_report.md`)의 실측 결함을 Baseline 결함으로 통합(단, 해당 리포트들은 기존 사용자 작업이므로 인용만 하고 수정하지 않음)
- 외부 조사(Phase 2~3)는 본 Baseline을 기준으로 후보 선정

---

## 1. 제품 정의 및 실제 기능 인벤토리

### 1.1 제품 정의 (선언 vs 구현)

- 선언(`docs/IMPLEMENTATION_PLAN.md:1-8`): MSCI World 23개 선진국 시장 7대 앵커 가치 ETF(IWVL, XDEV, EFV, VLUE, VTV, DFIV, AVDV) 공개 보유종목 합집합 추적, 다중 거래소 시세·환율·1차 규제 공시·중복 제거 촉매 뉴스·Gemini AI Value-Trap 진단 통합 기관급 리서치 웹 터미널
- 4대 가치 스펙트럼(Sector-Relative / Deep Absolute / Small-Cap / Cap-Weighted), 7-ETF 동시 편입도(Consensus Overlap), Piotroski F-Score 9대 시그널, AI Value Thesis vs Value Trap 진단으로 "분광(Prism)" 분석이 핵심 주장
- 실제 코드 기준 스코프(7개 앵커 ETF 중 실시간 홀딩스 소스가 존재하는 것): SEC N-PORT 5종(VLUE, EFV, VTV, DFIV, AVDV — `src/worker/services/universe/secNportAdapter.ts:15-21`), iShares 공개 CSV 3종(IWVL·EFV·VLUE — `src/worker/services/universe/etfHoldingsIngestor.ts:42-46`), **XDEV는 실시간 홀딩스 소스 없음**(`pipeline.ts` 0A/0B 커버리지 외; `ANCHOR_ETF_CSV_SOURCES`의 XDEV csvUrl은 DWS 웹페이지 — `etfHoldingsIngestor.ts:59-67`)
- 유니버스 실측: 45종목 시드(`tests/unit/static-audit.test.ts:60-62` `SEED_SECURITIES.length >= 45`, 23/23 국가 커버), 운영 `/api/health` universeAudit 45 securities / 0 non-allowlisted / 23 countries / 45 FTS(`reports/value-prism_step3_report.md:20`)

### 1.2 실제 기능 인벤토리 (라우트·엔드포인트 기준)

SPA 라우트 8개(`src/client/App.tsx:50-59`): `/` Pulse(정적 import), `/screener`, `/compare`, `/stocks/:figi`, `/etfs`, `/etfs/:ticker`, `/wire`, `/sync`, `*` NotFoundPage(모두 React.lazy)

Worker API 21개(`src/worker/routes/*` 전수 grep): GET 16 / POST 3 / DELETE 2 / PUT·PATCH 0
- system: `GET /api/health`(`routes/system.ts:14`), `GET /api/pulse`(`:55`)
- etfs: `GET /api/anchor-etfs`(`etfs.ts:10`), `GET /api/etfs`(`:16`), `GET /api/etfs/overlap`(`:64`), `POST /api/etfs/xray`(`:80`), `GET /api/etfs/:ticker`(`:127`)
- securities: `GET /api/compare`(`securities.ts:9`), `GET /api/search`(`:40`), `GET /api/stocks/:figi`(`:74`), `GET /api/stocks/:figi/bars`(`:140`)
- screener: `GET /api/screener`(`screener.ts:18`)
- wire: `GET /api/wire`(`wire.ts:5`)
- account: `GET /api/auth/me`(`account.ts:16`), `POST /api/auth/session`(`:40`), `DELETE /api/auth/session`(`:111`), `GET /api/watchlist`(`:117`), `POST /api/watchlist/:figi`(`:125`), `DELETE /api/watchlist/:figi`(`:135`)
- sync(read-only): `GET /api/sync/status`(`sync.ts:48`), `GET /api/sync/health`(`sync.ts:99`)

기능 매트릭스(동작 기능 vs 미완성):
| 영역 | 동작 기능 | 미완성·임시 처리 |
|---|---|---|
| Pulse(`/`) | 세션 시계·FX 스트립·KPI 스트립·트리맵·AI 로테이션 브리핑 카드·MoversGrid·CatalystWire·RecentFilings(`PulsePage.tsx:42-89`) | 트리맵 타일 a11y(S2-05), CLS 0.221(S6-05) |
| Screener | 23국가·10섹터·3리전·5스타일·7ETF·F-Score·오버랩 필터, 정렬 9종, CSV export, 프리셋 6종(`screener.constants.ts:6-36`), 페이지 25(`:7`) | placeholder fundamental 컬럼(S3/S6 합성 데이터), 터치타겟 52개 미달(S2-03) |
| Compare | 2~4 FIGI 비교(`routes/securities.ts:23`), ValuationMatrix·SignalAndEtfMatrices | 커스텀 포트폴리오 비교 불가(고정 FIGI만) |
| Stock Workbench(`/stocks/:figi`) | 차트(v5 Candlestick+Histogram+markers), 피어테이블, ValueScorecards, FactorRadarCard, ValueTrapCard, ThesisBadge | bars 합성봉 38/45(S3-01), 차트 범위 1M/3M/6M/1Y만(`middleware/cache.ts:62-64`) |
| ETFs(`/etfs`) | 앵커ETF 리본, 섹터 노출, ConsensusAndRebalancing, OverlapMatrix, PortfolioXRayCard(POST xray) | XDEV 홀딩스 공백(§1.1), UK_RNS/EU_ESAP 필터는 시드만(`ukEuAdapters.ts:15-45` stub) |
| Wire(`/wire`) | 뉴스 클러스터(48h cosine≥0.86), 4레짐 공시, PipelineStatusStrip | 실시간 스트리밍 없음(배치 완료 후 조회), Marketaux 25/day hard cap(`marketauxAdapter.ts:21-36`) |
| Sync(`/sync`) | SyncSummaryCards·SourceCard·RunHistory·QuotaPanel(read-only) | `/api/sync/health` degraded 고정(S6-01: `hasOpenFigi:false` hardcoded `sync.ts:167`) |
| Auth/Watchlist | HMAC 세션 쿠키, Watchlist CRUD | 크로스유저 격리 결함(S3-03), 빈바디 시드세션(S3-02) |

배치 파이프라인 7단계(`src/worker/services/sync/stages.ts:3-10`): etf_holdings → fx_ecb → quotes → filings → news_gemini → value_trap_refresh → daily_briefing. GitHub Actions(`sync-daily.yml` Mon-Fri 06:00 UTC, `sync-ishares-csv.yml` 06:30 UTC)에서만 실행, Worker는 read-only(`src/worker/index.ts:88-92`).

### 1.3 빠져 있는 핵심 사용자 흐름 (경쟁작 대비 Gap 후보)

1. **재무제표/펀더멘털 원본 수집 파이프라인 부재**: `pipeline.ts:422-472` CSV 신규 종목 합성 시 `fwdPe:12.0, pbRatio:1.4, evToCfo:8.0, fcfYieldPct:6.5, piotroskiFScore:6` 하드코드 주입. XBRL/SEC 재무 데이터 수집 로직이 없음(secEdgarAdapter는 Form4/공시 목록만). Screener valuation 컬럼(fwdPe·pbRatio·evToCfo·fcfYieldPct·shareholderYieldPct·piotroskiFScore)은 시드 상수+합성값 의존
2. **인터랙티브 AI 흐름 전면 제거**: Copilot·스트리밍 진단 없음(AGENTS.md rule 3). AI는 평일 배치 내 3단계(news gate/triage/embedding) + value_trap 3종 + briefing 1종만. 사용자 요청형 AI 리서치 불가
3. **알림·모니터링 흐름 부재**: Watchlist 기반 알림(이메일/푸시) 없음. `watchlist_items`는 필터용(`migrations/0004`)
4. **포트폴리오 트래킹 부재**: 사용자 커스텀 포트폴리오 보유량·수익률 추적 없음(`/api/etfs/xray`는 가상 allocation 일회성 POST)
5. **히스토리컬 백테스트·리포트 생성 부재**: export CSV only(`screener.export`), PDF/공유 리포트 없음
6. **오프라인·PWA 부재**: 매니페스트 없음(public/ 확인 필요 → `미확인`), React.lazy 코드스플리팅만
7. **다국가 공시 UK/EU 2027 목표**: `ukEuAdapters.ts:17,33` fcaMiraTargetYear=2027 / publicApiLaunchTarget='2027-07' — 현재 wire의 regime 필터 UK_RNS/EU_ESAP는 시드 데이터만 반환

---

## 2. 아키텍처 및 기술 스택

### 2.1 스택

| 계층 | 기술 | 근거 |
|---|---|---|
| 엣지 런타임 | Cloudflare Workers + Workers Static Assets, compatibility 2026-12-06 + nodejs_compat | `wrangler.jsonc:3-6` |
| API | Hono 4.x + Zod 4 | `package.json:20,26` |
| DB | Cloudflare D1(SQLite) + FTS5(`securities_fts`) | `wrangler.jsonc:31-38`, `migrations/0003_indexing_fts5.sql` |
| KV | VALUE_PRISM_KV(시세 fan-out 캐시, RPD 카운터, http-cache L2) | `wrangler.jsonc:39-44` |
| Frontend | Vite 8 + React 19 + React Router v7 + TS strict + Tailwind v4 + lucide-react + lightweight-charts 5.4 | `package.json` |
| AI SDK | @google/genai 3.11 Interactions v1 + Decisions v1beta | `package.json:19`, `client.ts:41-49` |
| 배치 | GitHub Actions 직접 D1/KV REST(`scripts/run-sync-direct.ts` + `cf-rest.ts`) | `.github/workflows/sync-daily.yml` |

빌드 실측(`reports/value-prism_step4_report.md:26`): Worker 546,847B; client react-vendor 262,875B(gzip 83.50kB), charts-vendor 185,839B(gzip 60.02kB), index 61,753B, 라우트 청크 12~35kB, CSS 34,231B. 500kB 초과 청크 0건.

### 2.2 데이터 모델/스키마

- 마이그레이션 0001~0006(`migrations/`): 12개 핵심 도메인 테이블(0001_init), sync_runs 감사(0002), FTS5 + 복합 스크리너 인덱스 4종(0003), users/watchlist_items/forensic_audits(0004), briefings(0005), query indexes(0006) — 상세는 Phase1 subagent 산출 참조(shared/tests 파트)
- 핵심 테이블 스키마 컬럼 수: `securities`(id·shareClassFigi·isin·name·countryCode·region·gicsSector·gicsIndustry·etfOverlapCount·valueStyleTags·piotroskiFScore·piotroskiSignals·fwdPe·pbRatio·evToCfo·fcfYieldPct·dividendYieldPct·buybackYieldPct·shareholderYieldPct·marketCapUsdBillions·dayChangePct·updatedAt) — `src/shared/types.ts` Security + `pipeline.ts:422-456` 합성 객체로 간접 확인
- 뉴스 저장 구조: `news_event_clusters`(헤드라인·ai_summary_bullets·provenance) + `news_source_articles`(title·shortSnippet≤240·canonicalUrl·domain·language·publishedAt) — 본문 컬럼 원천 배제(EU DSM Art.15, `src/shared/compliance.ts:100-105` throw on fullBody)

### 2.3 API/통신 계층

- 미들웨어 체인 순서: 보안헤더 → CSRF → HTTP캐시(L1 60s LRU 100 entry/10MB → L2 KV 300s) — `src/worker/index.ts:34-45`, `middleware/cache.ts:12-16`
- 캐시 키 정규화: path 파라미터 대문자화는 `/api/etfs/*`만, `/api/stocks/:figi`는 미정규화(`middleware/cache.ts:73-87`)
- 개인화 fail-closed: `/api/screener?watchlistOnly` 모든 casing bypass(`middleware/cache.ts:189-193`), `authorization` 헤더 있으면 캐시 bypass(`:218`)
- L2 KV bypass 정책: 고카디널리티 free-form 쿼리 bypass(enum 이외) — KV write quota 보호(`middleware/cache.ts:114-152`)
- CSRF same-site도 차단(`middleware/csrf.ts:64-70`), allowedOrigins 미설정(`index.ts:41` 호출 인자 없음)
- 에러: notFound JSON 404, onError 500 message-redacted 로그(`index.ts:49-71`)

### 2.4 의존성 및 결합도

- 저장소 317라인 클래스 `ValuePrismRepository` 90+개 메서드 단일 파일 결합(`src/worker/db/repository.ts`), no-DB seed fallback 로직 SQL 중복 구현(예 `:420-449`)
- 어댑터 8종 단일 파이프라인 의존(`pipeline.ts:29-57` import 20개)
- **EodhdAdapter.getDailyBars가 twelvedata.com 호출**(`market-data/index.ts:410-412`) — 복사-붙여넣기 결함
- 프랭크푸르터 ECB 단일 엔드포인트 + silent seed fallback(`frankfurter.ts:90-100`), corrupt KV `JSON.parse` 미가드(`frankfurter.ts:40`)
- docs-코드 드리프트: IMPLEMENTATION_PLAN.md:44,92,141(`POST /api/jobs/sync`, SYNC_ADMIN_TOKEN 503) vs 실제 없음(`index.ts:88-92`, `routes/sync.ts:12-16`)
- 크론 문자열 3중 하드코드(`routes/sync.ts:76`, `:161`, workflows) — 공유 상수 없음
- 단계 순서 불일치: stages.ts vs sync-daily.yml default stage order(`sync-daily.yml:14,55`)

### 2.5 구조적 한계 (SPOF)

1. **GitHub Actions가 유일한 쓰기 경로** — Worker cron 없음, POST 트리거 없음. Actions 중단 시 무기한 stale + 복구 불가(`index.ts:88-94`)
2. 단일 D1 DB + 단일 KV(`wrangler.jsonc:35,42`), deploy마다 remote migration 적용(`deploy.yml:79`)
3. `cancel-in-progress: true` concurrency group(`sync-daily.yml:21-22`) — 수동 dispatch가 정시 배치를 중단시키면 단계 간 비트랜잭션 부분 상태 가능
4. Marketaux 25/day hard cap 공유(`pipeline.ts:970-973` 코멘트) — UTC일 기준 1회 수동 dispatch가 정시 배치 기아 가능
5. TwelveData `null`(quota) 반환이 해당 run chunk 전체 중단(`market-data/index.ts:283` 코멘트), 커서 다음 run 재개(`pipeline.ts:681-683`)
6. Gemini KV 카운터 per-isolate 메모리 하이드레이션 + run 종료 flush(`client.ts:129-158,206-221`) — 중복 run 동시 실행 시 이중 카운트 가능성
7. `sync:latest` KV 24h TTL 덮어쓰기(`pipeline.ts:1250`)
8. SEC EDGAR User-Agent `@` 미포함 시 N-PORT 스테이지 전체 silent skip(`pipeline.ts:244`, `secEdgarAdapter.ts:115-118`)
9. EDINET subscription key URL 쿼리 노출(`japanEdinetAdapter.ts:72`)
10. 프랭크푸르터 3s AbortSignal은 batch wrapper fetchImpl에서 무효화(`frankfurter.ts:50-52`) — 배치 타임아웃 없음

---

## 3. UX/UI 현황

### 3.1 정보 구조(IA)

- 내비 6대 메인 + Compare/Sync 보조: AppShell AnchorRibbon(`src/client/components/layout/AnchorRibbon.tsx`) nav keys: pulse·screener·compare·etfs·wire·search( `locales/en.ts:2-8`)
- `/` Pulse가 정적 진입(홈) — 8개 라우트 중 유일하게 즉시 로드(번들 감사 `client-bundle-audit.test.ts:47-49` createLucideIcon 예외 허용)
- 타이틀/메타는 JS 실행 후 갱신(S4-07): 초기 HTML 모든 라우트 canonical `/`, 동일 title 4,296B 셸
- soft 404(S3-04/S6-03): 미존재 경로 HTTP 200 SPA 셸, noindex 없음

### 3.2 주요 플로우 및 상태 피드백

- 로딩: `AsyncState.tsx:6-19` PageSkeleton(aria-hidden), `App.tsx:35-43` RouteFallback role=status aria-label loadingView, Suspense lazy
- 에러: ErrorState role=alert + onRetry(`AsyncState.tsx:28`), LocalizedRouteErrorBoundary resetKey pathname(`App.tsx:48`), `error.title/body/retry/home` keys(`en.ts:29-32`)
- 빈 상태: EmptyState(`AsyncState.tsx:74`), `common.empty` key
- 낙관적 업데이트: Watchlist 토글 즉시 반영 여부 `미확인`(client subagent 산출 보완 예정)
- 스켈레톤 높이 미일치 → CLS(`S4-02`): `/` 0.221, `/etfs/IWVL` 0.141~0.209, `/wire` 0.112~0.324 실측
- 키보드(실측 grep): Ctrl+K QuickSearch 전역(`useQuickSearch.ts:113-123` `(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'`), Tabs 방향키(`components/ui/Tabs.tsx:76`), combobox ArrowDown/Enter(`useComboboxListbox.ts:91-94`), Escape 다이얼로그 닫기+포커스 복원 3곳(`PipelineStatusStrip.tsx:37-49` quota 패널, `AiProvenanceBadge.tsx:29-49`, `SyncRunHistory.tsx:105-116`) — 전역 단축키 체계 없음(라우트 이동 단축키 1,2,3… 미구현)
- 다이얼로그: native `<dialog>` showModal/close + `cancel` 이벤트 Escape + Tab/Shift+Tab 경계 wrapping focus trap(`components/layout/ModalDialog.tsx:16-102`); QuickSearch combobox role+aria-activedescendant+option groups+sr-only live status announcements+4 empty states(`QuickSearchModal.tsx:83-227`) — a11y 프리미티브 양호, 단 S2-03 터치타겟/대비 결함共存
- i18n: en.ts 489키(`^\s+'[a-zA-Z0-9._]+':` grep 489) ko.ts 489키 parity 실측, key-parity 테스트(`tests/unit/i18n-parity.test.ts`); 하드코딩 영문 11건(S2-04: `ScreenerTable.tsx:214-216`·`ValueTrapCard.tsx` 헤딩 4건·`PipelineStatusStrip.tsx:134`·`AppShell.tsx` FX Reference·`AiProvenanceBadge.tsx:67`)
- 테마: Light Institutional Editorial 기본 + Dark Terminal 1-click, EN/KO 토글(`IMPLEMENTATION_PLAN.md:19`); 다크 본문 대비 18.1:1 통과(S2-26), zinc 라이트 4라우트 muted 4.40:1 미달(S2-01), 트리맵 3.56:1(S2-02)
- 터치타겟: 24px 미만 최대 52개(`/screener`)(S2-03)
- 반응형: 375~1440px 6폭 × 8라우트 가로오버플로 0(S2-22)

### 3.3 디자인 일관성 및 마찰

- Compliance UI 일관: MarketDelayBadge·AiProvenanceBadge(모델 ID·regulation EU_AI_ACT_ART_50), disclaimer/universeNotice in `/api/pulse`(step4:32)
- 마찰 후보(클라이언트 전수 스캔 실측): 트리맵 타일 종목명 누락(title 속성만, S2-05), 차트 모드/기간 버튼 18~20px, ComparePicker X 17×17(S2-03), 정렬 버튼 15px — AI 브리핑 i18n: `BriefingCard.tsx:10-26` KO_BRIEFING_TEXT 하드코딩 map + `locale==='ko' ? (map[text] ?? text)` fallback — 신규 AI 브리핑 영문 그대로 KO 노출(시드 문구만 번역); `keyTakeaways`는 localize 미적용 불일치
- 하드코딩 영문 UI i18n 갭 실측 다수: AppShell SEO meta description L152-168(영어 하드코딩+i18n 미적용), BrandLockup `Value Prism`(ShellChrome L140), locale 버튼 EN/KO(L228), AnchorEtfTable TER/AUM/P/E/P/B 헤더(L38-41), HoldingsTable P/B(L51), PeersTable P/B(L41), ValuePrismChart `vs {etf} (%)`(L732-733)+O/H/L/C/Vol(L88-95), ScreenerToolbar 'USD (ECB FX)'(L77), ScreenerTable `= £`(L191), StockDetailTabs `$..M`(L112), OverlapMatrix `∩`(L166), auth 에러 문자열 전수 영문(auth.tsx L86/125/145/165), CATALYST_FILTERS labels(pulse.constants L5-13), WireFilters catalyst value 하드코드(L68-75) 외 25건 포함 총 40+건(클라이언트 전수 스캔 실측)
- 중복 로직: copy-link 1800ms timer 3곳(ScreenerToolbar L37-44/useCompare L96-105/CompareHeader), ANCHOR_ETFS 재선언(screener.constants L8 vs compare.constants L2), FScore badge ternary(ScreenerTable L211-213) vs binary(ValueScorecards L77-80) 불일치, isTranslationKey fallback boilerplate ~10곳
- silent null/empty: AnchorRibbon 로딩 empty(L23), RebalancingEvents null(L14), ValueTrapCard null(L19), EtfsPage overlap 로딩 미노출(L55), slice caps(OverlapMatrix L180 12·PortfolioXRayCard topHoldings 8·sectorBreakdown 6·countryBreakdown 6·ConsensusAndRebalancing consensus 10·RebalancingEvents 미노출)
- refactor residue: "preserved from the original page" 주석 5곳(usePulse L7/useWire L8/useCompare L10/useEtfsPage L6/useStockWorkbench L7), Option B/C design-system 명칭 잔재(ShellChrome L9-13·PulsePage L13-15·BriefingCard L34-38)
- 테마: prefers-color-scheme 미대응(theme.tsx L18 localStorage만), MarketDelayBadge mount 시 snapshot 시계(갱신 안 됨), ProgressMeter missing-key 영문 fallback(L45-47), t missing key raw key 노출(i18n.tsx L185), formatTranslation params 누락 시 `{token}` 잔류(L83)
- 낙관적 업데이트 사실상 없음: watchlist toggle 서버 echo 후 Set 교체(auth.tsx L162) 실패 시 authError만; compare checkbox setState(ScreenerPage L27-33)가 유일 optimistic UI
- CSP가 Cloudflare Analytics 비컨 차단 → 수집 0(S6-04), 콘솔 CSP 오류 2건

---

## 4. 성능·안정성 병목 후보

### 4.1 렌더링/번들
- React.lazy 7개 라우트 청크 12~35kB, 초기 자산 4~5개로 통제(`client-bundle-audit.test.ts:48-59`)
- CLS 3개 라우트 목표 초과(S6-05), LCP `/` 1,508ms(양호)
- 트리맵 45종목 DOM·차트 마커 렌더링 비용 `미확인`(실측 데이터 없음)

### 4.2 쿼리/네트워크
- 클라이언트 캐시(`src/client/lib/apiCache.ts`): module-global Map, TTL 기본 60_000ms(`:17`), MAX_CACHE_ENTRIES 100(`:18`) 삽입순 오래된 키 선형 eviction(`:94-99`), in-flight dedupe subscriber 카운트+0 시 AbortController.abort()(`:76-131`), prefix invalidation(`:156-165`) — Watchlist 추가 후 `/api/watchlist` GET은 direct fetchJson(비캐시)라 갱신되나, watchlistOnly=true screener URL은 별도 키라 OK; 단 동일 URL 일반 screener 60s stale 가능
- `/api/pulse` 89,736B 단일 응답(S6:25) — 7 ETF+45 treemap+8 clusters+6 filings 일괄; p95 회귀 모니터링 필요
- screener COUNT-first + binding guard ≤98(`repository.ts:2171-2175`), token guard(`:2100-2104`)
- FTS5 prefix AND 토큰(`repository.ts:1861-1865`), LIKE fallback OR 9 binding(`:1882-1912`)
- L2 bypass 고카디널리티 쿼리 → L1만 60s isolate-local 캐시

### 4.3 캐싱
- HTTP L1 60s/L2 300s + stale-while-revalidate 300s(`middleware/cache.ts:12-16`) — 배치 후 purge가 L2만 삭제, isolate L1 최대 60s stale(`middleware/cache.ts:154-158` 코멘트)
- 시세 quote KV 캐시 session-open 900s / close 21600s(`market-data/index.ts:152-155,197-200`)
- FX KV 6h + isolate memo 5min(global fetch only)(`frankfurter.ts:85,20-21,33-34`)
- N-PORT KV 24h(`secNportAdapter.ts:180-190`)

### 4.4 메모리/동시성
- InMemoryCacheStore LRU 100 entry/10MB/1MB entry(`lib/cache.ts:69-71`)
- Gemini WeakMap state per CacheStore instance — per-request store 생성 시 상태 상실(`client.ts:79-96`)
- 뉴스 Gemini concurrency 4(`pipeline.ts:81`), value_trap 3(`:82`), quote fallback 8(`:101`)
- TwelveData credit min cap 7/run default(`pipeline.ts:633`, `quota.ts:3-4` DAILY 700/MIN 7)

### 4.5 에러 복구·테스트 공백
- 단위 125 + 통합 9 전수 통과(`step3:12-13`), Playwright e2e 9/9 — 단, 실측 커버리지 맵: Vitest unit 42파일 **330 it()** + integration `api.test.ts` 1파일 **44 it()**, E2E terminal 18 tests + accessibility 16 call sites(light/dark ×2 실행 17 executions) — `docs/IMPLEMENTATION_PLAN.md:103` "9파일 43테스트"와 큰 drift
- 스키마 실측: 16 CREATE TABLE + FTS5 1 + Index 20개(0001 9+0002 1+0003 4+0004 2+0005 1 unique+0006 3) + FK 10개(전부 단순 REFERENCES, CASCADE 0) + CHECK 1(`users.tier`) — **`rebalancing_diffs.security_id` FK 부재 + 인덱스 0건** Gap
- 테스트 공백: shared 포맷터(`formatCurrencyValue/formatPct/formatMultiple`) 전면 미테스트, piotroski neutral_watch 4~6 전구간 미테스트, migrations SQL 실행테스트 0건(bootstrap vs migration 분기 미검증), UK_RNS/EU_ESAP stub 미테스트, 한글 개인화패턴 미테스트, `enforceImpersonalOutput` 다중발생 첫1건 치환 미테스트
- 공백(기존 검수): auth 빈바디(S3-02), 크로스유저 격리(S3-03), 404 HTTP 계약(S3-04), 합성봉 운영 가드(S3-01), 실 프로바이더 장애주입(step3:43)
- forensic_audits 테이블 Dead(§13.9 worker subagent), GeminiBatchOrchestrator 미연결(`batchWorker.ts` tests only)
- 에러 복구: stage fault-isolation try/catch 전 stage(`pipeline.ts` per-stage), run status completed/partial/failed(`:1227-1229`), `/api/sync/health` storage-degraded path(`sync.ts:116-128`)

### 4.6 보안·운영성 이미 확보된 것 (변경 불필요 영역)
- fail-closed ENVIRONMENT=production default, SESSION_SECRET missing → 503(`index.ts:58-62`), Secure cookie prod only, CSP 이중 적용+정적 감사, secrets Git 미커밋+dist strip 게이트(step4:27-28), SQL injection 0(`step4:29`), hardcoded secret 0(`static-audit.test.ts`)

---

## 5. 기존 검수 리포트 통합 결함 테이블 (Baseline Known Defects)

| ID | 심각도 | 영역 | 위치 | 요약 |
|---|---|---|---|---|
| S3-01 | Blocker | 차트 데이터 정합성 | `routes/securities.ts:140`, `repository.ts:746-763`, `bootstrap.ts:403-445`, `seedData.ts:2258-2313` | 운영 bars 38/45종목 최종봉 2026-12-04 합성(seed endDate 하드코드 `seedData.ts:2263`), UI/API 합성 표기 없음 |
| S3-02 | Major | 인증 | `schemas.ts:4-8`, `account.ts:32-37` | 빈 바디 → 기본이메일 시드세션 200 발급 |
| S3-03 | Major | 인가 격리 | `auth.ts:134-139`, `account.ts:53-62,84-109` | 이메일 SHA userId 서명으로 타 사용자 Watchlist 접근 가능, upsert 무제한 |
| S3-04/S6-03 | Major | 라우팅/SEO | `wrangler.jsonc:22` SPA fallback | 미존재 경로 HTTP 200 soft 404, noindex 없음 |
| S2-01 | Major | a11y 대비 | `index.css:125,158,188,216` | zinc 라이트 muted 4.40:1(4라우트, 47/33/18/9건) |
| S2-02 | Major | a11y 대비 | `ValueTreemap.tsx:41,192-204` | 트리맵 타일 3.56:1 2건 |
| S2-03 | Major | 터치타겟 | `ScreenerTable.tsx:85-146` 외 | 24px 미달 최대 52개 |
| S2-04 | Minor | i18n | `ScreenerTable.tsx:214-216` 외 11건 | 하드코딩 영문 리터럴 |
| S2-05 | Minor | a11y | `ValueTreemap.tsx:181-183,204` | title 속성만 정보, 스크린리더 누락 |
| S6-01 | Major | 모니터링 | `sync.ts:167` hasOpenFigi:false | sync/health degraded 고정 |
| S6-02 | Major | 데이터 신선도 | 시세 단계 credits 0/700, 4 plan-skipped(S6:40) | 실데이터 반영 안 됨(합성) |
| S6-04 | Major | 분석 | `securityHeaders.ts:37-58` | CSP가 CF Analytics 비컨 차단, 수집 0 |
| S6-05 | Major | CWV | AsyncState/AppShell | CLS 3라우트 0.1 초과 |
| S6-07 | Minor | 헤더 | `securityHeaders.ts:67` vs CF zone | HSTS 180일 vs 365일 불일치 |
| S6-08 | Minor | 지표 | `/api/health` geminiMode deterministic-fallback vs sync/health live-api | 지표 소스 불일치 |
| S6-09 | Minor | SEO | `index.html` | OG 이미지 없음, 라우트별 메타 JS 후 갱신 |
| S4-04 | Major | 법무 | 푸터/라우트 | privacy/terms 0건, users 테이블 이메일 저장 |
| S4-05 | Minor | SEO | `index.html:13-26` | og:image/twitter:image 없음 |

---

## 6. 자동 결정 내역 (Phase 1)

- Baseline 스코프: `src/` 전수 + `migrations/` + `tests/` + `scripts/` + workflows + `docs/IMPLEMENTATION_PLAN.md` + 기존 `reports/` 6종 인용 — 기존 코드 수정 없음(임무 규칙 4)
- 결함 우선순위: 기존 검수리포트 실측 Major+ 위주로 Gap 후보 도출(Phase 3 6축 비교의 "현재 프로젝트" 기준으로 사용)
- `미확인` 항목: 오프라인 매니페스트 여부, 낙관적 업데이트 실측, 차트 렌더링 비용 실측, INP/RUM — 외부 참조 비교 시 추측 배제
