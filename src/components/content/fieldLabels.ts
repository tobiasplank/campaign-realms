/**
 * Labels of flattened content fields (src/lib/campaignContent/diff.ts):
 * known field names come from the dictionary, list elements keep their
 * key, languages show their name. Weights read with their unit.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/content';
import '../../i18n/parts/library';
import type { FieldPath, FieldValue } from '../../lib/campaignContent/diff';
import { formatMeasure } from '../../lib/ui/units';

export function fieldLabel(path: FieldPath, dictionary: TranslationDictionary): string {
  const fields = dictionary.contentFields as Partial<Record<string, string>>;
  const languages = dictionary.contentWizard.languages as Partial<Record<string, string>>;
  // `data` is implied for rules fields; names and descriptions stand on their own
  const segments = path[0] === 'data' && path.length > 1 ? path.slice(1) : path;
  const parts: string[] = [];
  segments.forEach((segment, index) => {
    const isLast = index === segments.length - 1;
    if (isLast && index > 0 && languages[segment]) {
      parts[parts.length - 1] = `${parts[parts.length - 1]} (${languages[segment]})`;
      return;
    }
    if (segment.startsWith('#')) parts.push(segment.slice(1));
    else if (/^\d+$/.test(segment)) parts.push(String(Number(segment) + 1));
    // "Only for" names classes where spells name their lists
    else parts.push(fields[`${segments[index - 1]}.${segment}`] ?? fields[segment] ?? segment);
  });
  return parts.join(' › ');
}

/** A stored weight (pounds) in the unit in force on the page; null for every other field */
export const weightText = (value: FieldValue | undefined, path: FieldPath, lang: string): string | null =>
  path.at(-1) === 'weight' && typeof value === 'number' ? formatMeasure(value, 'pound', lang) : null;
