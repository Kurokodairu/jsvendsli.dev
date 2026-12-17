# Design: `// lab` — DS & Applied AI Experiment Log for `jsvendsli.dev`

**Date:** 2026-12-18
**Status:** Approved
**Scope:** Project (multi-part static build pipeline + homepage integration + `/lab/` pages + terminal data visuals)

---

## 1. Intent & Why

`jsvendsli.dev` already stands out for its hand-crafted, zero-framework, anti-template aesthetic: a procedural Three.js ASCII crocodile (`src/croc.ts`, `src/scene.ts`), a live sanitized homelab tree (`src/homelab.ts`, `infra/homelab-status/status.py`), inlined `JetBrains Mono Variable`, and `curl jsvendsli.dev/croc`.

However, visitors currently have no signal that Jørgen is a Data Science student or what he is building in ML and Applied AI. At the same time, modern Data Science (2026) has moved beyond static notebook dumps: employers and peers look for **empirical discipline**—framing a problem, designing an evaluation/validation setup, iterating systematically (v1 → v2 → v3), and analyzing failure modes—across tabular ML, Applied AI systems (RAG/retrieval, small-model fine-tuning, agent workflows), and messy real-world datasets.

`// lab` gives `jsvendsli.dev` a dedicated, engineering-grade experiment log that:
- Signals modern DS & Applied AI rigor even while Jørgen is early in his studies.
- Preserves the site's exact `#000` / `#ededed` / `#7dffa0` monospace craft and fast static performance.
- Makes publishing a new experiment as lightweight as adding a Markdown file and optional notebook-exported JSON, then pushing to `main`.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Three first-class experiment categories:**
  - `kaggle`: Tabular ML competitions, cross-validation strategy, feature engineering, error analysis.
  - `ai-eval`: Applied AI systems (RAG/retrieval, fine-tuning smaller models, agent workflows) measuring v2 vs v1 across quality, latency, and cost.
  - `data`: Real-world data investigations using messy public datasets (e.g., Norwegian public data such as Entur/Ruter, SSB, electricity prices).
- **Zero-friction authoring:** Each experiment lives in `content/lab/<slug>/` with `index.md` (YAML frontmatter + Markdown write-up) and an optional `metrics.json` exported from Python/Kaggle notebooks.
- **Notebook-driven terminal visuals:** Render crisp, static-first SVG/HTML charts directly from `metrics.json` in the site's terminal palette (`#7dffa0` kept/improved, `#ff5f5f` reverted/regressed, `#7a7a7a` baseline/dim)—supporting metric progression across runs, iteration delta tables, and optional comparison/error breakdowns.
- **Real static pages & shareable previews:** Pre-render `dist/lab/index.html`, `dist/lab/<slug>/index.html`, and `dist/lab/rss.xml` at build time so every experiment has its own `<title>`, `<meta name="description">`, and OpenGraph tags (`og:title`, `og:description`, `og:url`, `og:image` defaulting to `https://jsvendsli.dev/og.png` with an optional per-experiment `ogImage` frontmatter override).
- **Build-time validation:** Invalid frontmatter or `metrics.json` fails `npm run build` with actionable error messages.
- **Homepage identity upgrade:** Lightly update the homepage to communicate DS student identity, link to `/lab/`, display the latest 3 published experiments in a `// lab` block, expand `// contact` with Kaggle (`https://www.kaggle.com/jrgensvendsli`, omitting LinkedIn for now), and add click-to-copy feedback on `curl jsvendsli.dev/croc`.
- **Starter kit for authoring:** Include `content/lab/_template/` containing a template `index.md`, example `metrics.json`, and a tiny zero-dependency Python helper (`export_metrics.py`) for exporting `metrics.json` from Kaggle notebooks or local eval scripts.

### Non-Goals
- No homelab telemetry charts or server metrics graphs (explicitly excluded).
- No backend server, database, comments system, or CMS.
- No migration to a frontend framework (no Astro, React, Next.js, or Tailwind).
- No heavy client-side charting library (no Chart.js, D3, Plotly, or ECharts).

