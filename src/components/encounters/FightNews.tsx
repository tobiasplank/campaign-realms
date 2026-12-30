/**
 * The newest actions of a running fight as short lines (redesign, stage 7):
 * who did what to whom and what came of it. The whole log with dice, filters
 * and corrections opens beside it (FightLog.tsx).
 */
import { useMemo } from 'react';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { fightLog, type LogAction } from '../../lib/encounters/fightLog';
import type { AttackRecord } from '../../lib/encounters/state';
import type { Fight } from './fightActions';
import { meant, resultText } from './resultText';
import { later } from '../base/Later';
import '../../styles/fight.css';

const ChaseLogLine = later(() => import('./ChaseLogLine'));

/** What the log of a pursuit words itself */
const told = (action: LogAction) => !!(action.chase || action.grab || action.tear);
/** Lines beside the turn at most */
const NEWS_SIZE = 5;
const EVERYONE = { mine: () => true };

const toneOf = (record: AttackRecord) => (record.heals ? 'text-success' : record.outcome === 'hit' || record.outcome === 'half' ? 'text-danger' : 'text-fg-secondary');

export default function FightNews({ fight: { dictionary, lang, state, you, nameOf, say } }: { fight: Fight }) {
  const texts = dictionary.encounters.attack.log;
  const turns = useMemo(() => fightLog(state, 'all', EVERYONE, NEWS_SIZE), [state]);
  const called = (pid: string) => (you.has(pid) ? texts.you : nameOf(pid));
  const lines = turns.flatMap((turn) => turn.actions).filter((action) => (action.pid || action.chase) && (told(action) || action.act || action.roll || action.records.length > 0)).slice(0, NEWS_SIZE);
  return (
    <ol className="realm-surface realm-list-rule realm-fight-news" aria-live="polite">
      {lines.map((action) => (
        <li key={`${action.kind}:${action.seq}:${action.pid}`}>
          <span className="min-w-0 flex-1">
            {/* The reader's own lines of a pursuit are whole sentences */}
            {action.pid && !(told(action) && you.has(action.pid)) && <b className="block text-xs">{called(action.pid)}</b>}
            {told(action) && (
              <span className="block text-2xs">
                <ChaseLogLine action={action} dictionary={dictionary} lang={lang} say={say} />
              </span>
            )}
            <span className="text-2xs text-fg-secondary">
              {action.records.length > 0
                ? say(meant(action) ? texts.lineFor : texts.line, { targets: action.records.map((record) => record.target) }, { action: action.name })
                : action.act
                  ? dictionary.characters.sheet.actions[action.act.action].name
                  : action.name}
            </span>
            {action.roll && <b className="block text-2xs">{action.roll.total}</b>}
            {action.records.map((record) => (
              <span key={record.target} className="block text-2xs text-fg-secondary">
                {action.records.length > 1 && `${called(record.target)}: `}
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
