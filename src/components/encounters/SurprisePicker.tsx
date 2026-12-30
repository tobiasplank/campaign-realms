/**
 * Who is surprised at the start of an encounter (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): nobody, one
 * whole side or single ones, each a row with its picture.
 * Stands in the start dialog of a prepared fight and in the review of a
 * quick one.
 */
import { useEffect, useState } from 'react';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { CombatantImage } from '../../lib/encounters/events';
import type { PreparedParticipant } from '../../lib/encounters/prepared';
import { sourceKey } from '../../lib/encounters/sources';
import { seatSides, withSeats, type SurpriseSeat } from '../../lib/encounters/surprise';
import ChoiceRows from './ChoiceRows';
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
  const [way, setWay] = useState<'nobody' | 'side' | 'single'>(() => (value.size === 0 ? 'nobody' : sides.filter((entry) => entry.all).length === 1 && sides.every((entry) => entry.all || !entry.seats.some((seat) => value.has(seat.id))) ? 'side' : 'single'));
  if (sides.length === 0) return <p className="text-sm text-fg-secondary">{t.empty}</p>;
  const pickSide = (own: readonly SurpriseSeat[]) => onChange(new Set(own.map((seat) => seat.id)));
  const names = new Intl.ListFormat(lang, { type: 'conjunction' });
  return (
    <div className="space-y-4">
      <SegmentedControl
        options={[
          { value: 'nobody' as const, label: t.ways.nobody },
          { value: 'side' as const, label: t.ways.side },
          { value: 'single' as const, label: t.ways.single },
        ]}
        value={way}
        onChange={(next) => {
          setWay(next);
          if (next === 'nobody') onChange(new Set());
          // Mostly it is the opponents who didn't expect anybody
          if (next === 'side') pickSide((sides.find((entry) => entry.all) ?? sides.find((entry) => entry.side === 'enemies') ?? sides[0]!).seats);
        }}
        className="realm-fight-modes w-full"
        label={t.title}
      />
      {way !== 'nobody' && <p className="text-sm text-fg-secondary">{t.hint}</p>}
      {way === 'side' && (
        <ChoiceRows
          label={t.ways.side}
          value={sides.find((entry) => entry.all)?.side ?? null}
          options={sides.map(({ side, seats: own }) => ({ value: side, label: sideNames[side], hint: names.format(own.map((seat) => seat.name)) }))}
          onChange={(side) => pickSide(sides.find((entry) => entry.side === side)!.seats)}
        />
      )}
      {way === 'single' && sides.map(({ side, seats: own }) => (
        <section key={side} className="min-w-0 space-y-2" aria-label={sideNames[side]}>
          <h3 className="realm-fight-heading">{sideNames[side]}</h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {own.map((seat) => {
              const on = value.has(seat.id);
              return (
                <li key={seat.id}>
                  <button type="button" role="checkbox" className="realm-picture-rows__link realm-fight-target" aria-checked={on} onClick={() => onChange(withSeats(value, [seat.id], !on))}>
                    <CombatantAvatar
                      combatant={{ kind: seat.source === 'pc' || seat.source === 'npc' ? seat.source : 'monster', side, health: 'unhurt', image: images.get(sourceKey(seat.source, seat.ref)) ?? null, ...(seat.source === 'pc' ? { characterId: seat.ref } : {}) }}
                      portraits={portraits}
                      className="realm-fight-portrait"
                    />
                    <span className="realm-picture-rows__name min-w-0 flex-1">{seat.name}</span>
                    <span className="realm-fight-mark" aria-hidden="true">
                      <Icon name="check" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
