# 03. 현재 프로젝트 vs 외부 레퍼런스 6대 축 심층 해부 (Deep-Dive Analysis) — 인덱스

> Phase 3 산출물. 선정된 19개 대상 전수를 현재 프로젝트(Value Prism)와 1:1 대조. 분량 초과로 대상별 하위 파일로 분할 저장.
> 인덱싱: 본 파일은 요약+매트릭스 포인터, 상세는 하위 파일.

## 하위 파일 목록

| 파일 | 그룹 | 대상 |
|---|---|---|
| `03a-commercial.md` | G1 상용 | Koyfin·StockAnalysis.com·Simply Wall St·Finviz·TradingView |
| `03b-opensource.md` | G2 오픈소스 | OpenBB ODP·TradingAgents·daily_stock_analysis·edgartools·QuantConnect/Lean·domechn/etf-overlap |
| `03c-adjacent.md` | G3 인접 | SEC EDGAR FTS 공식·lightweight-charts v5·actualbudget·TradingView screener free-model |
| `03d-failures.md` | G4 실패 | Motif·OpenBB사 청산·Estimize·Sentieo |

## 6대 축 공통 비교 프레임 (모든 하위 파일 동일 적용)

1. 기능 완성도 및 엣지 케이스
2. UX/UI 및 인터랙션 디자인
3. 아키텍처 및 코드베이스 설계
4. 성능 및 최적화
5. 안정성·보안·운영성·라이선스
6. 실제 사용자 피드백 및 이탈 트리거

## 축별 현재 프로젝트 고정값 (대조 기준, `01-as-is-baseline.md` 참조)

- 기능: 21 API/8 SPA 라우트, 스크리너 필터 9종+정렬 9종, 프리셋 6종, watchlist CRUD, ETF overlap/xray POST, CSV export only, AI 배치 3단계+진단 3종/일+브리핑 1종/일, 알림 0, 포트폴리오 트래킹 없음, 백테스트 없음, 오프라인 없음
- UX: Light/Dark 1-click, EN/KO 489키, Ctrl+K, Escape 패턴 3곳, a11y 결함 S2-01~05, CLS S6-05, soft 404 S6-03
- 아키텍처: Hono+D1+KV+Static Assets, 어댑터 8종 단일 파이프라인, GitHub Actions 유일 쓰기 경로, 317라인 Repository 단일 결합
- 성능: L1 60s/L2 300s 캐시, quote KV 900s/21600s, FX 6h, chunk cap 7 credits/run, bundle react-vendor 83.50kB gzip
- 안정성/보안/라이선스: fail-closed ENVIRONMENT, Apache-2.0 NOTICE lightweight-charts attributionLogo, MIT/AGPL 차용 주의, secrets Git 미커밋
- 피드백: 운영 실측 S3/S6 결함(합성봉 38/45종목 최종봉 2026-12-04·CLS 3라우트·soft 404), 사용자 피드백 채널 없음(미확보)

[상세 분석은 하위 파일 참조]
