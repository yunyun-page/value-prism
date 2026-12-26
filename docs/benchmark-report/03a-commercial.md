# 03a. G1 상용 경쟁사 6축 심층 해부 — Koyfin / StockAnalysis.com / Simply Wall St / Finviz / TradingView

> Phase 3 하위 파일. 현재 프로젝트(Value Prism)와 1:1 대조. 모든 수치는 2026-12-26 공식 페이지 webfetch 실측. Reddit/Trustpilot 본문은 HTTP 403으로 미확인 → 벤더 큐레이션 평점만 인용, 외부 Top5 불만은 구조적 한계(공식 문서 기반)로 대체하고 `미확인` 표기.
> Value Prism 고정값: 8 SPA routes/21 API/7-stage GitHub Actions Gemini batch/23국 24MIC allowlist/7 anchor value ETF/SEC Publisher's Exclusion+EU AI Act Art.50 badge+EU DSM Art.15 ≤240자.

---

## 1. Koyfin — 데이터 터미널(대시보드·스크리너·포트폴리오)

### 1-1 기능 완성도 및 엣지 케이스
- 스크리너 필터 **5,900+개**(features 페이지 "over 5,900 filters") — Value Prism ScreenerQuery 필터 9종+정렬 9종(`src/worker/db/repository.ts:58-79`) 대비 600배 이상. Plus부터 Stock&ETF screener, Premium unlimited custom data/formulas/financial templates(`/pricing/` 실측)
- Alert: Premium **500 alerts**, Watchlist&My Portfolio alerts; 트리거 price/technicals/valuation/news/filings; 채널 desktop panel/email/mobile push; alerts hub search/filter/sort(`/features/alerts/`) — Value Prism 알림 0건과 직접 대조
- Portfolio: Free My Portfolios 기초 → Premium advanced analytics; Advisor Core model portfolios+client proposals 10/월+1 custodian daily sync; Advisor Pro proposals 200/월+PDF broker statement upload+PMS integrations(`/pricing/`)
- Filings/transcripts: Plus부터 press releases/filings/transcripts; transcripts **9,000+ companies back to 2004**(`/data-coverage/`); Kai AI citations "open the exact passage behind each fact"(`/kai/`) — Value Prism filings aiSummary는 template 문자열(`pipeline.ts:866,903`)이고 passage-level citation UX 없음
- ETF: Plus ETF holdings(full), Premium ETF valuation; US ETFs 전수 full holdings+constituents(`/compare/finviz-alternative/`)
- Export/API: price/performance/percentile tables download 가능하나 **Export 버튼 PNG 이미지 전용**, Financials/estimates 글로벌 종목 data vendor 제한으로 다운로드 불가(`/help/faq/can-i-download-data/`); **API 없음**("They are in the API business. We are in the analytics business" `/help/faq/can-i-get-the-data-via-api/`) — Value Prism REST 21 route와 정반대 철학
- AI KAI: Free Limited AI usage → Plus Standard → Premium 2x → Advisor 4x/5x tiers(`/pricing/`); ETF holdings breakdown follow-up, chart 생성/저장, screener 자연어 빌드+pass/fail 이유, advisor statement→proposal(`/kai/`) — Value Prism는 weekday batch-only Gemini(AGENTS.md rule 3)로 대화형 AI 0
- News: streaming news + **MT Newswires**; importance level/topic/region 필터(`/data-coverage/news/`) — Value Prism Marketaux 25/day hard cap+48h window(`marketauxAdapter.ts:21-46`) 대비
- 모바일 갭(시사점): 공식 로드맵 "Filings Up next / Screener Up next / Custom calculations Up next" — 모바일에서 filings/screener 미제공(`/mobile-app/`)

### 1-2 UX/UI 및 인터랙션
- IA: Product/For Advisors/For Investors 네비, Pricing 1-click; Command Bar & Search, Right Sidebar help(`/help/`)
- Dashboards: Free 2 custom dashboards → Plus unlimited; watchlists share 가능, custom column views(`/features/watchlists/`)
- Dark mode 데스크톱/모바일 지원(`/mobile-app/`); keyboard shortcuts 미확인; a11y statement 미확인
- Pricing gating 명시적: Free "2Y financials & 1Y estimates / 2 watchlists & 2 screens / 2 dashboards / limited news" — bite 지점 명확(`/pricing/`)
- App Store 4.5/5 claim with quotes "All the core features from the web have been distilled down"(Colin Francis)(`/mobile-app/`)

