/**
 * Who is surprised at the start of an encounter (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): every side with
 * a switch for all of it and its combatants as chips with their pictures.
 * Stands in the start dialog of a prepared fight and in the review of a
 * quick one.
 */
import { useEffect, useState } from 'react';
import Icon from '../base/Icon';
import Toggle from '../base/Toggle';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { CombatantImage } from '../../lib/encounters/events';
import type { PreparedParticipant } from '../../lib/encounters/prepared';
import { sourceKey } from '../../lib/encounters/sources';
import { seatSides, withSeats, type SurpriseSeat } from '../../lib/encounters/surprise';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import styles from '../../styles/fight.late.css?url';

export { styles };

export interface SurprisePickerProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  participants: readonly PreparedParticipant[];
  seats: readonly SurpriseSeat[];
  value: ReadonlySet<string>;
  onChange: (value: ReadonlySet<string>) => void;
  imagesFor: (participants: readonly PreparedParticipant[]) => Promise<ReadonlyMap<string, CombatantImage>>;
  portraits: ReadonlyMap<string, CharacterPicture>;
}

export default function SurprisePicker({ dictionary, lang, participants, seats, value, onChange, imagesFor, portraits }: SurprisePickerProps) {
  const t = dictionary.encounters.surprise;
  const sideNames = dictionary.encounters.sides;
  const [images, setImages] = useState<ReadonlyMap<string, CombatantImage>>(new Map());
  useEffect(() => {
    let active = true;
    // A failure is logged there and leaves the symbols
    void imagesFor(participants).then((found) => active && setImages(found));
    return () => {
      active = false;
    };
  }, [participants, imagesFor]);

  const sides = seatSides(seats, value);
  const who = sides.flatMap(({ side, seats: own, all }) => (all ? [t.everyone[side]] : own.flatMap((seat) => (value.has(seat.id) ? [seat.name] : []))));
  if (sides.length === 0) return <p className="text-sm text-fg-muted">{t.empty}</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-fg-secondary">{t.hint}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {sides.map(({ side, seats: own, all }) => (
          <section key={side} className="min-w-0 space-y-3 rounded-lg border border-line-subtle bg-surface p-3" aria-label={sideNames[side]}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="min-w-0 font-serif font-bold text-heading">{sideNames[side]}</h3>
              <span className="flex items-center gap-2 text-sm text-fg-secondary">
                <span aria-hidden="true">{t.all}</span>
                <Toggle checked={all} ariaLabel={formatMessage(t.allNamed, { side: sideNames[side] })} onChange={(on) => onChange(withSeats(value, own.map((seat) => seat.id), on))} />
              </span>
            </div>
            <ul className="flex flex-wrap gap-2">
              {own.map((seat) => {
                const on = value.has(seat.id);
                return (
                  <li key={seat.id} className="min-w-0">
                    <button type="button" className="realm-surprise-chip" aria-pressed={on} onClick={() => onChange(withSeats(value, [seat.id], !on))}>
                      <CombatantAvatar
                        combatant={{ kind: seat.source === 'pc' || seat.source === 'npc' ? seat.source : 'monster', side, health: 'unhurt', image: images.get(sourceKey(seat.source, seat.ref)) ?? null, ...(seat.source === 'pc' ? { characterId: seat.ref } : {}) }}
                        portraits={portraits}
                      />
                      <span className="min-w-0 break-words">{seat.name}</span>
                      {on && <Icon name="check" className="shrink-0" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <p className={who.length > 0 ? 'text-sm font-semibold text-warning' : 'text-sm text-fg-muted'} aria-live="polite">
        {who.length > 0 ? formatMessage(t.names, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(who) }) : t.nobody}
      </p>
    </div>
  );
}