### Anti-Goals
- **Do not bloat or degrade the homepage:** The ASCII crocodile WebGL intro, scroll scatter/reform choreography (`src/main.ts`), and homelab tree must remain fast and visually uncluttered.
- **Do not look like a generic blog or raw Jupyter export:** No hero stock photos, no "5 min read" badges, no raw notebook cell dumps.
- **Do not publish fabricated results as real work:** Never ship fake Kaggle scores or fake evals on the live site; handle 0 published entries gracefully until real experiments are added.

---

## 3. Constraints

- **Stack:** Vite 8 (`appType: 'mpa'`), TypeScript, Node 24 in GitHub Actions (`.github/workflows/pages.yml`), deployed as static files in `dist/` to GitHub Pages.
- **Routing:** Must work identically in `vite dev`, `vite preview`, and GitHub Pages for `/`, `/lab/`, `/lab/<slug>/`, `/lab/rss.xml`, and preserve the existing `404.html` fallback for unknown routes (`vite.config.ts`).
- **Design tokens:** Reuse existing CSS variables (`--fg: #ededed`, `--dim: #7a7a7a`, `--accent: #7dffa0`, `--mono: "JetBrains Mono Variable", ...`, `#ff5f5f` for regressions/reverted).
- **Accessibility & progressive enhancement:** All experiment prose, iteration tables, and SVG charts render in static HTML so pages are readable with JavaScript disabled; `prefers-reduced-motion: reduce` is respected everywhere; full keyboard navigation and focus-visible states match existing styles.

---

## 4. Approaches Considered

1. **Native Vite Static Builder Plugin (Picked):**
   Keep the existing Vite + TypeScript + vanilla CSS stack. Add a build-time Vite plugin that reads `content/lab/<slug>/`, validates frontmatter and `metrics.json`, injects the latest 3 entries into `index.html`, emits static HTML for `/lab/` and `/lab/<slug>/` plus `/lab/rss.xml`, and renders terminal SVG charts at build time with tiny progressive JS enhancement (`src/lab.ts`).
   - *Why picked:* Zero framework overhead, preserves the hand-crafted architecture and fast builds, gives every experiment real static HTML and OpenGraph link previews, and keeps authoring to "add folder + push."
2. **Migrate the site to Astro (Rejected):**
   Gives MDX and Content Collections out of the box, but rewrites the build pipeline and adds framework weight to a lean single-repo site that doesn't need MDX components.
3. **Client-side `/lab/` SPA (Rejected):**
   Simplest Vite config, but breaks per-experiment OpenGraph previews on LinkedIn/Discord/X and causes a blank loading flash before JS fetches content.

---

## 5. Architecture & Content Contract

### 5.1 Directory Structure

```text
content/
  lab/
    _template/
      index.md              # Documented authoring template (excluded from build)
      metrics.json          # Documented metrics schema example
      export_metrics.py     # Zero-dep Python helper to export metrics.json
    <slug>/
      index.md              # Required: frontmatter + Markdown write-up
      metrics.json          # Optional: structured run/eval metrics for charts
scripts/
  lab-build.ts              # Content loader, schema validator, HTML/SVG/RSS generator
  lab-plugin.ts             # Vite plugin (dev server middleware + HMR + build emit)
src/
  lab.css                   # Shared terminal styling for /lab/ and /lab/<slug>/
  lab.ts                    # Lightweight client JS (category filter, chart hover readout, copy buttons)
```

### 5.2 Experiment Frontmatter Schema (`content/lab/<slug>/index.md`)

