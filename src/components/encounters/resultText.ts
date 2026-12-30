/**
 * Short result texts of encounter actions (G4): shared by the result cards
 * (`ActionResult`), the target cards' chips and the attack log, so neither
 * imports the other.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { LogAction } from '../../lib/encounters/fightLog';
import type { AttackRecord } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';

/** Whether an action was for its targets, not against them: healing and the Help action */
export const meant = (action: Pick<LogAction, 'records' | 'act'>): boolean => (action.act ? action.act.action === 'help' : action.records.length > 0 && action.records.every((record) => record.heals));

/** Short result of a record for the target card: "Hit 7", "Miss", "Save failed, 12", "Healed 6" */
export function resultText(record: AttackRecord, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.attack;
  if (record.outcome === 'void') return t.result.void;
  if (record.kind === 'effect') {
    if (record.outcome === 'pending') return t.result.pending;
    if (record.heals) return formatMessage(t.result.healed, { amount: record.applied });
    return record.damage > 0 ? formatMessage(t.result.damage, { amount: record.applied }) : formatMessage(t.result.affected, { name: record.name });
  }
  if (record.kind === 'save') {
    if (record.save?.total === null && record.outcome === 'pending') return t.result.saveOwed;
    const failed = record.save && record.save.total !== null ? record.save.total < record.save.dc : record.outcome === 'hit';
    const head = failed ? t.result.saveFailed : t.result.saveMade;
    return record.applied > 0 ? formatMessage(t.result.withAmount, { head, amount: record.applied }) : head;
  }
  if (record.outcome === 'pending') return t.result.pending;
  if (record.outcome === 'miss') return t.outcomes.miss;
  if (record.outcome === 'none') return t.outcomes.none;
  if (record.later) return t.damageLater.open;
  // A hit without damage (an Unarmed Strike of 0) says only that it hit
  if (record.damage === 0 && record.applied === 0) return record.critical ? t.card.critical : t.outcomes.hit;
  return formatMessage(record.critical ? t.result.critical : t.result.hit, { amount: record.applied });
}
