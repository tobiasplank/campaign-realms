// @ts-check
/**
 * Checks the generated SRD content in src/data/srd/5.2.1/ before it is
 * seeded (pnpm srd:check):
 *
 * - every row: slug format, unique slugs per table, name and description as
 *   localized text with English (database rule) and German names
 * - `data` against the shared schema (src/lib/srd/schema.ts) with English and
 *   German required for every text inside `data`
 * - table columns: feat category, item category
 * - references between entries (items in starting equipment, background
 *   feats and feat variants, ammunition, pack contents)
 *
 * - spells: the `level` and `school` columns match `data`
 * - monsters: the `challenge_rating` column matches `data`
 * - subclasses: feature levels are subclass levels of their class
 */
import { readFileSync } from 'node:fs';
import { FEAT_CATEGORIES, ITEM_CATEGORIES, isSlug, parseSrdLocalizedText } from '../../src/lib/srd/content.ts';
import { referencedSlugs, validateContentData } from '../../src/lib/srd/schema.ts';

/** @typedef {import('../../src/lib/srd/content.ts').ContentKind} ContentKind */

/** Table file -> content kind */
export const TABLES = /** @type {const} */ ({
  classes: 'class',
  subclasses: 'subclass',
  species: 'species',
  backgrounds: 'background',
  feats: 'feat',
  items: 'item',
  languages: 'language',
  spells: 'spell',
  monsters: 'monster',
});

/** @param {string} table */
export function loadTable(table) {
  const url = new URL(`../../src/data/srd/5.2.1/${table}.json`, import.meta.url);
  return /** @type {Record<string, any>[]} */ (JSON.parse(readFileSync(url, 'utf8')));
}

/**
 * Runs all checks; returns problems and pending references.
 */
