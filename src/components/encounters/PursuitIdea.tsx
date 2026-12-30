/**
 * A player describes an own way past what is in the way: a DM role names the
 * check and its DC, lets it work without a roll, or says that it doesn't
 * (plan 20261221/05, phase 4, release 2; house rule).
 */
import { useState } from 'react';
import '../../i18n/parts/chase';
import '../../i18n/parts/complications';
import type { Way } from '../../lib/encounters/complicationEvents';
import { complicationNumbers, entryText } from '../../lib/encounters/complications';
import { DEFAULT_PURSUIT_RULES } from '../../lib/encounters/pursuitRules';
import type { TrackIdea } from '../../lib/encounters/stateTypes';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import type { Fight } from './fightActions';
import CombatantAvatar from './CombatantAvatar';
import SceneHead from './SceneHead';
import WayFields from './WayFields';
import '../../styles/fight.css';

export default function PursuitIdea({ fight, idea }: { fight: Fight; idea: TrackIdea }) {
  const { dictionary, state, busy, send, nameOf, portraits } = fight;
  const who = state.combatants.find((item) => item.pid === idea.pid);
  const t = dictionary.chase.hurdle;
  const { track } = state;
  const [way, setWay] = useState<Way>({ skill: 'athletics', dc: complicationNumbers(track?.rules ?? DEFAULT_PURSUIT_RULES).dc });
  const entry = track?.complication?.entry;
  if (!entry) return null;
  const answer = (given: { way: Way } | { free: true } | Record<string, never>) => void send('idea', [{ scope: 'all', event: { t: 'ideaanswer', round: state.round, pid: idea.pid, ...given } }]);
  const id = `pursuit-idea-${idea.seq}`;
  return (
    <section className="realm-surface space-y-4 p-4" aria-labelledby={id} role="status">
      <SceneHead id={id} picture={who && <CombatantAvatar combatant={who} portraits={portraits} size="md" plain className="realm-fight-portrait" />} title={formatMessage(t.asks, { name: nameOf(idea.pid) })} note={formatMessage(t.note, { text: entryText(entry, dictionary.complications.entries) })} />
      <p className="break-words font-serif text-lg text-fg">{formatMessage(t.quote, { text: idea.text })}</p>
      <div className="flex flex-wrap items-end gap-2">
        <WayFields dictionary={dictionary} way={way} onChange={setWay} />
      </div>
      <div className="realm-chase-actions">
        <Button variant="primary" icon="dices" busy={busy === 'idea'} disabled={busy !== null} onClick={() => answer({ way })}>
          {t.letRoll}
        </Button>
        <Button disabled={busy !== null} onClick={() => answer({ free: true })}>
          {t.works}
        </Button>
        <Button disabled={busy !== null} onClick={() => answer({})}>
          {t.refuse}
        </Button>
      </div>
    </section>
  );
}
