---
name: "Value Prism — Halftone Cyan"
description: "Airy, editorial-tech intelligence terminal for global developed value ETFs, pairing pure white and ice-sky surfaces with Halftone Cyan textures, Deep Cobalt authority, and Halftone Pink AI synthesis framing."
---

## Overview

Value Prism is a Global Developed Value ETF Intelligence Terminal built for institutional-minded retail and quantitative researchers tracking 7 anchor developed-market value ETFs (`IWVL`, `XDEV`, `EFV`, `VLUE`, `VTV`, `DFIV`, `AVDV`) across 23 MSCI World markets.
**Stitch V2 Project ID:** `10499632730329761062`

The **Halftone Cyan** system replaces legacy gray-slate financial boxes with an airy, editorial-tech aesthetic: generous `16px` rounded cards, pill-shaped navigation and filter controls, expressive neo-grotesque display typography (`Plus Jakarta Sans`), tabular `JetBrains Mono` numerics, and delicate CSS halftone cyan dot-matrix textures (`radial-gradient`) in hero/status headers. Factual market data is anchored in Deep Cobalt (`#0B3D91`) and Halftone Cyan (`#00A3D9`), while AI-generated synthesis is strictly framed in Halftone Pink (`#FF5CAE`) with `EU AI Act Art. 50` provenance badges.

## Colors

The strict **Halftone Cyan** (`05/10`) palette governs both **Light** (primary editorial workspace) and **Dark** (Deep Cobalt-Obsidian terminal) modes:

- **Brand & Palette Tokens**: `#FFFFFF` (Pure White), `#EEF6FF` (Ice Sky), `#FF5CAE` (Halftone Pink for AI framing), `#00A3D9` (Halftone Cyan for active accents and dot-matrix textures), `#0B3D91` (Deep Cobalt for primary CTAs, brand ink, and dark-mode structural anchor).
- **Accessible Ink Pairing**: On light surfaces, `#00A3D9` pairs with `#006689` / `#0B3D91` for small text, and `#FF5CAE` pairs with `#8E1153` magenta ink for WCAG AA >= 4.5:1 legibility.
- **Semantic Market Movement**: Positive, Warning, and Negative roles carry explicit signs (`+`/`-`) and text labels—never color alone.

```yaml
colors:
  halftone-white: "#FFFFFF"
  ice-sky: "#EEF6FF"
  halftone-pink: "#FF5CAE"
  halftone-pink-bright: "#FF75BC"
  magenta-ink: "#8E1153"
  halftone-cyan: "#00A3D9"
  halftone-cyan-bright: "#2EC4F1"
  cyan-ink: "#006689"
  deep-cobalt: "#0B3D91"
  light:
    primary: "#0B3D91"
    on-primary: "#FFFFFF"
    primary-container: "#EEF6FF"
    on-primary-container: "#0B3D91"
    secondary: "#006689"
    on-secondary: "#FFFFFF"
    secondary-container: "#E2F3FF"
    on-secondary-container: "#004C68"
    tertiary: "#8E1153"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#FFECF1"
    on-tertiary-container: "#8E1153"
    background: "#F6FAFF"
    on-background: "#0B192E"
    surface: "#F6FAFF"
    surface-dim: "#D7E6F7"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EEF6FF"
    surface-container: "#E4EFFB"
    surface-container-high: "#D7E6F7"
    surface-container-highest: "#C7DBF2"
    on-surface: "#0B192E"
    surface-variant: "#E4EFFB"
    on-surface-variant: "#3D4F6B"
    outline: "#6B82A6"
    outline-variant: "#D0E2F5"
    inverse-surface: "#0B192E"
    inverse-on-surface: "#EEF6FF"
    inverse-primary: "#2EC4F1"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    positive: "#006C45"
    on-positive: "#FFFFFF"
    positive-container: "#E6F7EF"
    on-positive-container: "#004D30"
    warning: "#9B4500"
    on-warning: "#FFFFFF"
    warning-container: "#FFF2E5"
    on-warning-container: "#662C00"
    negative: "#BB0F43"
    on-negative: "#FFFFFF"
    negative-container: "#FFECEF"
    on-negative-container: "#80072B"
  dark:
    primary: "#2EC4F1"
    on-primary: "#04182B"
    primary-container: "#0B3D91"
    on-primary-container: "#D6E8FF"
    secondary: "#78D1FF"
    on-secondary: "#002B3D"
    secondary-container: "#004C68"
    on-secondary-container: "#C3E8FF"
    tertiary: "#FF75BC"
    on-tertiary: "#3D0023"
    tertiary-container: "#63003C"
    on-tertiary-container: "#FFD8E5"
    background: "#060D1C"
    on-background: "#EAF2FF"
    surface: "#060D1C"
    surface-dim: "#040914"
    surface-bright: "#14274A"
    surface-container-lowest: "#040914"
    surface-container-low: "#0A1529"
    surface-container: "#0E1D38"
    surface-container-high: "#14274A"
    surface-container-highest: "#1D3766"
    on-surface: "#EAF2FF"
    surface-variant: "#14274A"
    on-surface-variant: "#9DB4D6"
    outline: "#3B598C"
    outline-variant: "#1D3766"
    inverse-surface: "#EAF2FF"
    inverse-on-surface: "#060D1C"
    inverse-primary: "#0B3D91"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    positive: "#4ADE80"
    on-positive: "#002914"
    positive-container: "#053B20"
    on-positive-container: "#BBF7D0"
    warning: "#FBBF24"
    on-warning: "#331A00"
    warning-container: "#4D2800"
    on-warning-container: "#FDE68A"
    negative: "#FF8797"
    on-negative: "#400011"
    negative-container: "#670020"
    on-negative-container: "#FFD9DC"
```

