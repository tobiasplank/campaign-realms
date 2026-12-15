/**
 * Sorting of names and labels in the app's language (audit WP-19, F-A6-11):
 * umlauts and numbers sort as the chosen language expects, not as the
 * browser's own language would. Islands read the language from <html lang>,
 * which the layout sets from the user's choice.
 */
const collators = new Map<string, Intl.Collator>();

function collator(lang?: string): Intl.Collator {
  const key = lang ?? (typeof document === 'undefined' ? '' : document.documentElement.lang);
  let found = collators.get(key);
  if (!found) {
    found = new Intl.Collator(key || undefined, { sensitivity: 'base', numeric: true });
    collators.set(key, found);
  }
  return found;
}

/** Compares two labels for `sort`; pass `lang` where the caller knows it */
export function compareLabels(a: string, b: string, lang?: string): number {
  return collator(lang).compare(a, b);
}
