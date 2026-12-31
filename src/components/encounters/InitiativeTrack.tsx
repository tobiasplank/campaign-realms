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

/** A pursuit: who still runs in it, who had its turn this round, and what else there is to say */
export interface TrackRound {
  /** Who acts; nobody at the end of the round */
  acting: string | null;
  shows: (item: Combatant) => boolean;
  /** What is over for it, e.g. its turn; null while it is still to come */
  over: (item: Combatant) => string | null;
}

interface InitiativeTrackProps {
  dictionary: TranslationDictionary;
  lang: string;
  state: EncounterState;
  next: string | null;
  isDm: boolean;
  round?: TrackRound;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** The reader's one character: it is called "you" */
  isYou: (item: Combatant) => boolean;
  onSelect: (item: Combatant) => void;
}

/** The sign on a picture, and its color */
function signOf(item: Combatant, isDm: boolean): { icon: IconName; tone: 'plain' | 'warning' | 'gold' } | null {
  if (item.health === 'defeated' || item.pc?.dead) return { icon: 'skull', tone: 'plain' };
  if (item.pc?.dying) return { icon: 'heart-pulse', tone: 'warning' };
  if (isDm && item.hidden) return { icon: 'eye-off', tone: 'plain' };
  if (item.conditions.length > 0) return { icon: 'warning', tone: 'warning' };
  if (item.concentrating) return { icon: 'sparkles', tone: 'gold' };
  if (item.dodging) return { icon: 'shield', tone: 'gold' };
  return null;
}

export default function InitiativeTrack({ dictionary, lang, state, next, isDm, round, portraits, isYou, onSelect }: InitiativeTrackProps) {
  const t = dictionary.encounters.run;
  const names = dictionary.vocabulary.conditions;
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  const acting = round ? round.acting : state.turn;
  const shown = state.combatants.filter((item) => !item.away && (!round || round.shows(item)));
  const track = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const root = track.current;
    const entry = root?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!root || !entry) return;
    const show = (behavior: ScrollBehavior) => root.scrollTo({ left: entry.offsetLeft - (root.clientWidth - entry.offsetWidth) / 2, behavior });
    show(scrollBehavior());
    if (typeof ResizeObserver === 'undefined') return;
    // Turned phones, a list that opens beside it, columns that appear: still the one who acts
    let width = root.clientWidth;
    const observer = new ResizeObserver(() => {
      if (root.clientWidth === width) return;
      width = root.clientWidth;
      show('instant');
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [acting, shown.length]);
  if (shown.length === 0) return null;
  return (
    <ol ref={track} className="realm-fight-strip realm-on-picture" aria-label={t.track.label}>
      {shown.map((item) => {
          const active = item.pid === acting;
          const sign = signOf(item, isDm);
          const over = (!active && round?.over(item)) || null;
          const notes = [
            active ? t.actingNow : next === item.pid ? t.upNext : null,
            over,
            item.health === 'defeated' ? t.health.defeated : null,
            item.pc?.dead ? t.dead : item.pc?.dying ? t.dying : null,
            isDm && item.hidden ? t.hiddenFromPlayers : null,
            item.conditions.length > 0 ? formatMessage(t.track.conditions, { list: list.format(item.conditions.map((condition) => names[condition])) }) : null,
            item.concentrating ? t.track.concentrating : null,
            item.dodging ? t.track.dodging : null,
          ].filter((note): note is string => note !== null);
          const name = isYou(item) ? dictionary.encounters.attack.log.you : item.name;
          return (
            <li key={item.pid} className="realm-fight-strip__entry" aria-current={active ? 'true' : undefined} data-over={over ? '' : undefined}>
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
                <span className={`realm-fight-strip__name${active ? ' realm-chosen' : ''}`}><span>{name}</span></span>
                <span className="sr-only">{notes.join(', ')}</span>
              </button>
            </li>
          );
        })}
    </ol>
  );
}
