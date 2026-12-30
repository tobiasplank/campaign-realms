/**
 * The newest actions of a running fight as short lines (redesign, stage 7):
 * who did what to whom and what came of it. The whole log with dice, filters
 * and corrections opens beside it (FightLog.tsx).
 */
import { useMemo } from 'react';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { fightLog } from '../../lib/encounters/fightLog';
import type { AttackRecord } from '../../lib/encounters/state';
import type { Fight } from './fightActions';
import { resultText } from './resultText';
import '../../styles/fight.css';

/** Lines beside the turn at most */
const NEWS_SIZE = 5;
const EVERYONE = { mine: () => true };

const toneOf = (record: AttackRecord) => (record.heals ? 'text-success' : record.outcome === 'hit' || record.outcome === 'half' ? 'text-danger' : 'text-fg-secondary');

export default function FightNews({ fight: { dictionary, state, you, nameOf, say } }: { fight: Fight }) {
  const texts = dictionary.encounters.attack.log;
  const turns = useMemo(() => fightLog(state, 'all', EVERYONE, NEWS_SIZE), [state]);
  const called = (pid: string) => (you.has(pid) ? texts.you : nameOf(pid));
  const lines = turns.flatMap((turn) => turn.actions).filter((action) => action.pid && (action.act || action.roll || action.records.length > 0)).slice(0, NEWS_SIZE);
  return (
    <ol className="realm-surface realm-list-rule realm-fight-news" aria-live="polite">
      {lines.map((action) => (
        <li key={`${action.kind}:${action.seq}`}>
          <span className="min-w-0 flex-1">
            <b className="block text-xs">{action.pid ? called(action.pid) : ''}</b>
            <span className="text-2xs text-fg-secondary">
              {action.records.length > 0
                ? say(texts.line, { targets: action.records.map((record) => record.target) }, { action: action.name })
                : action.act
                  ? dictionary.characters.sheet.actions[action.act.action].name
                  : action.name}
            </span>
            {action.roll && <b className="block text-2xs">{action.roll.total}</b>}
            {action.records.map((record) => (
              <span key={record.target} className="block text-2xs text-fg-secondary">
                {record.kind === 'attack' && `${record.total}, `}
                <b className={toneOf(record)}>{resultText(record, dictionary)}</b>
              </span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}