export function checkAll() {
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<ContentKind, Set<string>>} */
  const slugs = new Map();
  /** @type {Map<string, Record<string, any>[]>} */
  const rowsByTable = new Map();

  for (const [table, kind] of Object.entries(TABLES)) {
    const rows = loadTable(table);
    rowsByTable.set(table, rows);
    const seen = new Set();
    for (const row of rows) {
      const at = `${table}/${row.slug}`;
      if (!isSlug(row.slug)) problems.push(`${at}: invalid slug`);
      if (seen.has(row.slug)) problems.push(`${at}: duplicate slug`);
      seen.add(row.slug);
      const name = parseSrdLocalizedText(row.name);
      if (!name || !name.de?.trim() || !name.en.trim()) problems.push(`${at}: name needs English and German`);
      const description = parseSrdLocalizedText(row.description);
      if (!description || typeof description.de !== 'string') problems.push(`${at}: description needs en and de`);
      else if (!description.en.trim() !== !description.de.trim()) problems.push(`${at}: description only in one language`);
      if (kind === 'feat' && !FEAT_CATEGORIES.includes(row.category)) problems.push(`${at}: invalid category`);
      if (kind === 'item' && !ITEM_CATEGORIES.includes(row.category)) problems.push(`${at}: invalid category`);
      if (kind === 'spell' && (row.level !== row.data?.level || row.school !== row.data?.school)) {
        problems.push(`${at}: level or school column differs from data`);
      }
      if (kind === 'monster' && row.challenge_rating !== row.data?.challengeRating) problems.push(`${at}: challenge_rating column differs from data`);
      for (const problem of validateContentData(kind, row.data, ['en', 'de'])) problems.push(`${at}: ${problem}`);
    }
    slugs.set(kind, seen);
  }

  /** @type {Map<string, Set<string>>} */
  const pending = new Map();
  for (const [table, kind] of Object.entries(TABLES)) {
    for (const row of rowsByTable.get(table) ?? []) {
      for (const [refKind, slug] of referencedSlugs(kind, row.data)) {
        if (slugs.get(refKind)?.has(slug)) continue;
        if (!slugs.has(refKind)) {
          if (!pending.has(refKind)) pending.set(refKind, new Set());
          pending.get(refKind)?.add(slug);
          continue;
        }
        problems.push(`${table}/${row.slug}: unknown ${refKind} ${slug}`);
      }
    }
  }

  // Background feats must be origin feats; variants must exist on the feat
  const feats = new Map((rowsByTable.get('feats') ?? []).map((f) => [f.slug, f]));
  for (const background of rowsByTable.get('backgrounds') ?? []) {
    const { feat, variant } = background.data.feat ?? {};
    const target = feats.get(feat);
    if (!target) continue;
    if (target.category !== 'origin') problems.push(`backgrounds/${background.slug}: ${feat} is not an origin feat`);
    const variants = (target.data.variants ?? []).map((/** @type {{ key: string }} */ v) => v.key);
    if (variant !== undefined && !variants.includes(variant)) {
      problems.push(`backgrounds/${background.slug}: ${feat} has no variant ${variant}`);
    }
    if (variant === undefined && variants.length) problems.push(`backgrounds/${background.slug}: ${feat} needs a variant`);
  }

  // Replacements on a level up name slots the class has
  for (const cls of rowsByTable.get('classes') ?? []) {
    const lists = new Set((cls.data.optionLists ?? []).map((/** @type {{ key: string }} */ l) => l.key));
    const features = new Set(cls.data.features.map((/** @type {{ key: string }} */ f) => f.key));
    for (const { slot } of cls.data.levelUpSwaps ?? []) {
      const [kind, key] = slot.split('.');
      const known =
        ((kind === 'cantrips' || kind === 'spells') && slot === kind && cls.data.spellcasting) ||
        (kind === 'options' && lists.has(key)) ||
        (kind === 'feature' && features.has(key));
      if (!known) problems.push(`classes/${cls.slug}: level up swap ${slot} names no slot of the class`);
    }
  }
  // Replacements after a Long Rest name slots the class or subclass has
  for (const cls of rowsByTable.get('classes') ?? []) {
    const features = new Set(cls.data.features.map((/** @type {{ key: string }} */ f) => f.key));
    for (const { slot } of cls.data.restSwaps ?? []) {
      const [kind, key] = slot.split('.');
      const known = ((kind === 'cantrips' || kind === 'spells') && slot === kind && cls.data.spellcasting) || (kind === 'feature' && features.has(key));
      if (!known) problems.push(`classes/${cls.slug}: rest swap ${slot} names no slot of the class`);
    }
  }
  for (const subclass of rowsByTable.get('subclasses') ?? []) {
    const features = new Set(subclass.data.features.map((/** @type {{ key: string }} */ f) => f.key));
    for (const { slot } of subclass.data.restSwaps ?? []) {
      const [kind, key] = slot.split('.');
      if (kind !== 'feature' || !features.has(key)) problems.push(`subclasses/${subclass.slug}: rest swap ${slot} names no subclass feature`);
    }
  }
  for (const feat of rowsByTable.get('feats') ?? []) {
    const keys = new Set((feat.data.grants ?? []).filter((/** @type {{ type: string }} */ g) => g.type === 'choice').map((/** @type {{ key: string }} */ g) => g.key));
    for (const { slot } of feat.data.levelUpSwaps ?? []) {
      if (!keys.has(slot)) problems.push(`feats/${feat.slug}: level up swap ${slot} names no choice of the feat`);
    }
  }

  // Subclass features at the class's subclass levels, starting with the first
  const classes = new Map((rowsByTable.get('classes') ?? []).map((c) => [c.slug, c]));
  for (const subclass of rowsByTable.get('subclasses') ?? []) {
    const cls = classes.get(subclass.data.class);
    if (!cls) continue;
    const levels = [...new Set(subclass.data.features.map((/** @type {{ level: number }} */ f) => f.level))];
    const allowed = cls.data.subclassFeatureLevels ?? [];
    if (!levels.includes(cls.data.subclassLevel)) problems.push(`subclasses/${subclass.slug}: no feature at level ${cls.data.subclassLevel}`);
    for (const level of levels) {
      if (!allowed.includes(level)) problems.push(`subclasses/${subclass.slug}: level ${level} is no subclass level of ${cls.slug}`);
    }
  }

  // Item groups used by choices must contain at least one item
  const groups = new Set((rowsByTable.get('items') ?? []).flatMap((item) => item.data.groups ?? []));
  for (const table of ['classes', 'backgrounds']) {
    for (const row of rowsByTable.get(table) ?? []) {
      const used = [
        ...(row.data.tools?.choices ?? []).flatMap((/** @type {{ groups: string[] }} */ c) => c.groups),
        ...(row.data.startingEquipment ?? []).flatMap((/** @type {{ items: { groups?: string[] }[] }} */ o) =>
          o.items.flatMap((e) => e.groups ?? []),
        ),
        ...(row.data.spellcasting?.focus ? [row.data.spellcasting.focus] : []),
      ];
      for (const group of used) if (!groups.has(group)) problems.push(`${table}/${row.slug}: no item in group ${group}`);
    }
  }

  // Magic items (plan 20261217_plan_srd_magic_items.md, M2): their spells, bases and fuels exist
  const slugsOf = (/** @type {string} */ table) => new Set((rowsByTable.get(table) ?? []).map((row) => row.slug));
  const spellSlugs = slugsOf('spells');
  const itemSlugs = slugsOf('items');
  for (const item of rowsByTable.get('items') ?? []) {
    for (const entry of item.data.spells ?? []) if (!spellSlugs.has(entry.spell)) problems.push(`items/${item.slug}: unknown spell ${entry.spell}`);
    if (item.data.base && !itemSlugs.has(item.data.base)) problems.push(`items/${item.slug}: unknown base ${item.data.base}`);
    if (item.data.spells?.some((/** @type {{ atWill?: boolean }} */ entry) => !entry.atWill) && !item.data.charges) problems.push(`items/${item.slug}: spells for charges without charges`);
  }

  return { problems, pending, counts: Object.fromEntries([...rowsByTable].map(([table, rows]) => [table, rows.length])) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { problems, pending, counts } = checkAll();
  console.log('SRD 5.2.1 content:', Object.entries(counts).map(([table, n]) => `${table} ${n}`).join(', '));
  for (const [kind, list] of pending) {
    console.log(`Pending ${kind} references (imported later): ${[...list].sort().join(', ')}`);
  }
  if (problems.length) {
    console.error(`${problems.length} problem(s):`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log('All checks passed.');
}
