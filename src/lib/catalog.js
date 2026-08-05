import varieties from '../data/varieties.json';
import tps from '../data/tps.json';

// slugify identical to the extractor, for cross-linking seed-setter names
export function slugify(s) {
  return (s ?? '')
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’.()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const COLORS = {
  white: { label: 'White', note: 'white flesh' },
  yellow: { label: 'Yellow', note: 'yellow flesh' },
  red: { label: 'Red / Pink', note: 'red or pink skin/flesh' },
  blue: { label: 'Blue / Black', note: 'blue or black skin/flesh' },
};

export const SEASON_LABEL = {
  'exceptionally-early': 'Exceptionally early',
  early: 'Early',
  late: 'Late',
  'very-late': 'Very late',
};

export const HERITAGE_LABEL = (h) => {
  if (!h) return null;
  if (/^LR$/i.test(h)) return 'Landrace';
  if (/^\d{3,4}$/.test(h)) return `Introduced ${h}`;
  if (/^pre/i.test(h)) return `Pre-${h.replace(/^pre/i, '')}`;
  return h;
};

// seed-setters, matched to catalog slugs where possible
const seedSlugSet = new Set(tps.seedSetters.map(slugify));
const varietySlugs = new Set(varieties.map((v) => v.slug));
export function isSeedSetter(v) {
  return seedSlugSet.has(v.slug) || tps.seedSetters.some((n) => slugify(n) === v.slug);
}

export const ALL_VARIETIES = [...varieties].sort((a, b) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
);

export const SEED_SETTERS = tps.seedSetters.map((name) => ({
  name,
  slug: slugify(name),
  inCatalog: varietySlugs.has(slugify(name)),
}));

export const STATS = {
  total: ALL_VARIETIES.length,
  byColor: Object.fromEntries(
    Object.keys(COLORS).map((c) => [c, ALL_VARIETIES.filter((v) => v.color === c).length])
  ),
  heritage: ALL_VARIETIES.filter((v) => v.heritage).length,
  landrace: ALL_VARIETIES.filter((v) => /^LR$/i.test(v.heritage || '')).length,
  withPhoto: ALL_VARIETIES.filter((v) => v.image).length,
  seedSetters: tps.seedSetters.length,
};