### 1-3 아키텍처
- 공개 tech stack 없음 미확인. Help Center Ghost 운영 확인(사소)

### 1-4 성능
- Data delay: US live+15-min mixed; Canada 15-min; **기타 국가 end-of-day**; hover last trade timestamp; overnight unavailable(`/help/faq/is-your-data-live-or-delayed/`) — Value Prism DELAYED_15M 기본(`market-data/index.ts:192`) 동급 EOD 중심
- page speed claims 없음 미확인; alert latency 수치 미확인

### 1-5 안정성·보안·운영·라이선스·가격
- 연간: Free $0/Plus $468($39/mo)/Premium $948($79/mo)/Advisor Core $2,508($209)/Advisor Pro $3,588($299); 월별 Plus $49/Premium $110/Advisor $239/$349(`/pricing/` FAQ)
- 7-day full trial 후 free 유지; **30-day 100% satisfaction refund**; Stripe; auto-renew; 업그레이드 잔액 이월; Advisor Pro 첫해 50% 할인(<$100M AUM)
- **2FA 지원**(authenticator QR 6-digit)(`/help/faq/do-you-have/`); SLA/status 미확인
- Data vendors 12+ (S&P Capital IQ fundamentals, Morningstar funds, FRED/TradingEconomics macro, TrueFX FX, Polygon crypto...), scraping 금지(`/help/faq/where-do-you-get-your-data/`); charts blog 사용 출처+링크 조건(`/help/faq/can-i-use-koyfin-charts.../`)

### 1-6 사용자 피드백
- Trustpilot 403 미확인. 벤더 큐레이션 praise: "comparable to the service that Bloomberg offers"(Jacob Radke `/features/`)
- 구조적 불만 후보(공식 기반): Free 2 watchlists/2 screens 한계, 모바일 Screener/Filings 미제공, financials export 불가, API 부재
- Switching trigger 경쟁사 비교 페이지 스스로 역이용("Finviz $39.50/month... still doesn't offer some advanced features available on Koyfin's Free plan" `/compare/finviz-alternative/`)

---

## 2. StockAnalysis.com — 저가 전수 데이터 플랫폼

### 2-1 기능
- 스크리너 free pagination default universe **5,553 stocks/278 pages×20 rows** 실측; 필터 카테고리 General/Charts/Performance/Analysts/Dividends/Financials/Valuation(`/stocks/screener/`); Pro 300+ indicators, up to 1000 rows(`/pro/`)
- Alert Pro **100 active**/Unlimited 무제한; homepage toolkit custom price alerts(`/home/`)
- Portfolio Pro unlimited watchlists/portfolios 100 stocks/watchlist, **brokerage holdings sync**; Unlimited unlimited stocks/watchlist(`/pro/`)
- Earnings call transcripts via **Quartr** "update within minutes to hours after earnings"(`/data-sources/`)
- ETF full access Pro; holdings Finnhub/FMP(`/data-sources/`); IPO 전용 suite calendar/lockups/statistics(`/home/`)
- Export Pro **1 download/day** Excel/CSV/Sheets, Unlimited unlimited; "S&P does not allow downloads, alternative data Fiscal AI/Nasdaq Data Link/FMP"(`/data-sources/`); **API/MCP 없음** "There is no API, MCP server... licenses to display the data, but not redistribute or resell programmatically"(`/help/faq/api-access/`) — Twelve Data류 제약 아날로그 명시
- AI Analyst Pro "answers with real data, charts and screens"(`/pro/`); **AI policy page 공개** `/ai-policy/` — Value Prism Art.50 badge/provenance와 같은 투명성 라인
- Analyst follow Pro 25 analysts+new rating notify; accuracy TipRanks(`/data-sources/`)
- 커버리지 150,000+ stocks/funds homepage; 130,000+ tradable symbols

