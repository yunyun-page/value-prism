# 03c. G3 인접 도메인 베스트 프랙티스 6축 심층 해부 — SEC EDGAR FTS / lightweight-charts v5 / actualbudget / TradingView screener free-model

> Phase 3 하위 파일. 2026-12-26 webfetch 실측. `미확인` 항목 명시. Value Prism 고정값 대조.

---

## 1. SEC EDGAR Full-Text Search (공식) — 규제 공시 검색 UX 베이스라인

### 1-1 기능/엣지케이스
- 연산자(공식 FAQ `https://www.sec.gov/edgar/search/efts-faq.html` 실측): implied AND("neither required nor recognized"); exact phrase 큰따옴표; exclude 대문자 NOT 또는 어두 하이픈(`software -hardware`); OR 대문자; **NEAR() 기본 10 words 이내 + NEAR(5) 정수 지정**; wildcard 어미 `*`만(단어 처음/중간 불가, phrase/boolean 내 미지원); case-insensitive; **자연어 검색 미지원 공식 명시**("Natural language search capabilities are not currently supported")
- 검색 대상 필드: keyword/ticker/company name/CIK/reporter last name 개별·조합; CIK 직접 입력
- 필터 실측(`/edgar/search/` 정적 HTML): More Search Options → filing category + Browse filing types 모달(check/uncheck all/Filter Cancel); Filing Types 풀다운; Date presets **All(since 2001)/Last 10 years/Last 5 years/Last year/Last 30 days/Custom yyyy-mm-dd**(UI에는 Last 10 years 존재, FAQ 본문은 Last 5까지)
- Entity autocomplete drop-down refine(FAQ #faq5); Refine filters Entity/Form/Incorporated in/Principal executive offices located in 집계 doc_count 노출; Show Columns 토글(Filed/Reporting for/CIK/Located/Incorporated/File number/Film number/MA-I Individual); **CSV export 버튼 존재**; pagination 1–10+Next(페이지당 건수 미확인 JS)
- **한계**: pre-2001 불가("all EDGAR filings submitted electronically since 2001", full text=본문+모든 첨부); paper filing FOIA 필요; VPRR PDF scan not indexed(`/os/accessing-edgar-data`)
- Section 16 Forms 3/4: FTS API 실측 `q=gasoline&forms=4` Form4 히트 **18건**(took 210ms), `forms=3` **14건**(took 286ms) → 인덱스 존재·forms 필터 검색됨; "default 제외"는 미확인(company search에 Ownership Forms 3,4,5 Include/Exclude/Only 토글 별도 존재)
- form type filter 정확 개수 미확인(근접: SEC Forms Index 161 items 실측)

### 1-2 UX/UI 패턴
- 결과 테이블 메타데이터 컬럼 중심, "read the document not the result list" — form type link 경유 열람(FAQ #faq3); 리스트 snippet 하이라이트 미확인(JS)
- **Hit preview 모달 실측**: `Finding **users keywords** in filename.html ‹ Previous 1 of 1x2 Next › [Open document] [Open filing] Close` — 검색어 기준 document 내 hit 탐색 UI
- Relevance 불만 공식 인정 FAQ #faq14("did not show up at the top... Why not?") + 피드백 채널 textsearch@sec.gov, enhancement #faq15
- EDGAR Entity Landing Page: sliding panels + interactive filings table **loads 1,000 submissions by default**, instant search/sort/filter, columns add/remove(`/edgar/browse/elp-faq.html`)

### 1-3 아키텍처 (API 실측)
- `https://efts.sec.gov/LATEST/search-index` Elasticsearch 스타일: `_shards total 50 successful 50`, `hits.total.value 10000 relation gte`(브로드 10,000+ 상한), index `edgar_file`, `_source exclude doc_text`, 쿼리 bool.must match_phrase doc_text + filter terms root_forms, from 0 size **100 default**, aggregations form_filter/entity_filter/sic_filter/biz_states_filter terms size **30**(UI refine counts의 source), entity 집계 display_names.raw
- Value Prism FTS5(`securities_fts` unicode61 8컬럼, `repository.ts:1861` prefix token `"tok"*` AND) 대비: EDGAR는 match_phrase+aggregation facet UX가 refine counts 제공 — Value Prism screener facet counts(예: 국가별 결과 수) UI 부재 시사

### 1-4 성능 (실측 API latency)
- phrase broad 10,000+ hits **took 948ms**; forms=4 **210ms**; forms=3 **286ms**(3회 실측 2026-12-26)
- 공식 UI latency claim 없음 미확인; fair-access 10 req/s가 사실상 부하 제약

### 1-5 안정성/보안/라이선스
- fair-access `https://www.sec.gov/os/accessing-edgar-data`(Last Reviewed Nov. 20, 2026): **Current max request rate 10 requests/second**; "SEC reserves the right to limit request rates to preserve fair access"; botnet/automated crawling 불가
- **User-Agent 선언 필수**: `User-Agent: Sample Company Name AdminContact@<sample company domain>.com`, Accept-Encoding gzip deflate, Host www.sec.gov — Value Prism `SEC_EDGAR_USER_AGENT?.includes('@')` 게이트(`secEdgarAdapter.ts:115-118`)와 SecRateLimiter 8 req/s(`:26-50`)가 정책 준수 구현 확인
- EDGAR 접수 평일 6:00 a.m.–10:00 p.m. ET; 당일 인덱스 nightly 갱신 몇 시간 내; 5:30 p.m. 이후 접수(Ownership 10:00 p.m.) 다음 business day; PAC 당일 저녁 인덱스 반영, 삭제 미반영; full/quarterly 인덱스 **토요일 새벽 주간 rebuild** — Value Prism filings stage "today only" EDINET(`japanEdinetAdapter.ts:66-79`) 대비 갱신 주기 설계 참고

### 1-6 사용자 피드백
- practitioner blog 비판 미확인(websearch 금지); SEC FAQ 공식 인정 relevance 불만만 확보

---

## 2. TradingView lightweight-charts v5 (공식 docs) — 차트 성능·a11y·라이선스

### 2-1 기능
- Docs default **5.4**(selector next/5.3/…/3.8); npm latest 5.4.0(bundlephobia 실측)
- Built-in series **6**: Area/Bar/Baseline/Candlestick/Histogram/Line + custom series plugin(`addCustomSeries`, ICustomSeriesPaneView)
- Chart types **4**: createChart / **createYieldCurveChart**(horizontal scale 월 단위 linearly spaced) / createOptionsChart(price-based x축) / createChartEx(custom horizontal scale+defaultHorzScaleBehavior) — Value Prism ValuePrismChart 단일 createChart 사용; yield curve/options chart 미활용
- Markers v5.4: `createSeriesMarkers(series, markers?, options?)` → ISeriesMarkersPluginApi; setMarkers([]) 전삭제, markers() 현재 목록; **createUpDownMarkers**, MarkerSign enum 존재 — Value Prism static-audit `createSeriesMarkers`+`.setMarkers(` 금지(`static-audit.test.ts:43-58`) 정확히 v5.4 API 사용 확인
- **Plugin catalog 19**: Series types 13(background-shade/box-whisker/brushable-area/dual-range-histogram/grouped-bars/heatmap/hlc-area/lollipop/pretty-histogram/rounded-candles/scatter/stacked-area/stacked-bars), Drawing tools 2(user-price-lines/vertical-line), Overlays 3(anchored-text/image-watermark/session-highlighting), **UX&a11y 1: Accessibility plugin "semantic markup, keyboard navigation, screen-reader support to help meet WCAG 2.1 AA"** — Value Prism 차트 a11y(S2-05 트리맵 title-only) 개선에 직접 도입 후보
- Canvas rendering target 2D + fancy-canvas DPR(useMediaCoordinateSpace/useBitmapCoordinateSpace), pixel-perfect widths 문서

### 2-2 UX/UI 패턴
- **attributionLogo default true** docs: license 요건 "add the attribution notice from NOTICE file and link https://www.tradingview.com/ ... Using this attribution logo is sufficient"; Value Prism `layout: { attributionLogo: true }` 유지(`static-audit` 단언)가 요건 정확 충족 확인; NOTICE 파일 1줄 `TradingView Lightweight Charts™ / Copyright (с) 2025 TradingView, Inc. https://www.tradingview.com/`(raw.githubusercontent 실측)
- Data fetching 전무: "you fetch the data, the library never requests anything"; history lazy-load subscribeVisibleLogicalRangeChange+prepend; timeframe 전환 setData 재호출 — Value Prism bars endpoint range 1M/3M/6M/1Y(`middleware/cache.ts:62-64`) 재요청 패턴과 호환
- Symbol search/toolbars/legend/save-restore "Not available: build your own HTML around the chart"

### 2-3 아키텍처
- **Canvas-only, WebGL claim 없음**(docs product-comparison "draws financial data on a canvas, fast and in a small bundle"; npm "HTML5 canvas") — Value Prism Canvas 렌더링 전제 동일
- Build variants PROD ES module production.mjs / IIFE standalone(window.LightweightCharts) / CDN unpkg; **Dependencies 1개(fancy-canvas)**
- Advanced Charts(100+ indicators Datafeed API getBars/subscribeBars)와 API 비호환 "share no API"

### 2-4 성능 (bundle 실측)
- bundlephobia API v5.4.0: **size 196,238 B(≈191.6 KB), gzip 62,387 B(≈61 KB), dependencyCount 1**, fancy-canvas 18,836 B — Value Prism charts-vendor 185,839B(gzip 60.02kB) 실측(`step4:26`)과 거의 동일(lightweight-charts가 charts-vendor 대부분) 확인
- FPS/point benchmark docs 없음 미확인; perf 이슈: #1875 setData visible range jumps open 2025-04-28 reactions 9; #1608 crosshair synced scrolling 4; #944 hover/hit-test refactor 10 open Future

### 2-5 안정성/보안/라이선스
- **Apache-2.0 exact** LICENSE fetch 완료(Copyright 2023 TradingView Inc.) + tslib 일부 BSD Zero Clause 포함(README); license 논란 이슈 **#1437 "License: this is either not an open-source project, or the attribution clause is void"** open labels documentation/needs investigation opened 2023-10-08 oliviertassinari reactions 1
- Repo 2026-12-26 실측: Issues 106 open, total is:issue sort reactions-desc **1198 results**, PRs 21, Discussions 존재

### 2-6 사용자 피드백 (GitHub issues reactions 순 실측)
- 역대 top: **#50 Multiple panes support 160 reactions closed 2025-01-30 milestone 5.0**(v5 panes 해결); #438 crosshair programmatic 50 closed Future; #24 Series-based markers 34 closed 1.1(2019); #195 custom color candlestick 25 closed 3.8; #127 Markers series 24 closed plugin; #278 createPriceLine HTML markers 17 plugin; #140 fill area between line series 14 plugin; #238 draw a line 14 out of scope; #298 market depth 11 out of scope; #694 images as markers 9; #567 buffer animation price jump 9 closed 3.6; #136 zIndex series 9 closed Future
- Open top: **#621 Price scale API get/set price range 20 reactions open since 2020-11-16**; #699 "do not connect line/area between data gap" 13 open help wanted; #1583 series marker tooltip on hover open 2024-05-08 무반응; #1875 setData jumps 9; #978 Time Scale bug 5; #1237 price scale zoom wheel 1 open
- 상위 complaint 패턴: panes(해결), marker tooltip/hover API, hit-test, price-scale API, setData 재설정 스크롤/점프, drawing tools 부재 — Value Prism 차트 마커 UX 개선 우선순위 근거

---

## 3. actualbudget/actual — local-first sync 베스트 프랙티스

### 3-1 기능/엣지케이스
- Local-first 보장(공식 docs 실측): "It stores all of your data on your installed Actual server by default AND it stores all of your data on your local device... works regardless of your network connection... Your data never goes to any external servers that you don't choose"(`/docs/getting-started/sync`); network 있으면 background 자동 sync
- 변경 전파: client local SQLite ↔ sync-server; server는 full DB가 아니라 **"archival backup of some point-in-time as well as messages with the updates applied to the backup"**(FAQ) — CRDT messages 기반
- Sync reset UX: server sync data 삭제→local file upload true version+새 sync id, 모든 device 동일 sync id 필요, 다른 device revert 안내; reset 시 historical mutations 압축 "budget file size has recently significantly shrunk" 사례(FAQ)
- 동시편집: "same budget file opened and edited simultaneously from two separate browsers... should work unless the edits conflict. To be safe, avoid simultaneous usage"
- **E2EE optional**: server password와 별도 두 번째 password→key 생성 "Before your data leaves your device, it is encrypted using keys only you have"; 단 **bank sync tokens(SimpleFIN/GoCardless/Pluggy credentials)은 E2EE 미적용 server DB 저장** admin 열람 가능; 로컬 미암호화; 암호 분실 복구 불가 one-way; off 불가; "minor performance hit encoding & decoding whenever syncing"
- 업로드 한계 env default: `ACTUAL_UPLOAD_FILE_SIZE_LIMIT_MB 20MB`, sync 20MB, encrypted sync 50MB 초과 PayloadTooLargeError(FAQ 실측)
- server 없이 가능: 파일 import/budgeting 전부/import-export; Needs server: 모바일·web browser·device 간 sync·bank syncing·API(`/docs/install/`)

### 3-2 UX/UI 패턴 (offline UX)
- desktop-electron "stable use locally with or without internet or a sync-server", automated backups offline ready; Web App PWA installable offline mobile; browser-only local 사용 "not recommended high probability of data loss" session마다 backup 권장
- sync 문제 notification+가이드 UX 실측: "This File is not a Cloud File" / "Syncing Has Been Reset…" / "File Needs Upload" / "Your Data is Out of Sync" / "Update Required" — "Actual will always guide you through this. It tracks the status of all your files"
- DESIGN.md 실측: semantic color tokens, tabular numerals(`tnum ss01 ss04`), One Accent Rule(purple <10%), Never-Color-Alone(금액 state sign/context 병기), transient-only shadow rule — Value Prism index.css token 시스템(`--ink-muted`·`--bg-surface-subtle`·`--accent-blue-ink` CSS var 60여개, `src/client/index.css:6-132`)과 비교 설계 원칙 문서화 사례

### 3-3 아키텍처
- Monorepo Yarn workspaces(Yarn 4): **loot-core** core logic any platform browser+Node conditional exports(src/server src/shared src/types migrations/); Web app background server **Web Worker**("database operations... separate thread, keeping the UI responsive"); Electron **Node.js child process + WebSockets**(frontend 통신 process isolation motivation PR #1003); desktop-client React UI Vite; desktop-electron wrapper; **api** headless programmatic; **sync-server Express** TS 전환 중 client workspace dependency; component-library 375+ icons SVG/TSX auto-generated; **crdt package "Core sync logic for handling concurrent edits across devices" Protocol buffers serialization "Used by the sync-server for conflict-free data synchronization"**; eslint-plugin-actual no-untranslated-strings/prefer-trans-over-t/prefer-logger-over-console/typography/prefer-if-statement — i18n lint 규칙이 Value Prism static-audit 영어리터럴 금지(ALLOWED_PHRASES 44)와 동일 목적 다른 구현
- Data storage SQLite local; migrations to current schema; strict TS

### 3-4 성능
- sync latency ms 문서 없음 미확인; E2EE "minor performance hit" 정성; third-party(samw.dev YNAB 이주 후기): "Actual is fast, quite faster than YNAB... loads quickly on mobile and much faster on desktop"
- 비용: PikaPods ~$2.00/mo README / blog footnote "just over one dollar a month"; Fly.io ~$1.50/mo; SimpleFIN $1.50/mo or $15/yr; YNAB 비교 $109/yr

### 3-5 안정성/보안/라이선스
- **MIT exact LICENSE.txt fetch 완료** "Copyright James Long / Permission is hereby granted, free of charge..." package.json license MIT; repo 31.1k stars/3.6k forks/88 watching/6,049 commits/Issues 97/PRs 97(2026-12-26 실측)
- server password 로그인 필수; https 권장(samw.dev SSL 필수 아니면 certain browser features 미활성); hosted subscription service **2024년 종료** self-host 중심

### 3-6 사용자 피드백
- third-party YNAB 이주 후기(samw.dev 2024-07-01, Actual 공식 블로그도 인용 actualbudget.org/blog/2024-07-01-actual-vs-ynab): "really surprised how competitive... open source... fast... feature-complete YNAB alternative that actually has some things I wish YNAB had... will likely stick with it"; 단점: credit card handling 수동적, goal templates experimental/GUI 부족("apply button will overbudget... not smart... like YNAB is")
- 공식 비교 tl;dr 실측: Cost FREE vs $109/yr, You Own Your Data ✅, Offline ✅(YNAB ❌), Sync devices ✅(server 필요), Open Source ✅, Dark 2개(Midnight)
- community Discord pRYNYr4W5A feature requests needs votes sort reactions-desc, Weblate 번역, 20+ community install guides

---

## 4. TradingView stock screener free-tier UX 모델

### 4-1 기능/엣지케이스
- Six screeners stocks/bonds/ETFs/crypto coins/CEX pairs/DEX pairs; **70+ stocks exchanges 70+ crypto**; **400+ filter fields 공식**(features "Screen everything" 섹션 실측; third-party "500+ fields" 주장과 상이→공식 우선); timeframes 1min–1mo; Stock Screener "hundreds of filters — dividend yield, financial multipliers, performance, technicals... tables or charts"
- Pine Screener "scanning assets using your own scripts... across all asset classes... Search your watchlist"

### 4-2 gating UX
- Free $0 forever no card("Free, until you're ready") 진입장벽 최소화; tier별 계량: Pine scans 30/60/unlimited/unlimited, AI scans 100/150/250/500 per month, MCP req/day 10/20/50/500, AI alert generations 50/100/200/500, AI Copilot add-on(Essential~Premium)/Ultimate included(`/pricing/` 실측)
- Alert 한계 실측: price alerts 20/100/400/1,000; technical 동일; watchlist alerts 0/0/2/15; "alerts that don't expire" paid 전용 항목
- Basic column 실측: Charts per tab 1, Saved chart layouts 1, Drawings per chart 30, Intraday intervals Some exchanges; "1 active filter/1 saved screen" free screener 구체 수치 정적 HTML 확인 불가 미확인(JS 앱)
- Data gating: delayed free vs real-time price per month; "We provide real-time data for free whenever we're allowed. Some data is delayed for public display due to specific exchange regulations. However, you can always purchase the real-time equivalent."; extra RT requires paid plan or trial member; website only widgets 제외; historical bars Essential 10K/Premium 20K/Ultimate 40K; RT subscriptions 2/4/6/Unlimited
- Scale: 3,539,722 instruments, 100+ global stock/futures exchanges, 50+ brokerage feeds, 50+ crypto CEXs/DEXs, 65+ news providers, 100M traders, 400+ built-in indicators, 100+ fundamental metrics(`/pricing/`, `/features/`, `/data-coverage/`)

### 4-3~4-6
- screener 자체 아키텍처 문서 미확인; latency/RPS 미확인; SOC 2 trust.tradingview.com; third-party free-tier 측정 기사 미확인(websearch 금지); Wall of Love 브랜드 testimonial만

---

## G3 종합 시사점 (Phase 4 청사진 입력용)

1. EDGAR FTS: facet counts(aggregation top-30)+hit-preview modal+CSV export+show-columns UI는 Value Prism filings/wire 검색 UX 직접 차용 후보(현재 WireFilters q/catalystType/regime만, 결과수 facet 없음)
2. lightweight-charts v5.4: Accessibility plugin(WCAG 2.1 AA semantic markup/keyboard/screen-reader) 19-plugin catalog 중 차트 a11y(S2-05) 해결 후보; attributionLogo default true 정책 유지 근거 확정; panes 160-reaction 이슈 v5 해결 완료(Value Prism 단일 pane 사용중)
3. actualbudget: local-first SQLite+CRDT sync-server는 Value Prism 오프라인/PWA 부재(§1.3-6)의 구조적 청사진(단 금융 리서치 EOD 데이터 특성상 offline-first 우선순위 낮음); sync 상태 가이드 UX("This File is not a Cloud File"류 알림+복구)는 Value Prism SyncStatusPage read-only 상태 표시의 보강 참고
4. TradingView screener free-model: quota-gated monthly scans(30 Pine/mo Essential) + delayed-vs-real dual pricing + watchlist alerts 유료화 패턴은 Value Prism 무료 서비스에 tier 도입 시 참고치
