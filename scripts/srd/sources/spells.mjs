// @ts-check
/**
 * Hand-checked corrections and table layouts for the spell import
 * (scripts/srd/lib/spells.mjs, scripts/srd/lib/tables.mjs).
 */

/** @typedef {import('../lib/tables.mjs').TableConfig} TableConfig */

/**
 * Headings that arrive wrong from the PDFs.
 * - "Acid Splash" is set in small caps in the English PDF and arrives garbled.
 * - The German PDF prints "Leicht" as the heading of the cantrip *Light*;
 *   every reference to the spell in the German text says *Licht*.
 */
export const HEADING_FIXES = {
  en: { 'A S cid plASh': 'Acid Splash' },
  de: { Leicht: 'Licht' },
};

/**
 * Pairs the automatic matching can't settle (English name -> German name).
 * Hypnotic Pattern lists the components "S, M" in English and "V, G, M" in
 * German, so it lands in a different group.
 */
export const SPELL_MATCHES = {
  'Hypnotic Pattern': 'Hypnotisches Muster',
};

/**
 * Table layouts per spell (English name), per language, one entry per table
 * block in PDF order. Column starts are x positions in the pdftohtml output.
 * @type {Record<string, { en: TableConfig[], de: TableConfig[] }>}
 */
export const SPELL_TABLES = {
  Augury: {
    en: [{ title: true, columns: [476, 584] }],
    de: [{ title: true, columns: [100, 228] }],
  },
  Confusion: {
    en: [{ columns: [478, 519] }],
    de: [{ columns: [474, 519] }],
  },
  'Control Weather': {
    en: [
      { title: true, columns: [478, 520] },
      { title: true, columns: [470, 520, 645, 695], parts: [[0, 2], [2, 4]] },
    ],
    de: [
      { title: true, columns: [95, 150] },
      { title: true, columns: [95, 150, 269, 325], parts: [[0, 2], [2, 4]] },
    ],
  },
  Creation: {
    en: [{ title: true, columns: [476, 638] }],
    de: [{ title: true, columns: [100, 262] }],
  },
  'Divine Word': {
    en: [{ title: true, columns: [476, 551], split: { 'Hit Points Effect': ['Hit Points', 'Effect'] } }],
    de: [{ title: true, header: 2, columns: [473, 530] }],
  },
  'Prismatic Spray': {
    en: [{ title: true, columns: [477, 510] }, { continues: true, columns: [101, 134] }],
    de: [{ title: true, columns: [472, 508] }],
  },
  'Prismatic Wall': {
    en: [{ title: true, columns: [479, 532] }],
    de: [
      { title: true, header: 2, columns: [98, 154] },
      { continues: true, header: 2, columns: [474, 530] },
    ],
  },
  Reincarnate: {
    en: [{ columns: [110, 159, 294, 343] }],
    de: [{ columns: [476, 523, 659, 705] }],
  },
  Scrying: {
    en: [{ columns: [100, 344] }],
    de: [{ header: 2, columns: [100, 341] }],
  },
  Teleport: {
    en: [{ title: true, header: 2, columns: [100, 216, 274, 332, 387] }],
    de: [{ title: true, header: 3, columns: [476, 596, 654, 705, 762], split: { 'oder Beschreibung': ['oder Beschreibung'] } }],
  },
};