### 2-2 UX/UI
- Mega-menu 9개(Stocks/ETFs/IPOs/Analysts/News/Trending/Private/Technical Chart/Fundamental Chart/Market Movers) — Value Prism 8 route 대비 확장 IA
- Dark mode footer toggle free 노출 vs Pro 목록에도 "Ability to turn on dark mode" 표기 모순(무료 부분 지원 미확인)
- Mobile iOS **4.9(8.4K ratings)**/Google Play 4.9(9.5K) badges; subscription web+mobile same account(`/pro/` FAQ)
- Speed claim About: "This site is super fast and we aim to make everything load instantly"(`/about/`) — 유일한 perf claim
- Pricing gating: Free ads 노출→Pro "No ads"가 핵심 유인; bite 지점 저장/다운로드/알림 한도

### 2-3 아키텍처
- **9인 팀** 전체 운영, founder Kris Gunnars 2019 창립, Vefir ehf.(Iceland) 소유(`/about/`); 구체 스택 미확인

### 2-4 성능
- real-time enterprise CBOE; day open/close Nasdaq UTP consolidated tape **15-min delay consensus**; international 15-min delayed or EOD; per-stock last-updated timestamp(`/data-sources/`)
- fundamentals S&P within hours after earnings; Fiscal AI US/CA/Europe **within minutes**(`/data-sources/`)
- alert latency 미확인

### 2-5 가격/보안
- Pro **$6.58/mo annual=$79/yr**(monthly $9.99, annual=4개월 공짜), Unlimited **$16.58/mo annual**(monthly $29)(`/pro/`, `/help/faq/discounts/`)
- **60-day money back no questions**; cancel anytime button; support "normally respond within 24 hours (often much sooner)"(`/help/faq/response-time/`)
- 데이터 QA human review per stock/ETF added(`/data-sources/`); 2FA/status 미확인

### 2-6 피드백
- App Store/Play 4.9 badges 공식; 외부 불만 미확인; 구조적: 무료 ad, Pro caps(1 download/day·100 alerts·25 follows), API 부재

---

## 3. Simply Wall St — 비주얼 리포트(스노우플레이크)

### 3-1 기능
- Snowflake Screener "30-point analysis" visual filters + advanced metric filters; weekly new stock alerts; 100+ curated ideas(`/features/stock-screener/`); Free screener 결과 **Top 4 only**, saved screener alert 미발동(`support article 10072135570063`)
- Alert daily earnings/dividends/valuation/insider; saved screener "notify the moment new stocks meet criteria"; watchlist updates Smart(유료)/Limited(무료); Stock Notes&Alerts all plans(`/plans/`)
- Portfolio Free 1 Standard·10 holdings / Premium 3 Advanced·30 each / Unlimited unlimited advanced; equity curve Free last 12mo; holdings table views Free 2 vs 7+Custom; dividend analysis Limited/Unlimited; shareable portfolios; **broker sync 2,000+ brokers US&Canada + major Europe&Asia**; holdings 초과 "restrictions... not factored into portfolio's overall value"(support article)
- Company views gating(핵심): Free **5/mo** / Premium **30/mo** / Unlimited 무제한; view slot Valuation section 도달 시 차감, 복수 상장 별도 slot(AAPL NASDAQ+WBAG=2 slots), 월 리셋 subscription date 기준(support article) — Value Prism 무제한 종목 노출 대비 가장 bite하는 모델
- ETF: **4,500+ global equity ETFs** report; compare **up to 4 ETFs** side-by-side returns/drawdown/fees/size/yield + **overlap % by weight + exact common stocks**(VTI vs QQQ 예: 47% overlap by weight, VTI 90 of 3,413 common vs QQQ 90 of 100)(`/features/etf-analysis/`) — Value Prism OverlapMatrix(`src/client/features/etfs/components/OverlapMatrix.tsx`) weight/count dual-mode + sharedHoldings slice(0,12)와 직접 비교 대상
- Exports PDF/CSV **Unlimited only**, desktop only(mobile compatibility issues)(support article); Export to Excel&PDF row Free—/Premium—/Unlimited ✓(`/plans/`)
- AI Charlie all plans **Limited**("{{count}} Charlie AI messages per day" per plan counts 미확인; Unlimited tier i18n "Unlimited Charlie AI messages per day" 존재하나 table Limited×3 모순); consent portfolio/watchlist data 3rd-party AI provider 공유 opt-in "never used to train AI models" claim(`/plans/` i18n); Morning portfolio review, thesis pressure-test, Charlie Screens 자연어, autonomous background tasks(`/features/ask-charlie/`)
- Filings/transcripts: Charlie sources "Earnings Calls & Official Filings"/announcements; full transcript demo Q2 2026 Alphabet(`/features/ask-charlie/`)

