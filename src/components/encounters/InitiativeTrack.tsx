/**
 * The strip of pictures in the head of a fight (plan
 * 20261215_plan_encounter_gui.md, G6; redesign, stage 7): every combatant in
 * turn order with its initiative, the acting one larger upon a golden stroke.
 * One small sign per picture says what matters most (defeated before dying,
 * hidden, conditions, concentration, dodging); all of it stands in words for
 * screen readers and on hover. Choosing one opens its values. The strip scrolls
 * the acting combatant into its middle when the turn changes.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import { useEffect, useRef } from 'react';
import Icon, { type IconName } from '../base/Icon';
import CombatantAvatar from './CombatantAvatar';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import '../../styles/fight.css';

interface InitiativeTrackProps {
  dictionary: TranslationDictionary;
  lang: string;
  state: EncounterState;
  next: string | null;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** The reader's one character: it is called "you" */
  isYou: (item: Combatant) => boolean;
  onSelect: (item: Combatant) => void;
}

/** The sign on a picture, and its color */
function signOf(item: Combatant): { icon: IconName; tone: 'plain' | 'warning' | 'gold' } | null {
  if (item.health === 'defeated' || item.pc?.dead) return { icon: 'skull', tone: 'plain' };
  if (item.pc?.dying) return { icon: 'heart-pulse', tone: 'warning' };
  if (item.hidden) return { icon: 'eye-off', tone: 'plain' };
  if (item.conditions.length > 0) return { icon: 'warning', tone: 'warning' };
  if (item.concentrating) return { icon: 'sparkles', tone: 'gold' };
  if (item.dodging) return { icon: 'shield', tone: 'gold' };
  return null;
}

export default function InitiativeTrack({ dictionary, lang, state, next, portraits, isYou, onSelect }: InitiativeTrackProps) {
  const t = dictionary.encounters.run;
  const names = dictionary.vocabulary.conditions;
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  const track = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const root = track.current;
    const entry = root?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!root || !entry) return;
    root.scrollTo({ left: entry.offsetLeft - (root.clientWidth - entry.offsetWidth) / 2, behavior: scrollBehavior() });
  }, [state.turn]);
  return (
    <ol ref={track} className="realm-fight-strip realm-on-picture" aria-label={t.track.label}>
      {state.combatants
        .filter((item) => !item.away)
        .map((item) => {
          const active = item.pid === state.turn;
          const sign = signOf(item);
          const notes = [
            active ? t.actingNow : next === item.pid ? t.upNext : null,
            item.health === 'defeated' ? t.health.defeated : null,
            item.pc?.dead ? t.dead : item.pc?.dying ? t.dying : null,
            item.hidden ? t.hiddenFromPlayers : null,
            item.conditions.length > 0 ? formatMessage(t.track.conditions, { list: list.format(item.conditions.map((condition) => names[condition])) }) : null,
            item.concentrating ? t.track.concentrating : null,
            item.dodging ? t.track.dodging : null,
          ].filter((note): note is string => note !== null);
          const name = isYou(item) ? dictionary.encounters.attack.log.you : item.name;
          return (
            <li key={item.pid} className="realm-fight-strip__entry" aria-current={active ? 'true' : undefined}>
              <button type="button" title={[name, ...notes].join(', ')} aria-haspopup="dialog" onClick={() => onSelect(item)}>
                <span className="realm-fight-strip__picture">
                  <CombatantAvatar combatant={item} portraits={portraits} size="md" plain />
                  <span className="realm-fight-strip__number">{item.initiative ?? '–'}</span>
                  {sign && (
                    <span className="realm-fight-strip__sign" data-tone={sign.tone} aria-hidden="true">
                      <Icon name={sign.icon} />
                    </span>
                  )}
                </span>
                <span className={`realm-fight-strip__name${active ? ' realm-chosen' : ''}`}>{name}</span>
                <span className="sr-only">{notes.join(', ')}</span>
              </button>
            </li>
          );
        })}
    </ol>
  );
}
