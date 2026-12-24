/**
 * Results of this turn on a target's card (phase E5; split from
 * EncounterAttacks.tsx): DM roles adjust them (Half, No effect, Undo).
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { AttackOutcome } from '../../lib/encounters/events';
import type { AttackRecord } from '../../lib/encounters/state';
import { resultText } from './resultText';
import '../../styles/fight.css';

interface ResultChipsProps {
  dictionary: TranslationDictionary;
  records: readonly AttackRecord[];
  isDm: boolean;
  /** Results a pause made final: DM roles can no longer change them */
  settled?: (record: AttackRecord) => boolean;
  busy: boolean;
  name: (pid: string) => string;
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
}

export default function ResultChips({ dictionary, records, isDm, settled, busy, name, onResolve }: ResultChipsProps) {
  const t = dictionary.encounters.attack;
  if (records.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t.results}>
      {records.map((record) => {
        const failedSave = record.kind === 'save' && record.save?.total !== null && record.save !== undefined && record.save.total! < record.save.dc;
        const tone = record.outcome === 'void' || record.outcome === 'miss' || record.outcome === 'none' ? 'border-line-subtle text-fg-muted' : record.heals ? 'border-success-line text-success' : record.outcome === 'pending' ? 'border-line text-fg-secondary' : 'border-danger-line text-danger';
        const adjustable = isDm && record.outcome !== 'pending' && record.outcome !== 'void' && !settled?.(record);
        return (
          <li key={`${record.seq}:${record.target}`} className={`flex flex-wrap items-center gap-1 rounded-full border bg-surface px-2.5 py-0.5 text-2xs ${tone}`}>
            <span title={`${name(record.pid)}: ${record.name}`}>
              <span className="text-fg-muted">{record.name}</span> {resultText(record, dictionary)}
            </span>
            {adjustable && !record.heals && record.damage > 0 && (record.outcome === 'hit' || failedSave) && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'half')}>
                {t.outcomes.half}
              </button>
            )}
            {adjustable && !record.heals && record.applied > 0 && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'none')}>
                {t.outcomes.none}
              </button>
            )}
            {adjustable && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'void')}>
                {t.undo}
              </button>
            )}
            {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
              <>
                <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'hit')}>
                  {t.applyEffect}
                </button>
                <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'none')}>
                  {t.outcomes.none}
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