### 3-2 UX/UI
- Portfolio Command Center 컨셉 features 8개(`/home/`); Snowflake 시각언어 특허 **US Design Patent #29/544/281, Community/European Design Registration #2845206**(footer)
- Mobile iOS 4.6(2.4K)/Google Play 4.6(8.7K); Trustpilot 4.3(5,000+) badge(`/gift-card/purchase`); Chrome extension overlay(footer)
- 7-day Premium trial no credit card → day 8 Free auto "That's the only time we ask for payment details"(plans FAQ); **annual plans only**(billing FAQ Why annual only)
- Passkeys/WebAuthn 지원(i18n plans); portfolio data "encrypted end to end" claim(`/home/`)

### 3-3 아키텍처
- **분석 모델 오픈소스 github.com/SimplyWallSt**(terms) — 경쟁사 유일 모델 공개; React client-rendered 관측(react.modern/graphql.modern/sentry/i18n/styled-components chunks, api.simplywall.st preconnect, Cloudflare edge)

### 3-4 성능
- page speed claims 없음 미확인; quotes delay 미확인(data sources 미조회)

### 3-5 가격/보안/라이선스
- USD 가격 client-rendered 미확인; 연간 only Premium/Unlimited 2 tiers; gift 1년(`/gift-card/purchase/`)
- **14-day money-back** new subscribers sign-up 기준, 이후 재량; gift non-refundable; refund 승인 시 access 즉시 종료+Free 전환 5–10 business days(billing FAQ refund)
- Stripe PCI Level 1; AU/EU ACH/SEPA; Apple/Google Pay 인앱 **Unlimited only**, Premium 웹 카드(billing FAQ)
- **SLA 없음 명시** "we make no commitments in regards to the minimum amount of uptime"(terms Accuracy)
- 라이선스: S&P Capital IQ special conditions — End User **personal non-commercial only**, password/userID issued by LICENSEE, **retransmission without prior written approval 금지**(terms Special Conditions) — Twelve Data 아날로그 명시; No commercial use except professional membership levels
- 호주 AFSL Sanlam Private Wealth AR 467183 일반조언 disclaimer; Financial Services Guide PDF

### 3-6 피드백
- Trustpilot 4.3(5,000+) badge만 본문 403 미확인; 벤더 5★ 큐레이션 praise quotes(home/features)
- Worst(벤더 내 실사용자): "**Only downside, no info on funds, that I can find.**"(Gary UK `/features/stock-screener/`) — ETF reports 출시로 부분 해소
- switching trigger: 연간 only·14일 환불·report 30/mo caps·export Unlimited only

---

## 4. Finviz — 고속 US 스크리너·맵

### 4-1 기능
- Screener free 필터 카테고리 Descriptive/Fundamental/Technical/News/ETF; visible Exchange/Index/Sector/Industry/Country/Market Cap/Dividend Yield/Short Float/Analyst Recom./Option-Short/Earnings Date/Avg Volume... **Trades(Elite only)**(`/screener/stocks?v=111` 실측); Elite "Unlock 20+ advanced customizable filters"(`/elite/`); universe **5,549 US stocks** 실측
- Alert free "Not Included" / Elite **Unlimited email+push**(news/ratings/insider/SEC filings/price; Portfolio·Screener match)(`/elite/` table)
- Portfolio free 1 portfolio·20 holdings vs Elite **100 portfolios·500 holdings each**
- ETF: free Limited vs Elite "full holdings data, not just the top 10... tree map"(`/elite/`)
- Export free Not Included vs Elite Included("Export Screeners, Prices, Portfolios, Groups... Automated Workflow / AI Agents"); homepage footer 무료 **Export All Screener Data (CSV)** 링크 `/api/v1/screener-export-csv` 존재(제한 미확인)
- Compare Elite up to 25 stocks custom range; peers/held by/correlation Elite; similar charts unlimited Elite; intraday maps Elite; 12 multi-layout charts Elite vs 1 free; Interactive Charts **free for everyone** new(`/blog/finviz-charts-are-now-free.../`)
- AI 공식 언급 없음 미확인