```yaml
---
title: "RAG Chunking & Rerank Eval"
kind: ai-eval                  # required: "kaggle" | "ai-eval" | "data"
status: shipped                # required: "running" | "shipped" | "shelved"
date: 2026-12-20               # required: YYYY-MM-DD (initial publish date)
updated: 2026-12-22            # optional: YYYY-MM-DD
summary: "Comparing fixed vs semantic chunking and cross-encoder reranking on 120 domain Q&A pairs."
headlineMetric: "+14% recall@5 · -38% p95 latency"
tags: ["rag", "evals", "retrieval"]   # optional
links:                         # optional
  repo: "https://github.com/Kurokodairu/..."
  notebook: "https://www.kaggle.com/code/..."
  competition: "https://www.kaggle.com/competitions/..."
  dataset: "https://..."
ogImage: "/lab/rag-chunking-eval/og.png" # optional (defaults to https://jsvendsli.dev/og.png)
draft: false                   # optional (default false); drafts show in `vite dev` only
---
```

**Recommended write-up structure inside `index.md`** (enforced by `_template/index.md`, flexible in Markdown):
1. `## Hypothesis & Problem` — What question is being tested and why it matters.
2. `## Eval / Validation Setup` — Split strategy, leakage prevention, metric definition, or eval dataset design.
3. `## What Worked & What Flopped` — Interpretation of the iteration log (why v2 beat v1, or why an idea was reverted).
4. `## Failure Analysis` — Concrete examples/buckets of where the model or pipeline still fails.
5. `## Next / Takeaways` — What this changes for the next iteration.

### 5.3 Structured Metrics Schema (`content/lab/<slug>/metrics.json`, optional)

```json
{
  "primaryMetric": {
    "name": "Recall@5",
    "unit": "%",
    "higherIsBetter": true,
    "precision": 1
  },
  "runs": [
    {
      "id": "v0",
      "label": "baseline (512-tok fixed)",
      "score": 64.2,
      "status": "baseline",
      "secondary": { "p95_ms": 420, "cost_1k": "$0.18" }
    },
    {
      "id": "v1",
      "label": "semantic chunking",
      "score": 71.8,
      "status": "kept",
      "note": "fewer mid-sentence splits",
      "secondary": { "p95_ms": 390, "cost_1k": "$0.18" }
    },
    {
      "id": "v2",
      "label": "HyDE query rewrite",
      "score": 69.5,
      "status": "reverted",
      "note": "hallucinated jargon hurt precision",
      "secondary": { "p95_ms": 910, "cost_1k": "$0.44" }
    },
    {
      "id": "v3",
      "label": "bge-reranker-small top-20→5",
      "score": 78.2,
      "status": "kept",
      "note": "best quality/latency balance",
      "secondary": { "p95_ms": 260, "cost_1k": "$0.21" }
    }
  ],
  "breakdowns": [
    {
      "title": "remaining failure modes (n=26 misses)",
      "unit": "%",
      "items": [
        { "label": "table/figure extraction loss", "value": 46, "highlight": "bad" },
        { "label": "ambiguous multi-hop query", "value": 31, "highlight": "neutral" },
        { "label": "acronym mismatch", "value": 23, "highlight": "neutral" }
      ]
    }
  ]
}
```

### 5.4 Terminal Visuals Rendered from `metrics.json`

All charts are rendered at build time into clean semantic SVG + HTML using the site's monospace palette (zero runtime chart dependencies):
1. **Run Progression Chart (SVG):** Step/line plot of `runs[].score` in order, with:
   - Baseline dashed horizontal reference line.
   - Distinct markers: hollow circle (`baseline`), `#7dffa0` filled circle (`kept`), `#ff5f5f` `×` (`reverted`).
   - Clear delta badge (`+14.0% vs baseline`, computed according to `higherIsBetter`).
   - Accessible `<title>`/`aria-label` + progressive hover/focus readout via `src/lab.ts`.
2. **Iteration Log Table (HTML):** Monospace table listing `id`, `label`, `score`, `delta` (signed, green if improved per `higherIsBetter`, red if regressed), any `secondary` columns (e.g., `p95_ms`, `cost_1k`), and `status` badge.
3. **Breakdown Bars (HTML/SVG, optional):** Horizontal monospace bar charts for each entry in `breakdowns` (supports optional `baseline` comparison marker for v1 vs v2 trade-offs).

### 5.5 Pages & Homepage Integration

