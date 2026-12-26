# 03b. G2 오픈소스 저장소 6축 심층 해부 — OpenBB ODP / TradingAgents / daily_stock_analysis / edgartools / QuantConnect Lean / domechn etf-overlap

> Phase 3 하위 파일. GitHub 저장소 페이지·README webfetch 실측(2026-12-26). Value Prism 고정값 대조. LICENSE 미확인 항목 표기.

---

## 1. openbq-org/OpenBB (Open Data Platform) — 데이터 플랫폼·어댑터 아키텍처

### 1-1 기능/엣지케이스
- ODP = "open-source toolset that helps data engineers integrate proprietary, licensed, and public data sources into downstream applications like AI copilots and research dashboards"; **"connect once, consume everywhere"**: Python(quants)·Workspace/Excel(analysts)·MCP servers(AI agents)·REST APIs(other apps) 4개 surface 동시 노출(README 실측)
- `pip install openbb` → `obb.equity.price.historical("AAPL")` DataFrame output; Data integrations docs `/python/reference`
- Workspace enterprise UI pro.openbb.co with backends-for-openbb / agents-for-openbb 별도 저장소; ODP backend FastAPI Uvicorn 127.0.0.1:6900; Workspace Apps→Connect backend test successful add flow(README)
- ODP CLI `pip install openbb-cli`; cookiecutter 확장 템플릿; desktop 디렉터리 존재
- **사 청산 후**: Apache-2.0(ODP 2.0.0 2026-09-30 AGPL→Apache 전환), OpenBQ 비영리(BrightQuery 자금) 스튜어드십, ODP 5.0.0 PyPI 2026-09-29, v4→v5 breaking migration docs 존재(`docs.openbb.co/odp/python/migration-from-v4`: openbb-core 2.0.0, command paths 변경, fifteen provider packages gone)
- Value Prism 대조: 어댑터 8종(`src/worker/services/*`)이 provider 패턴 1:1 대응 가능; Value Prism REST 21 route는 ODP REST surface와 동일 목적; MCP surface 0건 vs ODP openbb-mcp

### 1-2 UX/UI
- Workspace widget library large(Head of Product Engineering Kenreich 인용 rebellionresearch "exceptionally flexible platform, featuring a large widget library... bring your own AI, skills and prompts") — Value Prism 8 route 고정 IA 대비 확장성 차이

