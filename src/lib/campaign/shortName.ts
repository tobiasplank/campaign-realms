/**
 * What a character is called where a whole name has no room: the bar of the
 * phone (redesign, stage 5, MenuNames.tsx). Pure.
 */

/** Whole names up to this length fit */
const FITS = 9;
/** Words that name nobody alone */
const ARTICLES = new Set(['der', 'die', 'das', 'the', 'el', 'la', 'le', 'il', 'de', 'von', 'van']);

export function shortName(name: string): string {
  const whole = name.trim();
  const [first] = whole.split(/\s+/);
  return whole.length <= FITS || first.length < 2 || ARTICLES.has(first.toLowerCase()) ? whole : first;
}
