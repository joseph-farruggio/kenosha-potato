// Extracts structured data from the three legacy Kenosha Potato Project HTML files
// (Adobe GoLive table layouts) into clean JSON consumed by the Astro site.
//
//   data-source/PotatoProject.htm  -> the 400+ variety directory table (attributes)
//   data-source/PotatoCatalog.htm  -> per-variety descriptions + photos
//   data-source/Potato_starting_from_seed.htm -> the True Potato Seed (TPS) article
//
// Output: src/data/varieties.json, src/data/tps.json, src/data/images-manifest.json

import * as cheerio from 'cheerio';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const src = (f) => join(root, 'data-source', f);
const out = (f) => join(root, 'src', 'data', f);

const read = (f) => readFileSync(src(f), 'latin1'); // files are iso-8859-1

// ---------- helpers ----------
const COLOR_MAP = {
  '#ffbb00': 'white',
  '#d1e200': 'yellow',
  'red': 'red',
};
// no font color on the name => blue/black flesh or skin
const colorFromAttr = (c) => (c ? (COLOR_MAP[c.toLowerCase()] ?? 'blue') : 'blue');

const clean = (s) =>
  (s ?? '')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();

const slugify = (s) =>
  clean(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&[a-z]+;/g, '') // stray entities
    .replace(/['’.()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// Safe local filename for an image whose source name may contain apostrophes,
// encoded spaces (%20), or an uppercase .JPG extension.
function sanitizeImg(f) {
  if (!f) return null;
  let s;
  try { s = decodeURIComponent(f); } catch { s = f; }
  return s.replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.JPG$/, '.jpg');
}

// normalized key for fuzzy filename<->name matching
const normKey = (s) =>
  clean(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&[a-z]+;/g, '')
    .replace(/[^a-z0-9]/g, '');

// Split "Achirana, aka Achirana INTA" / "All Blue (aka many names)" into display + synonyms
function parseName(raw) {
  const name = clean(raw);
  let display = name;
  const synonyms = [];
  // parenthetical
  const paren = display.match(/^(.*?)\s*\((.*)\)\s*$/);
  let parenNote = null;
  if (paren) {
    display = clean(paren[1]);
    parenNote = clean(paren[2]);
  }
  // "aka" splits
  const akaMatch = display.split(/,?\s*\baka\b\s*/i);
  if (akaMatch.length > 1) {
    display = clean(akaMatch[0]);
    for (const s of akaMatch.slice(1)) if (s) synonyms.push(clean(s));
  }
  // slash synonyms e.g. "Black Mignion / The Cup"
  if (/\s\/\s/.test(display)) {
    const parts = display.split(/\s*\/\s*/);
    display = clean(parts[0]);
    for (const s of parts.slice(1)) if (s) synonyms.push(clean(s));
  }
  if (parenNote && /aka|synonym|blue|red|name/i.test(parenNote)) synonyms.push(parenNote);
  return { display, synonyms };
}

// ---------- 1. DIRECTORY (attributes) ----------
function parseDirectory() {
  const $ = cheerio.load(read('PotatoProject.htm'));
  const rows = [];
  let prevTd = null; // to merge names split across consecutive <a> in one <td>

  $('a[href^="PotatoCatalog.htm#Anchor"]').each((_, a) => {
    const $a = $(a);
    const td = $a.closest('td').get(0);

    // continuation of a split name (same <td> as the previous link)
    if (td && td === prevTd && rows.length) {
      const last = rows[rows.length - 1];
      last.name = clean(last.name + $a.text());
      last.slug = slugify(last.name);
      return;
    }
    prevTd = td;

    const anchor = $a.attr('href').split('#')[1];
    const color = colorFromAttr($a.find('font').attr('color'));
    const rawName = $a.text();
    const $row = $a.closest('tr');
    const cells = $row.children('td').toArray().map((c) => clean($(c).text()));
    const nameIdx = $row.children('td').toArray().findIndex((c) =>
      $(c).find('a[href^="PotatoCatalog.htm#Anchor"]').length > 0
    );
    const attr = cells.slice(nameIdx + 1);
    const [year, hs, waxy, starchy, round, long, early, late] = attr;

    const { display, synonyms } = parseName(rawName);
    rows.push({
      anchor,
      name: display,
      synonyms,
      slug: slugify(display),
      color, // white | yellow | red | blue
      heritage: year || null, // "LR", a year, or null
      highSet: /HS/i.test(hs || ''),
      seedCrowd: /SC/i.test(hs || ''),
      texture: waxy ? 'waxy' : starchy ? 'starchy' : null,
      shape: round ? 'round' : long ? 'long' : null,
      season:
        /XX/.test(early || '') ? 'exceptionally-early'
        : early ? 'early'
        : /XX/.test(late || '') ? 'very-late'
        : late ? 'late'
        : null,
    });
  });
  return rows;
}

// ---------- 2. CATALOG (descriptions + images) ----------
// The source reuses some Anchor ids for different varieties, so we DON'T key by
// anchor. We produce an ordered list of catalog entries (each with its own name +
// description) and associate the nearest photo by document order.
function parseCatalog() {
  const $ = cheerio.load(read('PotatoCatalog.htm'));
  const nodes = []; // ordered {kind:'entry'|'img', ...}
  const catEntries = [];
  const imagesInOrder = [];
  let counter = 0;

  $('*').each((_, el) => {
    if (el.tagName === 'a' && $(el).attr('name')?.startsWith('Anchor')) {
      const anchor = $(el).attr('name');
      const $td = $(el).closest('td');
      // Two source layouts: <b><a name>Name</b> OR <a name></a><font><b>Name</b>.
      // The variety name is always the first <b> inside the enclosing <td>.
      const rawName = clean($td.find('b').first().text());
      if (!rawName) return;
      const paras = [];
      $td.find('p').each((__, p) => {
        const t = clean($(p).text());
        if (t && t !== ' ') paras.push(t);
      });
      let source = null, grower = null, kitchenNotes = null;
      const body = [];
      for (const t of paras) {
        if (/^Source:/i.test(t)) source = clean(t.replace(/^Source:/i, ''));
        else if (/^Local grower:/i.test(t)) grower = clean(t.replace(/^Local grower:/i, ''));
        else if (/best use/i.test(t)) {
          // Drop the boilerplate "(What's the) best use in the kitchen [for this X variety]?/:"
          // Keep only substantive tasting/recipe prose that follows.
          let note = clean(t.replace(/^.*?best use.*?[?:]/i, ''));
          note = note.replace(/^[:\-\s]+/, '').trim();
          const trivial = /^(very\s+|multi[\s-]?purpose[\s,.-]*)*(waxy|starchy|multi[\s-]?purpose)?[\s.,\-]*$/i;
          if (note && note.length > 12 && !trivial.test(note)) kitchenNotes = note;
        } else body.push(t);
      }
      const { display, synonyms } = parseName(rawName);
      const entry = {
        anchor, rawName, name: display, synonyms,
        description: body.join('\n\n'), source, grower,
        kitchenNotes, image: null, idx: counter,
      };
      catEntries.push(entry);
      nodes.push({ kind: 'entry', entry, idx: counter++ });
    }
    if (el.tagName === 'img') {
      const s = $(el).attr('src') || '';
      if (s.startsWith('Potato_pix/')) {
        const file = s.replace('Potato_pix/', '');
        nodes.push({ kind: 'img', img: file, idx: counter++ });
        imagesInOrder.push(file);
      }
    }
  });

  // Associate each catalog entry with the nearest (in doc order) unused image.
  const usedImg = new Set();
  const imgNodes = nodes.filter((n) => n.kind === 'img');
  // Greedy: process entries in order, take nearest unused image within a window.
  for (const e of catEntries) {
    let best = null, bestDist = Infinity;
    for (const im of imgNodes) {
      if (usedImg.has(im)) continue;
      const d = Math.abs(im.idx - e.idx);
      if (d < bestDist) { bestDist = d; best = im; }
    }
    if (best && bestDist <= 6) { e.image = best.img; usedImg.add(best); }
  }

  return {
    catEntries,
    images: [...new Set(imagesInOrder)],
    unusedImages: imgNodes.filter((n) => !usedImg.has(n)).map((n) => n.img),
  };
}

// Join directory varieties to catalog entries in phases (exact name -> anchor ->
// guarded fuzzy), because the source reuses anchor ids AND names vary slightly.
function joinCatalog(directory, catEntries) {
  const used = new Set();
  const keysOf = (o) => [normKey(o.name), ...(o.synonyms || []).map(normKey)].filter(Boolean);

  const byKey = new Map();
  for (const e of catEntries)
    for (const k of keysOf(e)) (byKey.get(k) || byKey.set(k, []).get(k)).push(e);
  const byAnchor = new Map();
  for (const e of catEntries)
    (byAnchor.get(e.anchor) || byAnchor.set(e.anchor, []).get(e.anchor)).push(e);

  const assign = (v, e) => { used.add(e); v._entry = e; };

  // Phase 1: exact normalized name/synonym match
  for (const v of directory) {
    if (v._entry) continue;
    for (const k of keysOf(v)) {
      const cand = (byKey.get(k) || []).find((e) => !used.has(e));
      if (cand) { assign(v, cand); break; }
    }
  }
  // Phase 2: same anchor id, still unused
  for (const v of directory) {
    if (v._entry) continue;
    const cand = (byAnchor.get(v.anchor) || []).find((e) => !used.has(e));
    if (cand) assign(v, cand);
  }
  // Phase 2b: explicit aliases (word-order / strain naming differences)
  const ALIASES = {
    'cow-horn-purple-fleshed': 'purplefleshedcowhorn',
    'johnny-gunter-yellow': 'johnnygunterstrain2',
  };
  for (const v of directory) {
    if (v._entry) continue;
    const target = ALIASES[v.slug];
    if (!target) continue;
    const cand = (byKey.get(target) || []).find((e) => !used.has(e));
    if (cand) assign(v, cand);
  }
  // Phase 3: guarded prefix/fuzzy among leftovers
  for (const v of directory) {
    if (v._entry) continue;
    const vkeys = keysOf(v);
    let best = null, bestScore = 0;
    for (const e of catEntries) {
      if (used.has(e)) continue;
      let s = 0;
      for (const a of vkeys) for (const b of keysOf(e)) {
        if (a === b) s = Math.max(s, 100);
        else if ((a.startsWith(b) || b.startsWith(a)) && Math.min(a.length, b.length) >= 5)
          s = Math.max(s, 85);
      }
      if (s > bestScore) { bestScore = s; best = e; }
    }
    if (best && bestScore >= 85) assign(v, best);
  }
}

// ---------- 4. TPS article ----------
function parseTPS() {
  const $ = cheerio.load(read('Potato_starting_from_seed.htm'));
  // The page's main <ul> lists cultivars reported to set true seed (TPS) in SE
  // Wisconsin. Later <ul>s are seed-starting logs — exclude those by content.
  const seedSetters = [];
  $('ul > li').each((_, li) => {
    // skip nested list items (starting-report sub-bullets)
    if ($(li).parents('li').length) return;
    const t = clean($(li).text());
    if (!t || t.length > 55) return;
    if (/start|email|live|member|visit|please/i.test(t)) return;
    // strip parenthetical notes like "(Best Seed Producer)" / "(PI 607501)"
    const name = clean(t.replace(/\s*\(.*\)\s*$/, ''));
    // exclude seed-starting log items (e.g. "Blue Victor TPS 09") — test clean name
    if (!name || /TPS|\d\d|^\d/.test(name)) return;
    seedSetters.push(name);
  });
  return { seedSetters: [...new Set(seedSetters)] };
}

// ---------- run ----------
const directory = parseDirectory();
const catalog = parseCatalog();

// Join each directory variety to its catalog entry BY NAME (anchors are reused).
joinCatalog(directory, catalog.catEntries);
for (const v of directory) {
  const e = v._entry;
  if (e) {
    delete v._entry;
    // catalog name is fuller/cleaner; keep directory attributes
    if (e.name) v.name = e.name;
    v.synonyms = [...new Set([...v.synonyms, ...e.synonyms])];
    v.description = e.description || null;
    v.source = e.source || null;
    v.grower = e.grower || null;
    v.kitchenNotes = e.kitchenNotes || null;
    v.imageOrig = e.image || null;          // original src (for download URL)
    v.image = sanitizeImg(e.image) || null; // safe local filename (for the site)
  } else {
    v.description = null; v.source = null; v.grower = null;
    v.kitchenNotes = null; v.imageOrig = null; v.image = null;
  }
  v.slug = slugify(v.name);
  v.synonyms = v.synonyms.filter((s) => s && s.toLowerCase() !== v.name.toLowerCase());
}

// de-dupe by slug (guard against genuinely identical names)
const bySlug = new Map();
for (const v of directory) {
  if (!bySlug.has(v.slug)) bySlug.set(v.slug, v);
  else {
    const ex = bySlug.get(v.slug);
    ex.synonyms = [...new Set([...ex.synonyms, ...v.synonyms])];
    if (!ex.description && v.description)
      Object.assign(ex, { description: v.description, source: v.source, grower: v.grower, image: ex.image || v.image });
  }
}
const varieties = [...bySlug.values()];

const unusedImages = catalog.unusedImages.filter((img) => !varieties.some((v) => v.image === img));
const tps = parseTPS();

varieties.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

writeFileSync(out('varieties.json'), JSON.stringify(varieties, null, 2));
writeFileSync(out('tps.json'), JSON.stringify(tps, null, 2));
writeFileSync(
  out('images-manifest.json'),
  JSON.stringify({ all: catalog.images, unused: unusedImages }, null, 2)
);

// ---------- report ----------
const withImg = varieties.filter((v) => v.image).length;
const withDesc = varieties.filter((v) => v.description).length;
console.log(`varieties:        ${varieties.length}`);
console.log(`  with catalog:   ${withDesc}`);
console.log(`  with image:     ${withImg}`);
console.log(`  colors:         ${['white','yellow','red','blue'].map(c=>c+'='+varieties.filter(v=>v.color===c).length).join('  ')}`);
console.log(`images total:     ${catalog.images.length}   unlinked: ${unusedImages.length}`);
console.log(`seed-setters:     ${tps.seedSetters.length}`);
console.log(`\nsample:`);
for (const v of varieties.slice(0, 3)) console.log('  -', v.name, '->', v.image, '|', (v.description||'').slice(0,50).replace(/\n/g,' '));
