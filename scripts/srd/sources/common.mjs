// @ts-check
/**
 * Helpers for the hand-authored SRD sources. The sources hold slugs, names in
 * English and German, the headings used to find descriptions in the PDFs, and
 * mechanics that the PDF tables state but that cannot be parsed reliably.
 */

/** @typedef {{ en: string, de: string }} Text */

/**
 * @param {string} en
 * @param {string} de
 * @returns {Text}
 */
export const t = (en, de) => ({ en, de });

/** Prices in copper pieces */
export const gp = (/** @type {number} */ n) => Math.round(n * 100);
export const sp = (/** @type {number} */ n) => Math.round(n * 10);
export const cp = (/** @type {number} */ n) => n;

/** Proficiency bonus by level */
export const proficiencyBonus = (/** @type {number} */ level) => 2 + Math.floor((level - 1) / 4);

/** @param {string} name */
export const slugify = (name) =>
  name
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