### 4-2 UX/UI
- IA Home/Screener/ETF Screener/Maps/Charts/News/Groups/Insider/Futures/Forex/Crypto/Watchlist/Portfolio/Calendar/Pricing/Help; Light/Dark toggle free top-right 실측
- 경쟁사 평가 인용: "Finviz which bears close resemblance to an Excel spreadsheet with ads"(Koyfin compare) — 경쟁사 주장이나 UI 평가로 인용
- Pricing gating bite표 전부 실측(`/elite/`): watchlists 1×10 free vs 20×100 Elite; portfolios 1 free; alerts none free; export none free; auto-refresh 3min vs 10s; price refresh 30s vs 2s; items/page 20 vs 100; financials 3y vs 10y

### 4-3/4-4 아키텍처·성능
- 공개 문서 없음 미확인; dated UI(2007-2026 copyright footer)
- delay: free quotes **1-min delayed**(NASDAQ/NYSE/AMEX); futures FAQ 20-min vs footer 15-min 내부 불일치(양쪽 인용); Elite real-time but futures still 20-min; fundamentals recalculated **every hour**; extended hours Elite premarket 4AM–9:30AM/aftermarket 4PM–8PM(`/elite/` FAQ); auto-refresh 10s Elite

### 4-5 가격/보안
- Elite **$24.96/mo billed annually** banner = **$299.50/yr annual / $39.50 monthly**(elite FAQ); free Elite trial **credit card required** auto-renew
- **30-day refunds** written request cancel first; after 30일 non-refundable
- 결제 secure payment partner card 미저장; 2FA 미확인
- **US markets only NASDAQ/NYSE/AMEX** FAQ "no plans for expanding into new markets at the moment" — Value Prism 23국 allowlist와 정반대, 글로벌 사용자 이탈 트리거=Value Prism 기회

### 4-6 피드백
- Trustpilot 403 미확인; Koyfin compare 인용 "core solid, but extra features, advanced functionality and customization are where it's lacking"; ads free·delayed free 구조적 불만 후보

---

## 5. TradingView — 글로벌 차트·스크리너·알림

### 5-1 기능
- Screeners **six**(stocks/bonds/ETFs/crypto coins/CEX/DEX pairs), **400+ filter fields 공식**(features; third-party 500+ 주장과 상이→공식 우선), 70+ stock & 70+ crypto exchanges, 1min–1mo timeframes; Pine Screener community scripts
- Pine Screener scans Essential **30/mo** → Plus 60 → Premium/Ultimate unlimited(`/pricing/` 실측)
- Alert price Essential **20** → Plus 100 → Premium 400 → Ultimate **1,000**; technical alerts same; watchlist alerts Essential 0/Plus 0/Premium 2/Ultimate 15; multi-condition up to five settings; alerts that don't expire paid; 13 built-in price conditions; drawing-tool alerts; Pine alerts; cloud any device browsers/emails/apps/webhooks; watchlist alert hundreds symbols single alert(`/pricing/`, `/features/`)
- Portfolio Portfolios product footer; broker trading 100+ trusted brokers credentials stored locally browser never servers; paper trading(`/features/`)
- Filings: **SEC filings and other documents provided by Quartr**(footer); financials 581 articles help; 100+ fundamental metrics; statements income/cashflow/balance sheet(`/features/`)
- Exports chart data export all paid tiers; strategy testing downloads spreadsheets; Basic drawings 30/chart
- **MCP server 공식**: requests/day Essential 10 → Plus 20 → Premium 50 → Ultimate 500; AI Screener scans 100/150/250/500 per month; AI alert generations 50/100/200/500; **AI Copilot paid add-on except Ultimate included** — Value Prism MCP 0 대비
- 차트 400+ built-in indicators/strategies, 100,000+ public indicators, 90+ smart drawing tools, 21 chart types, bar replay 9 speeds, seasonals, custom formulas, custom second intervals Ultimate only, tick-based Ultimate, volume footprint/TPO/session volume profile, options strategy builder greeks(`/features/`)
- News News Flow near real-time; sources **Reuters, Market Watch, Dow Jones Newswires**(features news section) — Koyfin MT Newswires와 달리 Reuters 명시; Value Prism Marketaux 단일 대비
- Data 3,539,722 instruments hundreds of feeds(`/pricing/`); 100M traders claim

