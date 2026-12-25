/**
 * Initiative track (plan 20261215_plan_encounter_gui.md, G6): every
 * combatant in turn order as a picture across the top of a running fight.
 * The acting combatant is large, the next one marked, defeated ones greyed
 * out (CombatantAvatar); conditions and concentration show as small marks
 * with their names for screen readers and on hover. Choosing an entry shows
 * its row in the order list. On narrow screens the track scrolls the acting
 * combatant into its middle when the turn changes.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import { useEffect, useRef } from 'react';
import Icon from '../base/Icon';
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
  onSelect: (item: Combatant) => void;
}

export default function InitiativeTrack({ dictionary, lang, state, next, portraits, onSelect }: InitiativeTrackProps) {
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
    <ol ref={track} className="realm-initiative-track" aria-label={t.track.label}>
      {state.combatants.filter((item) => !item.away).map((item) => {
        const active = item.pid === state.turn;
        const conditions = item.conditions.length > 0 ? formatMessage(t.track.conditions, { list: list.format(item.conditions.map((condition) => names[condition])) }) : null;
        const notes = [active ? t.actingNow : next === item.pid ? t.upNext : null, item.health === 'defeated' ? t.health.defeated : null, conditions, item.concentrating ? t.track.concentrating : null, item.dodging ? t.track.dodging : null].filter((note): note is string => note !== null);
        return (
          <li key={item.pid} className="realm-initiative-track__entry" aria-current={active ? 'true' : undefined} data-next={!active && next === item.pid ? 'true' : undefined}>
            <button type="button" className="realm-initiative-track__button" title={[item.name, ...notes].join(' · ')} onClick={() => onSelect(item)}>
              <CombatantAvatar combatant={item} portraits={portraits} size={active ? 'lg' : 'md'} />
              <span className="realm-initiative-track__name">{item.name}</span>
              <span className="sr-only">{notes.join(', ')}</span>
              <span className="realm-initiative-track__marks" aria-hidden="true">
                <span className="font-mono font-bold text-gold">{item.initiative ?? '–'}</span>
                {item.conditions.length > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-warning">
                    <Icon name="shield-alert" />
                    {item.conditions.length > 1 && item.conditions.length}
                  </span>
                )}
                {item.concentrating && <Icon name="brain" className="text-accent" />}
                {item.dodging && <Icon name="shield" className="text-accent" />}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
