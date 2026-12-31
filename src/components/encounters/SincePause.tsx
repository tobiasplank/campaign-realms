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
import Dialog from '../base/Dialog';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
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
  portraits: ReadonlyMap<string, CharacterPicture>;
  onRemove: (pid: string) => void;
}

export default function SincePause({ encounterId, state, authority, busy, lang, dictionary, portraits, onRemove }: SincePauseProps) {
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
  const face = (pid: string) => {
    const item = byPid.get(pid);
    return item && <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />;
  };
  const close = () => {
    try {
      window.localStorage.setItem(SEEN_PREFIX + encounterId, String(pause.seq));
    } catch (err) {
      console.error('[encounters] Remembering the closed pause notice failed:', err);
    }
    setSeen(pause.seq);
  };

  return (
    <Dialog
      open
      title={t.title}
      onClose={close}
      closeLabel={dictionary.ui.close}
      footer={
        <Button variant="primary" onClick={close}>
          {t.close}
        </Button>
      }
    >
      <div className="space-y-4">
        {changes.length + group.length > 0 ? (
          <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">
            {changes.map((item) => (
              <li key={item.pid}>
                {face(item.pid)}
                <span className="min-w-0 flex-1 text-sm">
                  {[
                    item.hp ? formatMessage(t.hp, { name: nameOf(item.pid), ...item.hp }) : null,
                    item.gained.length > 0 ? formatMessage(t.gained, { name: nameOf(item.pid), conditions: list.format(item.gained.map((condition) => names[condition])) }) : null,
                    item.lost.length > 0 ? formatMessage(t.lost, { name: nameOf(item.pid), conditions: list.format(item.lost.map((condition) => names[condition])) }) : null,
                  ]
                    .filter((line) => line !== null)
                    .map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                </span>
              </li>
            ))}
            {group.map(({ pid, why }) => (
              <li key={`group:${pid}`}>
                {face(pid)}
                <span className="min-w-0 flex-1 basis-40 text-sm">{formatMessage(t[why], { name: nameOf(pid) })}</span>
                <span className="ms-auto flex flex-wrap gap-x-4">
                  <Button size="sm" disabled={busy} onClick={() => onRemove(pid)}>
                    {t.remove}
                  </Button>
                  <Button size="sm" onClick={() => setKept((before) => new Set([...before, pid]))}>
                    {t.keep}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          waiting.length === 0 && <p className="text-sm">{t.nothing}</p>
        )}
        {waiting.length > 0 && <p className="text-sm">{formatMessage(t.waiting, { names: list.format(waiting) })}</p>}
        {spells.length > 0 && <Alert tone="info">{formatMessage(t.spells, { names: list.format(spells) })}</Alert>}
        <p className="text-xs text-fg-secondary">{t.final}</p>
      </div>
    </Dialog>
  );
}