#### Homepage (`index.html`, `src/style.css`, `src/main.ts`)
- **Meta & Hero:**
  - Update `<meta name="description">` and `og:description` to reflect Data Science, Applied AI experiments, homelab, and ASCII croc.
  - Update hero subtitle to `# aka kurokodairu · data science student` (no city/location fluff).
- **Top Nav:** Add `lab` link (`/lab/`) between `homelab` and `projects`.
- **`// lab` Section (inside `.work`, between `// homelab` and `// projects`):**
  - Displays up to 3 latest published experiments sorted by `date` desc, showing `kind`, `title` (linked to `/lab/<slug>/`), `headlineMetric`, and `[status]`, plus an `all experiments ↗` link to `/lab/`.
  - **Empty state (0 published entries):** Shows a clean 2-line terminal status (`no published runs yet — experiments in progress`) linking to `/lab/` so nothing looks broken before the first real experiment ships.
- **`// contact`:**
  - Add `kaggle: "kaggle.com/jrgensvendsli"` linking to `https://www.kaggle.com/jrgensvendsli` inside the JSON object block (omit LinkedIn for now).
  - Add click-to-copy on `curl jsvendsli.dev/croc` with subtle inline feedback (`copied`).

#### Lab Index (`/lab/index.html`)
- Same fixed header (`jsvendsli.dev` + nav with `lab` active) and Oslo/source footer.
- Title `// lab` + one-line description (`empirical notes on tabular ml, applied ai evals, and messy data`) + link to `/lab/rss.xml`.
- Filter bar: `all` | `kaggle` | `ai-eval` | `data` (progressive JS filter synced to `?kind=...`; all entries visible in static HTML by default).
- Scannable list showing date, kind tag, title, summary, headline metric, and status.

#### Experiment Detail (`/lab/<slug>/index.html`)
- Breadcrumb back to `← /lab`.
- Header block: `kind` + `status` + `date` (and `updated` if set), `<h1>` title, 1-line summary, headline metric callout, and external links row (`repo ↗`, `notebook ↗`, `competition ↗`, `dataset ↗`).
- Metrics panel (when `metrics.json` exists): Run Progression Chart + Iteration Log Table + optional Breakdown Bars.
- Rendered Markdown write-up with clean monospace typography, syntax-highlighted code blocks with copy buttons, and prev/next experiment navigation at the bottom.

#### RSS Feed (`/lab/rss.xml`)
- Valid RSS 2.0 XML containing all non-draft experiments with `<title>`, `<link>`, `<guid>`, `<pubDate>`, and `<description>`.

---

## 6. Decisions Made vs. Left to the Builder

### Decided Here
- Stack stays Vite 8 + TypeScript + vanilla CSS (Approach 1).
- Content format is `content/lab/<slug>/index.md` + optional `metrics.json`, validated strictly at build time.
- Three experiment kinds: `kaggle`, `ai-eval`, `data`; three statuses: `running`, `shipped`, `shelved`.
- Homepage displays latest 3 entries (or a clean empty state if 0 published); drafts are visible in `vite dev` only. Ship with 0 published experiments (no fake/placeholder entries on the live site).
- Hero subtitle updated to `# aka kurokodairu · data science student`.
- `// contact` adds `kaggle` (`https://www.kaggle.com/jrgensvendsli`) only; LinkedIn omitted for now.
- Per-experiment `og:image` defaults to `https://jsvendsli.dev/og.png` with an optional `ogImage` frontmatter override (agent call).
- Charts are static build-time SVG/HTML with light progressive JS enhancement (`src/lab.ts`), no external chart libraries.

### Left to the Builder
- Choice of minimal Markdown + YAML frontmatter parsing packages (e.g., `marked` + `js-yaml`, or equivalent) and lightweight build-time code block highlighting.
- Exact SVG layout dimensions, tick formatting, and responsive breakpoints for narrow screens.
- Vite dev-server routing/HMR implementation details and unit/build verification test structure.
- Exact copy of `content/lab/_template/export_metrics.py` helper API (keep it zero-dependency Python stdlib).
