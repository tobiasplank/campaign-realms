/** What a paper is called by those who only see it from outside: its kind, and that it is sealed (plan 20261221_plan_next_stage/07, phase 3) */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/documents';
import type { PaperLook } from '../../../lib/campaign/paperLook';
import { formatMessage } from '../../../lib/ui/format';

export function paperName(look: PaperLook | null, dictionary: TranslationDictionary): string {
  const { kinds, trade } = dictionary.documents;
  if (!look) return trade.one;
  return look.sealed ? formatMessage(trade.sealedKind, { kind: kinds[look.kind] }) : kinds[look.kind];
}