## Typography

Expressive neo-grotesque display headings in **Plus Jakarta Sans** establish editorial authority, **Inter** carries crisp analytical prose and UI controls, and **JetBrains Mono** renders all prices, yields, ratios, and tickers with strict `tabular-nums` alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 36px
    fontWeight: 800
    lineHeight: 44px
    letterSpacing: -0.025em
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 28px
    fontWeight: 800
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 15px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0em
  body-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0em
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0em
  label-lg:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.01em
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.02em
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 14px
    letterSpacing: 0.05em
  stat-lg:
    fontFamily: "JetBrains Mono"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.02em
  stat-mono:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0em
  ticker-mono:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.02em
```

## Layout & Spacing

Desktop screens target a `1440px` viewport with a `1392px` max-width content container and `24px` horizontal page padding, built on a 12-column CSS Grid with `16px` gutters (`8+4` primary workspaces, `4-column` KPI and mover matrices). Sticky single-row navigation sits at `64px` height; sub-routes add a `36px` `#EEF6FF` (or `#0A1529` dark) anchor-ETF pill ribbon directly beneath.

## Elevation & Depth

Cards sit on `#FFFFFF` over a `#F6FAFF` canvas with subtle cobalt-tinted borders (`1px solid #D0E2F5` light / `1px solid #1D3766` dark) and soft cobalt ambient shadows (`0 4px 20px -4px rgba(11, 61, 145, 0.06)` in light mode). No backdrop blur or glassmorphism is used on sticky headers.

- **Halftone Dot-Matrix Texture**: Hero/status headers and section accent bands apply a delicate CSS `radial-gradient` cyan dot-matrix wash (`background-image: radial-gradient(rgba(0, 163, 217, 0.16) 1px, transparent 1px); background-size: 8px 8px;`)—kept strictly behind non-numerical headers or subtle edge bands so figures remain crisp.
- **Focal Workspace Accent**: Primary analytical modules (Treemap, TradingView Chart) carry a `2px` top accent rule in `#00A3D9`.
- **AI Synthesis Framing**: AI modules (`Gemini Daily Rotation Brief`, `Value Thesis vs. Value Trap`) use `#FF5CAE` top/border framing, a soft `#FFECF1` (light) / `#2B0A22` (dark) header wash, and an `EU AI Act Art. 50` provenance pill.

## Shapes

Generous `16px` (`rounded-2xl`) card corners replace sharp legacy boxes, paired with `9999px` (`rounded-full`) pill navigation links, filter chips, ETF badges, and primary action buttons. Inner nested wells and table headers step down to `12px` (`rounded-xl`) or `10px` (`rounded-lg`).