### 1-3 아키텍처/코드베이스 설계
- 디렉터리: openbb_platform / cli / desktop / cookiecutter / examples(README tree 실측); provider packages 표준화(15 provider packages v5에서 gone — migration docs); cookiecutter로 새 extension 생성 워크플로
- **provider 패키지 17개 실측**(openbb_platform/providers/): bls·cboe·cftc·deribit·ecb·eia·famafrench·federal_reserve·finra·fred·government_us·imf·jodi·nasdaq·oecd·**sec**·tmx — 매크로/공공 데이터 중심; extensions 16개(commodity·crypto·currency·derivatives·devtools·econometrics·economy·equity·etf·fixedincome·index·**mcp_server**·news·**platform_api**·quantitative·technical)
- **SEC provider 엣지케이스**: key-less EDGAR endpoints 20+(company_filings·latest_financial_reports·filing_headers·htm_file·full_text_search·rss_litigation·exhibit; 10-K/10-Q sections company_overview/risk_factors/legal_proceedings/disclosures/segment_revenue/financial_statements; DEF 14A executive_compensation/pay_versus_performance/beneficial_ownership/management_profiles; funds nport_disclosure/nport_fund_metrics; lookups cik_map/symbol_map/institutions_search/sic_search/schema_files); 표준 모델 balance_sheet/income_statement/cash_flow/*_growth·compare_company_facts·equity_ftd·insider_trading·form_13f·management_discussion_analysis; Workspace 대시보드 2종(SEC Form 10-K/Q·SEC Filings)+EDGAR Filing Viewer+MCP port 7769; **로컬 디스크 캐시 기본 8GB OPENBB_SEC_CACHE_SIZE_LIMIT·OPENBB_SEC_REQUESTS_PER_SECOND 기본 9 req/s·캐시 폴더 우선순위 --cache-dir > OPENBB_SEC_CACHE_DIR > openbb.toml > ~/OpenBBUserData/cache/sec**
- **3 setuptools entry-point 플러그인 그룹**(core/app/extension_loader.py): openbb_core_extension(Router 마운트)·openbb_provider_extension(Provider+Fetcher 등록)·openbb_obbject_extension(OBBject accessor/on_command_output hooks); provider 표준 구조 `<provider>/{README.md·pyproject.toml·uv.lock·tests/·openbb_<provider>/{__init__.py·models/·utils/}}`+router/cli
- core README: openbb_core.provider base classes Data/QueryParams/Provider/Fetcher + registry=(standard_model,provider)->Fetcher map; **standard_models 공유 Pydantic 스키마 "swap providers without changing caller code"**; command_runner provider 선택→Fetcher→hook→OBBject 래퍼; static.package_builder typed client+reference.json; REST same router graph FastAPI /docs OpenAPI auth hooks; **hook 보안 게이트 OPENBB_ALLOW_ON_COMMAND_OUTPUT opt-in·mutable hook allow_mutable_extensions+OPENBB_ALLOW_MUTABLE_EXTENSIONS·immutable/results_only/command_output_paths 플래그**
- Value Prism 대응: adapter 8종 → provider package+Fetcher+standard model 삼형태 분리; 21 route 선언부와 provider 구현부 분리(src/worker/routes vs services); OBBject envelope ↔ API 응답 래퍼 통일; standard_models ↔ src/shared types
- 확장 구조: pip install extensions rendered by Platform CLI; "state 없음" 철학(sunsetting blog: `load AAPL` no longer exists, CLI 단순 wrapper `equity/price/historical --ticker AAPL`)
- Value Prism 도입 가능 패턴: (a) provider/adapter 표준 인터페이스(현재 MarketDataProvider interface 이미 유사), (b) REST/MCP/CLI multi-surface 분리, (c) cookiecutter-style extension 보일러플레이트로 신규 데이터소스 온보딩 자동화

### 1-4 성능
- 공식 perf claim 없음 미확인; REST FastAPI Uvicorn 단일 서버 구조

### 1-5 안정성/보안/라이선스/운영
- **Apache-2.0 LICENSE**(README "Distributed under the Apache License, Version 2.0"); repo 77.0k stars/8.1k forks/468 watching/6,917 commits/Issues 60/PRs 87 실측; disclaimer "data contained... not necessarily accurate" README §4
- secrets: `.secrets.baseline` detect-secrets pre-commit 존재(README tree)

### 1-6 사용자 피드백
- v3→v4 이슈 #6434(2024-05-19): forex v3 SDK missing, maintainer "scraped data v3 functionality - no plans to migrate"; user "too valuable to lose... unwilling to adopt"; piiq contributor "quantitative and technical analysis extensions available in v4... etf extension pretty decent... behaviour analysis and forecasting trickier... Stocktwits closed API registrations, Reddit complex API pricing, Finbrain no free tier" — **외부 데이터소스 API 폐쇄가 기능 축소 원인** Value Prism Marketaux/TwelveData 의존 리스크 교훈
- Reddit r/openBB "Give me back my OG terminal"(2024-08-06) "horribly deluded by how unfriendly... contrasts between deprecations and other errors"
- Libre Terminal(Reddit 2026-11-23) founder blessing fork — 커뮤니티 자생 사례

---

## 2. TauricResearch/TradingAgents — agentic finance research CLI

### 2-1 기능
- CLI agentic research: 질문 입력→Enter; **모든 figure source 마킹 + numbered sources 목록**(README usage) — Value Prism aiProvenance sourceUrls badge 대비 inline citation UX 우위
- 명령 `/` commands, `/model` 모델+reasoning 강도 선택, `/resume` 세션 재개, `/export` PDF report/Markdown session, `/copy`, `/help`; **Shift+Tab plan mode**(research plan 먼저 제안)
- specialist agents 4: Equity Research(statements/filings/estimates/valuation/ownership/news)·Macro Strategy·Quant Research(returns/volatility/drawdown/correlation/beta/technicals)·Risk Analysis
- skills Markdown: Companies(snapshot/earnings preview-review/filing review/full analysis)·Valuation(DCF/relative/scenario)·Markets(macro outlook/market brief/performance comparison/sector review/technical)·Risk(portfolio review/risk assessment/thesis review); **custom agents/skills Markdown 파일 추가** 확장
- models: Tauric API key·OpenAI·Anthropic·Google·DeepSeek·OpenRouter·self-hosted vLLM/Ollama·ChatGPT login(`tradingagents login chatgpt`); `/login` adds Tauric key for filings/statements/news
- arXiv 2412.20138; docs multilingual 9 languages incl 한국어(tauricresearch.github.io/TradingAgents/ko/)

### 2-2 UX
- terminal-first power UX(command table) — Value Prism web GUI 대비 다른 극단; PDF export·session resume power-user 패턴 차용 후보
- **Ink React 터미널(src/cli: ChatApp.tsx·Composer.tsx·CommandMenu.tsx·Transcript.tsx)** 키보드 UX 완전 문서화: Enter 전송(동시 실행 대기열)·Shift+Enter/Alt+Enter/Ctrl+J/`\`+Enter 개행·Up/Down 이전 질문·Ctrl+R 검색·Shift+Tab auto↔plan(green/amber row)·Esc/Ctrl+C 중단·Ctrl+D 삭제 확인; 명령 `/` 메뉴·`/status`·`/new`·`/login`·`/agents`·`/skills`·`/changelog`·`/exit`
- 테마 src/cli/theme.ts: colours none/16/256/truecolor 1회 결정·background dark/light auto-detect·accent+plan amber·UTF-8 spinner/ASCII fallback — Dark mode 자동 대응
- 한도 체계 docs/usage.md: question.steps default 30(main)·agents.<name>.steps default 15·subagentsPerQuestion·question.tokens/time·output.stepTokens/finalTokens·modelStall·`--limit question.time=20m --limit question.tokens=2000000`; **exit code 0/1/2/3(limit stop partial answer 가능)/130**; rate-limit retry+일일 allowance 소진/리셋 보고(1.0.3); 동일 data request run 내 dedup(1.0.3); correlation 3개 미만 undefined(1.0.4)·윤년 2/29 price history(1.0.1)
- 인용 UX: 모든 figure `[1]`/`[2]` source 번호+Sources 블록(툴/질의/출처/날짜); `-p` 재출력·`--json` turn.completed events headless(src/headless/run.ts)
- **SPDX 헤더 Copyright 2026 Tauric Research / Apache-2.0(src 파일)**·폰트 OFL(Encode Sans Expanded·JetBrains Mono) licenses/ third-party notice 관리
- 세션 sync opt-in `sync on/off/status`: synced copy 질문/답변/툴인자/결과/agent 작업/memory, 타사 데이터 model이 읽은 text만·너무 큰 결과 제외·충돌 시 pause+안내 — Value Prism aiProvenance/KV 캐시 설계 참고
- 릴리스 1.0.0 2026-11-24 → 1.0.4 2026-12-23(10일 4회 매우 활발); package.json test 스크립트 없음(typecheck/lint/biome only) — 테스트 신호 약함
- 커뮤니티: 이슈 전체 574 results; #805 praise "architecture, agent coordination design, historical data pipeline very impressive" but temporal knowledge leakage 우려 open 2026-05-11; **#178 "This Isn't Analysis; It's a Random Number Generator" closed 2026-05-31 4 reactions "same analysis refresh yields different companies and stock prices... dangerously misleading"** 중국 결과 불안정 최악 불만; #126/#114 Windows UnicodeEncodeError charmap closed 2026-03-15; #39 rate limit error handling closed

### 2-3 아키텍처
- TypeScript monorepo(src/docs/specs/scripts/licenses); biome lint; package `@tauric/tradingagents` npm global install; install.sh curl 파이프
- main agent plans→data tools→compute tools→specialist agents briefing 각각 own context(taxonomy.svg) — **multi-agent orchestration 레퍼런스** Value Prism Gemini 단일 chain cascade(`withModelCascade`) 대비

### 2-4 성능
- 공식 수치 미확인

### 2-5 라이선스/운영
- **Apache-2.0 LICENSE badge 실측**; 127.4k stars/24.3k forks/940 watching/532 commits/Issues 62/PRs 124; SECURITY.md 존재; Trendshift #1 Repository of the Day 배지

### 2-6 피드백
- Issues 62/PRs 124 실측; 상세 Top complaints 미확인(이슈 페이지 미조회)

---

## 3. ZhuLinsen/daily_stock_analysis — LLM 다국가 배치+푸시 시스템

### 3-1 기능
- AI decision report: core conclusion/score/trend/buy-sell points/risk alerts/catalysts/checklist(README feature table) — **Value Prism SEC Publisher's Exclusion 개인화 금지와 정반대**(buy/sell 점수 노출) — 차용 시 compliance 필터 필수
- multi-market A/HK/US/JP/KR/TW/AU + ETF; quotes/K-line/technicals/news/announcements/fundamentals/report auxiliary data(market-support.md)
- Web/desktop workbench: manual analysis/task progress/history reports/full Markdown/backtest/positions/config/light-dark themes
- Agent strategy chat 20 built-in strategies(均线/缠论/波浪/trend/quant factors/hotspots/events/growth/expectations) Web/Bot/API multi-turn
- smart import: image/CSV-Excel/clipboard import; code/name/pinyin alias completion
- **automation & push**: GitHub Actions/Docker/local cron/FastAPI service + **WeCom/Feishu/Telegram/Discord/Slack/email push** — Value Prism 알림 0건 직접 대조
- data sources: AkShare/Tushare/Pytdx/Baostock/YFinance/Longbridge free defaults unstable("免费源受上游限流...稳定性不保证") token형 권장; news search SerpAPI/Tavily/Bocha/Brave/MiniMax/SearXNG; social Stock Sentiment API Reddit/X/Polymarket US optional
- Zero-cost scheduled runs GitHub Actions 5-min deploy fork+secrets; weekday 18:00 Beijing default; non-trading day skip; resume-from-breakpoint rules(full-guide)
- arXiv 2608.26990 논문; MCP read-only server `python -m src.mcp_server` optional; OpenClaw skill integration

### 3-2 UX
- decision dashboard push preview text emoji-badged(🟢买入:0 🟡观望:2 🔴卖出:1 score 65 etc); market review index boards; WebUI localhost:8000 auth/smart import/history copy
- agent plugin marketplace `.agents/plugins/marketplace.json` Codex/Claude Code plugin install

### 3-3 아키텍처
- 디렉터리: api/apps/bot/data_provider/docker/docs/evals/plugin/scripts/src/strategies/templates/tests; main.py/server.py/webui.py; .env.example secrets mapping table(README secrets table MODELFLARE_KEY recommended GEMINI_API_KEY optional...) — **secrets→Actions 매핑 문서화 패턴** Value Prism run-sync-direct BATCH_SECRET_KEYS 유사
- **약점 실측: main.py 117,214B 단일 파일** + server.py/webui.py 얇은 wrapper — CLI 진입점 집중; src/ 계층화(notification sender/routing/contracts/capabilities/noise·scheduler·storage·mcp_server·brokers·patches) 시도에도 main 비대 — Value Prism route 분리 대비 리뷰 포인트
- workflows 11개(00-daily-analysis.yml weekday 18:00 Beijing default·ci·release·stale·pr-review·pr-labeler·human-review*.yml·network-smoke·auto-tag·ghcr-dockerhub) GitHub Actions first-class
- 버그 사례 #1066: "同一只股票的k线被重复请求9次*5次重试=45次HTTP请求打到东财API，导致东财服务端主动关闭连接（封号）"(closed 2026-04-24) — fetcher retry 폭증 edge Value Prism TwelveData credit circuit breaker 대조
- #185 configured tushare still uses EfinanceFetcher 버그(테스트명 Efife/EfinanceFetcher/Tushare 혼재 확인)
- data_provider fallback rules docs/full-guide.md#数据源配置 market mapping Actions fallback

### 3-4 성능/3-5 라이선스
- **MIT LICENSE badge 실측** © 2026 ZhuLinsen; 78.8k stars/60.4k forks/293 watching/1,313 commits/Issues 23/PRs 34; disclaimer "仅供学习和研究使用，不构成任何投资建议"
- perf 수치 미확인

### 3-6 피드백
- sponsors Modelflare/x6.ai/SerpApi 배너(README) — 수익화=스폰서+유료 모델 채널 수수료 구조(OpenBB infra-layer 실패 대비 사례)

---

## 4. dgunning/edgartools — SEC filings ingest 레퍼런스

### 4-1 기능
- "turns any SEC filing into financial statements, clean text and tidy DataFrames... No API key, no vendor, no bill... covers every filing since 1993, from 10-Ks and insider trades to 13F holdings and fund reports"(README)
- standardized income statement across filers("Total Revenue same meaning for a bank and a chipmaker") periods=5/10; discrete quarters Q4 derived from 10-K; **TTM revenue** `nvda.get_ttm_revenue()` last four quarters summed
- sections Item 1A/1C text, whole filing markdown for RAG(`tenk["Item 1C"]`); 8-K items parsed `eightk.items ['Item 2.02','Item 9.01']`, **earnings EX-99.1 press release tables parsed**(eightk.earnings)
- 13F holdings DataFrame one row per security Issuer/Cusip/Ticker/Shares/Value; Form4 `to_dataframe()` buys/sells/grants/exercises; **Fund("VOO").get_portfolio() latest N-PORT holdings DataFrame**; Form3/4/5, ADV topics
- full-text search `search_filings("tariff", forms="10-K", start_date="2025-01-01")` hit fields accession/form/filed/company + get_filing(); structured `search_filings(forms="8-K", items="1.05", ...) 19 total`; live feed get_current_filings(); find() ticker/CIK/accession universal
- rate limiting/caching/offline storage built-in; set_identity email SEC 요건; **SEC fair-access 10 req/s 준수** 명시
- MCP server local `uvx --from edgartools[ai] edgartools-mcp` env EDGAR_IDENTITY; agent skill install; hosted edgar.tools cited answers "every answer cited to its filing"
- library/hosted split: "No feature is ever removed from the library to sell the platform"; sponsorship "SEC changes filing formats... sponsorship keeps parsers current"
- **Value Prism 대조**: placeholder fundamentals(`pipeline.ts:422-472` fwdPe 12.0 hardcode) 해결의 직접 레퍼런스 — XBRL standardized statements ingestion stage 부재를 edgartools 패턴으로 채울 수 있음; Value Prism secEdgarAdapter Form4 cluster detection(`detectForm4ClusterBuying`) vs edgartools Form4 DataFrame buys/sells 분류
- upgrading 6.0 breaking API with upgrade guides(Upgrading to 6.0/6.1) — OpenBB v4 단절 교훈 반영 사례

### 4-2 UX/4-4 성능
- Python API first(rich console Group/Panel/Table/Columns·df_to_rich_table REPL 친화), hosted browser UI edgar.tools ask-not-build
- **perf SLO bench harness 실측**: tests/perf/performance_report.md generated 2025-10-08 corpus 20 docs 33.9MB — parser v2.0 streaming total 5.20s/33.9MB·**avg throughput 3.8MB/s·avg memory 4.1MB/doc·parse success 100%**; JPM 10-K 50.2MB 0.592s **20.7MB/s streaming**(681 tables·1150 tables/s); small docs(<5MB) 2.6MB/s overhead; MSFT 10-K memory 42.1MB(5.4x doc) spike 추적; target vs actual <5MB 96ms(5.2x better)·>50MB 0.59s(17x better)·throughput 3.8 vs 2MB/s target(1.9x); benchmark_results.json+hotpath_analysis.md+memory_analysis.md+perf_* benches(async/concurrent/sync)+profile_Apple.10-K.stats+perf_ranking_cache.py — Value Prism SEC HTML/XBRL 파서 SLO 체계 이식 후보
### 4-3 아키텍처
- edgar/ 패키지 + engineering/ + tools/ + notebooks/ + tests/; pyright strict; codecov; mkdocs readthedocs; changelog.d towncrier; 4,903 commits
### 4-5 라이선스
- **MIT LICENSE.txt badge 실측**; 3.0k stars/583 forks/33 watching/Issues 32/PRs 5; PyPI edgartools monthly downloads badge
### 4-6 피드백
- Issues 32 Discussions 활성; podcast Stack to Street "EdgarTools: AI That Cites the SEC Filing" 인용(README)

---

## 5. QuantConnect/Lean — 백테스팅 엔진 아키텍처

### 5-1 기능
- "event-driven, professional-caliber algorithmic trading platform... Out-of-the-box alternative data and live-trading support"(README)
- modular design each component pluggable customizable ships models for all major plug-in points(modular-architecture diagram)
- CLI `lean project-create/research/backtest/optimize/live` Docker local; cheat sheet PDF
- Regression Tests workflow badge; Build & Test badge; LEAN Forum/Discord
- projects 30+: Algorithm.CSharp/Algorithm.Framework/Algorithm.Python/Algorithm/AlgorithmFactory/Api/Brokerages/Common/Compression/Configuration/Data/Documentation/DownloaderDataProvider/Engine/Indicators/Launcher/Logging/Messaging/Optimizer(.Launcher)/Queues/Report/Research/Tests/ToolBox
- PR incentive: merged PR → $50 cloud credit + free live trading claim — **컨트리뷰션 인센티브 패턴**
- Pioneers 100 early adopters subscription funded open sourcing(acknowledgements) — OSS 자금 조달 사례

### 5-2~5-4 UX/아키텍처/성능
- headless engine+CLI 구조 web GUI는 QuantConnect cloud 별도; Report 프로젝트 HTML report charts(Report.cs·Metrics.cs·DrawdownCollection/Period·PointInTimePortfolio·PortfolioLooper·ReportChartTests.py); Research Jupyter Docker
- Engine 파이프라인 Setup→Engine(AlgorithmManager+DataFeeds+TransactionHandlers+RealTime+Results) 표준 layering; Brokerage/BrokerageFactory/ISymbolMapper/IOrderBookUpdater/IConnectionHandler/IWebSocket pluggable interface set — adapter 패턴 C# 교과서
- perf 사례 #4890 "Refactor Fundamental Universe Data / Gain History and 10x Speed Gain" closed 2023-10-25 impact-high; root run_benchmarks.py+compare_benchmarks.py benchmark harness; #9440 rolling date DataMappingMode open 10 comments 2026-04-27
- 운영: GitHub Releases stale(latest tag v2.4.0.1 published **2017-08-08**) 태그/브랜치 배포 중심; master last commit 2026-12-24 Martin-Molinero "Retry failed OCC option chain downloads in live trading (#10435)" 매우 활발; open issues 389(API) 대형 유지보수 부하 신호
### 5-5 라이선스
- **Apache-2.0 license badge 실측**; 23.2k stars/5.6k forks/493 watching/13,590 commits/Issues 378/PRs 11
### 5-6 피드백
- Issues 378 실측; 상세 미확인

### Value Prism 대조
백테스트 부재(`01 §1.3-5`)의 도입 후보 — 단 Value Prism 스코프(리서치 터미널)와 트레이딩 엔진 도메인 이탈 주의; 차용은 CLI/event-driven layering 패턴만

---

## 6. domechn/etf-overlap — ETF overlap 웹 계산기(1 star but directly on-domain)

### 6-1 기능(README 실측)
- US/HK ETF full holdings compare; **issuer official holdings priority: iShares/Vanguard/SPDR/Invesco issuer CSV(1) > SEC N-PORT(2 quarterly months lag) > Yahoo top-10 fallback labeled "部分持仓"(partial)** daily update issuer
- overlap matrix pairwise click cell → common holdings detail with 각자 weight; pair detail "how many of each fund's holdings are in the other" + data source/date; 3+ ETFs all combinations ranking; **date-drift warning when asOf dates differ**
- data transparency per fund: source·asOf·holdings count·weight sum·incomplete reason label
- shareable URL `/?etfs=IVV,VOO` auto-compute; ZH/EN locales desktop+mobile; SEO index.html title/description/canonical/OG/JSON-LD per compare page client-side
- overlap formula transparent: **sum of min weights**("A 5% NVDA B 3% NVDA → 3% contribution") doc
- unnamed holdings aligned by CUSIP/ISIN; issuer naming differences ignored(ticker/CUSIP match); bond ETFs CUSIP match
- api Express /api/search /api/analyze Vercel serverless maxDuration 60s; SEC_USER_AGENT env default `etf-overlap domdoumc@gmail.com`
- stack React 19 TS Vite Tailwind 4 Express yahoo-finance2 SheetJS xlsx SPDR parse

### 6-2 UX
- fallback labeling(partial holdings) explicit; date drift warning; source transparency footer per fund — **Value Prism OverlapMatrix(`src/client/features/etfs/components/OverlapMatrix.tsx`)는 합성/부분 데이터 표기 없음(S3-01 합성봉 무표기와 동일 계열 결함)** 직접 개선 레퍼런스
### 6-3 아키텍처
- api/holdings issuer adapters ishares/vanguard/spdr/invesco/sec + fallback chain; src components matrix/pair detail/common table/fund cards; locales; seo.ts
### 6-4~6-6
- stars 1/forks 0/created 2026-01-08/pushed 2026-10-23(약 2달 전 마지막 활동)/open issues 0/PR 0/contributors 없음 — 사실상 1인 toy 프로젝트 실전검증 낮음(GitHub API 실측)
- **라이선스: LICENSE 파일 없음 + package.json license 필드 없음(GitHub license null) → 명시 없음, all-rights-reserved 기본 상태 — Value Prism Apache/MIT 계열 채택 시 차용 주의**(G2 subagent 실측, 내 기존 `미확인`에서 정정)
- 테스트 스크립트 없음(npm scripts dev/server/start/build/lint/preview) — 테스트 커버리지 없음; eslint only
- 컴포넌트: OverlapMatrix/PairDetail/SharedTable/FundCard/SearchBox/Mark; locales en.json/zh.json; live etf.domc.me; disclaimer not investment advice

---

## G2 종합 시사점 (Phase 4 입력용)

1. 어댑터 표준화+multi-surface(REST/MCP/CLI): OpenBB ODP — Value Prism REST-only 21 route에 MCP surface 0건 대조
2. inline citation UX: TradingAgents every figure source-marked — Value Prism aiProvenance badge slice(0,4) URLs 대비
3. push notifications multi-channel: daily_stock_analysis WeCom/Feishu/Telegram/Discord/Slack/email — Value Prism 알림 0
4. XBRL standardized statements+TTM+8-K items parsing: edgartools — Value Prism placeholder fundamentals 해결
5. backtest CLI/event-driven layering: Lean — Track C 후보(도메인 이탈 주의)
6. ETF overlap data-source transparency+fallback labeling+date-drift warning+shareable URL: domechn — OverlapMatrix 보강 직접 레퍼런스
7. 컨트리뷰션 인센티브($50 credit Lean)·스폰서(edgartools sponsorship "parsers current")·Pioneers subscription(Lean) — OSS 지속성 모델
8. breaking migration 문서(edgartools upgrade 6.0/6.1·OpenBB v4→v5 migration page) — OpenBB v4 단절 반례 교훈
