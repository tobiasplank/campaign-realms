/**
 * Labels of flattened content fields (src/lib/campaignContent/diff.ts):
 * known field names come from the dictionary, list elements keep their
 * key, languages show their name.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/content';
import '../../i18n/parts/library';
import type { FieldPath } from '../../lib/campaignContent/diff';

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
