/**
 * Tells DM roles that a combatant concentrates again because the damage
 * that ended it was taken back (plan 20261215_plan_session_one_feedback.md,
 * S4). What the spell's end changed by hand can't be derived, so the notice
 * lists the conditions switched since then, each switched back with one
 * click. "Done" hides the notice in this browser.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { formatMessage } from '../../lib/ui/format';
import type { ConditionMark, EncounterState } from '../../lib/encounters/state';
import type { ToggleCondition } from '../../lib/play/conditions';

interface ConcentrationBackProps {
  state: EncounterState;
  busy: boolean;
  dictionary: TranslationDictionary;
  onCondition: (pid: string, condition: ToggleCondition, on: boolean) => void;
}

export default function ConcentrationBack({ state, busy, dictionary, onCondition }: ConcentrationBackProps) {
  const t = dictionary.encounters.run.concBack;
  const names = dictionary.vocabulary.conditions;
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const back = state.combatants.flatMap((item) => (item.concBack && item.concentrating && !done.has(`${item.pid}:${item.concBack.at}`) ? [{ item, span: item.concBack }] : []));
  if (back.length === 0) return null;
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? '';
  // The latest switch of each condition since the end; one already switched back is left out
  const changedSince = (since: number, at: number): ConditionMark[] => {
    const latest = new Map<string, ConditionMark>();
    for (const mark of state.conditionMarks) if (mark.seq > since && mark.seq <= at) latest.set(`${mark.pid}:${mark.condition}`, mark);
    return [...latest.values()].filter((mark) => state.combatants.find((item) => item.pid === mark.pid)?.conditions.includes(mark.condition) === mark.on);
  };

  return (
    <>
      {back.map(({ item, span }) => {
        const changes = changedSince(span.since, span.at);
        return (
          <Alert key={`${item.pid}:${span.at}`} tone="warning">
            <span className="block">{formatMessage(t.text, { name: item.name })}</span>
            {changes.length > 0 && (
              <>
                <span className="mt-2 block font-semibold">{t.changed}</span>
                <span className="mt-1 flex flex-col gap-1">
                  {changes.map((mark) => (
                    <span key={`${mark.pid}:${mark.condition}`} className="flex flex-wrap items-center gap-2">
                      {formatMessage(mark.on ? t.conditionOn : t.conditionOff, { name: nameOf(mark.pid), condition: names[mark.condition] })}
                      <Button size="sm" variant="secondary" icon="undo" disabled={busy} onClick={() => onCondition(mark.pid, mark.condition, !mark.on)}>
                        {t.switchBack}
                      </Button>
                    </span>
                  ))}
                </span>
              </>
            )}
            <span className="mt-2 block">
              <Button size="sm" variant="ghost" onClick={() => setDone((previous) => new Set([...previous, `${item.pid}:${span.at}`]))}>
                {t.done}
              </Button>
            </span>
          </Alert>
        );
      })}
    </>
  );
}