### 5-2 UX/UI
- Supercharts command search global "Complete any action in seconds"(solution 43000659671); up to 16 charts per screen synchronized symbols/timeframes/drawings
- Keyboard shortcuts Help Center 전용 폴더 **24 articles** Shortcuts and tips(`/support/folders/43000561752-shortcuts-and-tips/`) — Value Prism Ctrl+K+Escape 3곳 대비 체계
- Dark/light bundles observed; **Accessibility Statement 전용 페이지** `/accessibility/`(footer); Lightweight Charts "Accessible by design... compliant with leading accessibility standards"(`/lightweight-charts/`)
- Web/desktop/mobile apps all plans synced layouts/watchlists/settings across devices(`/pricing/`)
- Pricing gating bite: Basic 1 chart/tab·30 drawings·1 saved layout·Some exchanges intraday; watchlist alerts 0 until Premium; AI Copilot add-on until Ultimate; extra real-time separate fee even paid; **Only Ultimate for professional users**(`/pricing/`)

### 5-3 아키텍처
- **Lightweight Charts™ 35KB HTML5 Canvas open-source Apache 2.0 maintained by TradingView used by 40,000+ companies** "thousands of bars... multiple updates every second"(`/lightweight-charts/`) — Value Prism v5 채택 동일 에코시스템; Advanced Charts commercial library 별도(`/free-charting-libraries/`) 가격 미확인
- data partners footer: ICE Data Services market data, FactSet reference/CUSIP, Quartr SEC filings

### 5-4 성능
- real-time extra exchange data **separately purchasable** requires paid plan or trial; **extra real-time NOT on widgets** website only eligible exchanges purchased account(pricing FAQ); US stocks bundle **$9.95/mo save $12.05/mo** 5 sources NYSE/Nasdaq/OTC non-professional only(`/us-markets-bundle/`)
- historical bars Essential 10K/Plus 10K/Premium 20K/Ultimate 40K(`/pricing/` 실측 Essential 10K); RT subscriptions up to 2/4/6/Unlimited
- alerts "run on powerful servers. Fast and robust" claim only latency 미확인

### 5-5 가격/보안
- annual special Essential **$12.95/mo**(save $24/yr) Plus $29.95 Premium $59.95 Ultimate $199.95(save up to 17% monthly↔annual toggle); Free $0 forever no card(`/pricing/`)
- refund **annual only within 14 calendar days**; no refunds upgrades/monthly/market data even same-day; chargeback ineligible
- 결제 Braintree(PayPal)/Checkout/Razorpay/dLocal/Triple-A crypto Binance Pay card 미저장; **SOC 2 Compliant** trust.tradingview.com; status page status.tradingview.com; bug bounty `/bounty/`
- Enterprise 100+ subscriptions contact sales

### 5-6 피드백
- Reddit/Trustpilot 403 미확인; Wall of Love 100M 큐레이션; 구조적 불만(공식): Basic 제한, watchlist alerts 유료화, AI Copilot add-on, professional Ultimate-only, exchange data 별도 구독

---

## G1 종합 시사점 (Phase 4 청사진 입력용)

1. 스크리너 필터·alert 상한·portfolio/broker sync·filings-transcript 전문검색 모든 G1이 Value Prism 초과 — Koyfin 5,900 filters/500 alerts, SWS ETF overlap up to 4 funds % by weight+exact common stocks 직접 벤치마크
2. AI: Koyfin KAI(대화형+인앱 도구 실행)·StockAnalysis AI Analyst·SWS Charlie(portfolio context) 모두 **실시간 interactive** vs Value Prism weekday batch-only — Art.50 badge/provenance는 SWS consent·StockAnalysis ai-policy와 같은 투명성 라인에서 경쟁력 유지
3. 데이터 라이선스 아날로그(Twelve Data류): Koyfin financials export/API 차단, StockAnalysis "display not redistribute", SWS S&P Capital IQ personal non-commercial retransmission 금지 — Value Prism EODHD Enterprise 게이트(`market-data/index.ts:375-380`)와 동일 제약 전제 설계 필요
4. 환불/트라이얼 UX: Koyfin 7일+30일 100%, StockAnalysis 60일, Finviz card trial 30일, TradingView annual-only 14일, SWS 14일 annual-only — 유료화 정책 참고치
5. 모바일: TradingView/SWS/StockAnalysis 전앱 보유 vs Value Prism 웹 only — 로드맵 우선순위 근거
