// @ts-check
/**
 * Tables inside class and subclass feature descriptions, keyed by
 * "<class or subclass slug>/<feature key>". Each language lists one entry
 * per non-body block of the feature section, in PDF order; `null` skips a
 * block (parts of the class table or sidebars that the PDF places there).
 *
 * - `table`: a numeric table rebuilt by scripts/srd/lib/tables.mjs (column
 *   starts as in the pdftohtml output).
 * - `spells`: a subclass spell table (scripts/srd/lib/spelltable.mjs) with its
 *   header cells; the spells also become a `prepared-spells` grant.
 *   With `options`, each table is one option (the land types of the Circle
 *   of the Land), keyed by its English title.
 */

/** @typedef {import('../lib/tables.mjs').TableConfig} TableConfig */
/**
 * @typedef {{ table: TableConfig } | { spells: string[] } | null} BlockConfig
 * @typedef {{ en: BlockConfig[], de: BlockConfig[], options?: Record<string, string> }} FeatureTables
 */

/** @type {Record<string, FeatureTables>} */
export const FEATURE_TABLES = {
  'druid/wild-shape': {
    en: [{ table: { title: true, header: 2, columns: [480, 560, 640, 730] } }],
    de: [{ table: { title: true, header: 2, columns: [480, 560, 640, 730] } }],
  },
  'sorcerer/font-of-magic': {
    en: [{ table: { title: true, header: 2, columns: [110, 210, 325] } }],
    de: [{ table: { title: true, header: 2, columns: [105, 205, 325] } }],
  },
  'circle-of-the-land/natures-ward': {
    en: [{ table: { title: true, columns: [470, 550, 645, 725], parts: [[0, 2], [2, 4]] } }],
    de: [{ table: { title: true, columns: [470, 550, 645, 725], parts: [[0, 2], [2, 4]] } }],
  },
  'life-domain/life-domain-spells': {
    en: [{ spells: ['Cleric Level', 'Prepared Spells'] }],
    de: [{ spells: ['Klerikerstufe', 'Vorbereitete Zauber'] }],
  },
  'circle-of-the-land/circle-of-the-land-spells': {
    en: [{ spells: ['Druid Level', 'Circle Spells'] }],
    de: [{ spells: ['Druidenstufe', 'Zauber des Zirkels'] }],
    options: { 'Arid Land': 'arid', 'Polar Land': 'polar', 'Temperate Land': 'temperate', 'Tropical Land': 'tropical' },
  },
  'oath-of-devotion/oath-of-devotion-spells': {
    en: [{ spells: ['Paladin Level', 'Spells'] }],
    de: [{ spells: ['Paladinstufe', 'Zauber'] }],
  },
  'draconic-sorcery/draconic-spells': {
    en: [{ spells: ['Sorcerer Level', 'Spells'] }],
    de: [{ spells: ['Zaubererstufe', 'Zauber'] }],
  },
  'fiend-patron/fiend-spells': {
    en: [{ spells: ['Warlock Level', 'Spells'] }],
    de: [{ spells: ['Hexenmeisterstufe', 'Zauber'] }],
  },
};

/**
 * Spell names in feature tables that differ from the spell's heading. The
 * table keeps its text; the alias only resolves the slug.
 * - German: the Circle of the Land table names *Spinnennetz* "Netz", the
 *   Draconic Spells table names *Flug* "Fliegen".
 * @type {Record<'en' | 'de', Record<string, string>>}
 */
export const SPELL_ALIASES = {
  en: {},
  de: { Netz: 'web', Fliegen: 'fly' },
};
