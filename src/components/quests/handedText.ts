/** Says after a quest ended which of its items were missing (plan 20261221_plan_next_stage/07, phase 3b); null when all left */
import type { HandedOver } from '../../lib/quests/questItems';
import { formatMessage } from '../../lib/ui/format';

export function handedText(handed: readonly HandedOver[], nameOf: (ref: string) => string, texts: { someMissing: string; allMissing: string; pieces: string }, lang: string): string | null {
  const list = (count: 'given' | 'missing') =>
    new Intl.ListFormat(lang, { type: 'conjunction' }).format(handed.flatMap((item) => (item[count] > 0 ? formatMessage(texts.pieces, { count: item[count], item: nameOf(item.ref) }) : [])));
  const missing = list('missing');
  if (!missing) return null;
  const given = list('given');
  return given ? formatMessage(texts.someMissing, { given, missing }) : formatMessage(texts.allMissing, { missing });
}
