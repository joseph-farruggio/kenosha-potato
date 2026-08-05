# The Kenosha Potato Project — website

A modern static rebuild of the historical Kenosha Potato Project catalog: a
searchable, filterable collection of 400+ rare and heirloom potato varieties,
plus the "Growing from True Seed (TPS)" guide.

Built with [Astro](https://astro.build) (static output, no server needed).

## How it's put together

The site is generated from the three original archived HTML files in
[`data-source/`](./data-source) via a two-step pipeline:

| Step | Command | What it does |
|------|---------|--------------|
| 1. Extract | `npm run extract` | Parses the legacy GoLive tables into clean JSON: [`src/data/varieties.json`](./src/data/varieties.json) (404 varieties with color, texture, shape, season, heritage, description, source, grower, kitchen notes) and [`src/data/tps.json`](./src/data/tps.json) (seed-setter list). |
| 2. Images | `npm run images` | Downloads the 400 variety photos + logo from the still-live legacy site (`curzio.com/N/`) into [`public/images/`](./public/images). Idempotent — skips files already present. |
| 3. Build | `npm run build` | Renders the static site to `dist/`. |

`npm run extract` is deterministic and safe to re-run — edit the source HTML or
the parser in [`scripts/extract.mjs`](./scripts/extract.mjs) and regenerate.

## Develop

```bash
npm install
npm run extract     # regenerate data (already committed)
npm run images      # fetch photos (only needed once)
npm run dev         # local dev server
npm run build       # production build -> dist/
```

## Data notes

- **404 varieties**; 400 have a full catalog description + photo. The remaining
  4 (`Purple Sun`, `Shetland Black`, plus two variant listings) had no
  description or photo in the source and render with their traits only.
- The source reused some anchor ids and split a few names across tags; the
  extractor joins directory ↔ catalog **by name** (not the unreliable anchors)
  and merges split-name fragments. See comments in `scripts/extract.mjs`.
- Varieties are color-coded by flesh/skin: white, yellow, red/pink, blue/black.

## Structure

```
data-source/            original archived HTML (input)
scripts/extract.mjs     HTML -> JSON parser
scripts/download-images.mjs
src/data/               generated JSON
src/lib/catalog.js      data helpers, labels, stats
src/components/         VarietyCard
src/pages/              index, catalog, about, growing-from-seed, varieties/[slug]
public/images/          downloaded photos
```

## Deploy

Any static host works (Netlify, Cloudflare Pages, GitHub Pages, Vercel). Build
command `npm run build`, output directory `dist/`. Set the real domain in
[`astro.config.mjs`](./astro.config.mjs) (`site`).
