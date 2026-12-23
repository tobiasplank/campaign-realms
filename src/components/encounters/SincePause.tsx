/**
 * Tells DM roles what changed while the fight was paused (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 4.3 and 4.4): hit points
 * and conditions as the owners' devices report them, who concentrated, and
 * characters that left, died or changed owners, which the DM removes or
 * keeps. "Done" hides the notice on this device.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import type { Locale } from '../../i18n';
import { groupChanges, hasLeft, sincePause } from '../../lib/encounters/pause';
import { lastPause, type Authority, type EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';

const SEEN_PREFIX = 'realm:pause-seen:';

/** The pause whose notice this device closed; 0 for none */
function seenPause(encounterId: string): number {
  try {
    return Number(window.localStorage.getItem(SEEN_PREFIX + encounterId)) || 0;
  } catch {
    return 0;
  }
}

interface SincePauseProps {
  encounterId: string;
  state: EncounterState;
  authority: Authority;
  busy: boolean;
  lang: Locale;
  dictionary: TranslationDictionary;
  onRemove: (pid: string) => void;
}

export default function SincePause({ encounterId, state, authority, busy, lang, dictionary, onRemove }: SincePauseProps) {
  const t = dictionary.encounters.pause.summary;
  const names = dictionary.vocabulary.conditions;
  const [seen, setSeen] = useState(() => seenPause(encounterId));
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const pause = state.pauses.at(-1);
  const roles = authority.pauses?.find((item) => item.seq === lastPause(state));
  if (!pause || !roles || state.ended || seen >= pause.seq) return null;

  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  const byPid = new Map(state.combatants.map((item) => [item.pid, item]));
  const nameOf = (pid: string) => byPid.get(pid)?.name ?? '';
  const changes = sincePause(state).filter((item) => byPid.has(item.pid));
  // Nobody reports for a character that left
  const waiting = state.combatants.filter((item) => item.awaiting && !hasLeft(item, authority)).map((item) => item.name);
  const spells = pause.concentrating.filter((pid) => byPid.has(pid)).map(nameOf);
  const group = groupChanges(state, roles, authority).filter((item) => !kept.has(item.pid));
  const close = () => {
    try {
      window.localStorage.setItem(SEEN_PREFIX + encounterId, String(pause.seq));
    } catch (err) {
      console.error('[encounters] Remembering the closed pause notice failed:', err);
    }
    setSeen(pause.seq);
  };

  return (
    <Alert tone="info">
      <span className="block font-semibold">{t.title}</span>
      {changes.map((item) => (
        <span key={item.pid} className="block">
          {[
            item.hp ? formatMessage(t.hp, { name: nameOf(item.pid), ...item.hp }) : null,
            item.gained.length > 0 ? formatMessage(t.gained, { name: nameOf(item.pid), conditions: list.format(item.gained.map((condition) => names[condition])) }) : null,
            item.lost.length > 0 ? formatMessage(t.lost, { name: nameOf(item.pid), conditions: list.format(item.lost.map((condition) => names[condition])) }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      ))}
      {changes.length === 0 && waiting.length === 0 && <span className="block">{t.nothing}</span>}
      {waiting.length > 0 && <span className="block">{formatMessage(t.waiting, { names: list.format(waiting) })}</span>}
      {spells.length > 0 && <span className="block">{formatMessage(t.spells, { names: list.format(spells) })}</span>}
      {group.map(({ pid, why }) => (
        <span key={pid} className="mt-1 flex flex-wrap items-center gap-2">
          {formatMessage(t[why], { name: nameOf(pid) })}
          <Button size="sm" variant="secondary" icon="close" disabled={busy} onClick={() => onRemove(pid)}>
            {t.remove}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setKept((before) => new Set([...before, pid]))}>
            {t.keep}
          </Button>
        </span>
      ))}
      <span className="mt-1 block text-xs">{t.final}</span>
      <span className="mt-2 block">
        <Button size="sm" variant="ghost" onClick={close}>
          {t.close}
        </Button>
      </span>
    </Alert>
  );
}
