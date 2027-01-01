/**
 * Participants of an encounter (wizard step 2): who is chosen, a fight's by
 * faction (FactionBoard.tsx), a pursuit's as our side, opponents and the
 * neutral rest, and the search over every source. Beside the chosen ones
 * where there is room, otherwise in a window that adds to one of them.
 * Characters, NPCs and parties take part once.
 */
import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import {
  campOf,
  defaultSide,
  ENCOUNTER_PARTICIPANTS_MAX,
  ENCOUNTER_SIDES,
  isCountable,
  PARTICIPANT_COUNT_MAX,
  participantKey,
  type Camp,
  type ParticipantSource,
  type PreparedParticipant,
} from '../../lib/encounters/prepared';
import { sourceKey, type SourceOption } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import { useWide } from '../../lib/ui/useWide';
import { isLate, moveSome } from '../../lib/encounters/latecomers';
import { later as loadLater } from '../base/Later';
import FactionBoard, { type FactionPatch } from './FactionBoard';
import ParticipantGroup from './ParticipantGroup';
import ParticipantPicker from './ParticipantPicker';
import ParticipantTile from './ParticipantTile';
import { useSourceImages, type PictureSources } from './SourcePicture';
import '../../styles/fight.css';

const ArrivalDialog = loadLater(() => import('./ArrivalDialog'));

type Place = (item: PreparedParticipant) => PreparedParticipant;

interface ParticipantBoardProps extends PictureSources {
  dictionary: TranslationDictionary;
  options: Record<ParticipantSource, SourceOption[]>;
  participants: PreparedParticipant[];
  onChange: (next: PreparedParticipant[]) => void;
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  partyMembers: (partyId: string) => string[];
  /** How fast a participant is, in feet; null when that isn't known */
  speedOf: (item: PreparedParticipant) => Promise<number | null>;
  lang: string;
  details: (option: Pick<SourceOption, 'source' | 'ref' | 'name'>) => ReactNode;
  /** Fights stand by faction; null for a pursuit, which has two sides */
  factions: { draft: FactionPatch; onChange: (patch: FactionPatch) => void; sources: ComponentProps<typeof FactionBoard>['sources'] } | null;
  /** Below the search, e.g. how hard the fight is */
  aside?: ReactNode;
}

export default function ParticipantBoard({ dictionary, options, participants, onChange, nameOf, partyMembers, speedOf, lang, details, factions, aside, ...pictures }: ParticipantBoardProps) {
  const t = dictionary.encounters;
  const w = t.wizard;
  const beside = useWide('75rem');
  const [adding, setAdding] = useState<{ name: string; place: Place } | null>(null);
  const [open, setOpen] = useState<Pick<SourceOption, 'source' | 'ref' | 'name'> | null>(null);
  /** The participant whose arrival is chosen */
  const [lateKey, setLateKey] = useState<string | null>(null);
  const full = participants.length >= ENCOUNTER_PARTICIPANTS_MAX;
  const images = useSourceImages(participants, pictures.imagesFor);
  // Single participants already in the encounter are left out of the search
  const taken = useMemo(() => new Set(participants.filter((item) => !isCountable(item.source)).map((item) => sourceKey(item.source, item.ref))), [participants]);
  const challenges = useMemo(() => new Map([...options.srd, ...options.creature].map((option) => [sourceKey(option.source, option.ref), option.detail])), [options]);

  const placed = (option: SourceOption, place?: Place): PreparedParticipant => {
    const item: PreparedParticipant = { key: participantKey(), source: option.source, ref: option.ref, count: 1, side: defaultSide(option.source) };
    return place ? place(item) : item;
  };
  /** The same monster where it would join: another pick raises its number */
  const sameAs = (option: SourceOption, place?: Place) => {
    if (!isCountable(option.source)) return undefined;
    const target = place ? placed(option, place) : null;
    return participants.find((item) => item.source === option.source && item.ref === option.ref && !item.label && !isLate(item) && (!target || (item.side === target.side && item.faction === target.faction)));
  };
  const add = (option: SourceOption, place?: Place) => {
    if (full) return;
    const same = sameAs(option, place);
    if (same) onChange(participants.map((item) => (item === same ? { ...item, count: Math.min(PARTICIPANT_COUNT_MAX, item.count + 1) } : item)));
    else onChange([...participants, placed(option, place)]);
  };
  const later = lateKey === null ? undefined : participants.find((item) => item.key === lateKey);
  const update = (key: string, change: Partial<PreparedParticipant>) => onChange(participants.map((item) => (item.key === key ? { ...item, ...change } : item)));
  const remove = (key: string) => onChange(participants.filter((item) => item.key !== key));

  const tile = (item: PreparedParticipant, moves: ActionMenuItem[]) => {
    const name = nameOf(item);
    return (
      <ParticipantTile
        key={item.key}
        dictionary={dictionary}
        item={item}
        name={name}
        challenge={challenges.get(sourceKey(item.source, item.ref))}
        members={item.source === 'party' ? partyMembers(item.ref) : []}
        images={images}
        portraits={pictures.portraits}
        faceOf={pictures.faceOf}
        moves={moves}
        onCount={(count) => update(item.key, { count })}
        onRemove={() => remove(item.key)}
        onLater={factions ? () => setLateKey(item.key) : undefined}
        onOpen={() => setOpen({ source: item.source, ref: item.ref, name })}
      />
    );
  };
  const picker = (place?: Place) => (
    <ParticipantPicker
      {...pictures}
      dictionary={dictionary}
      options={options}
      taken={taken}
      full={full}
      onAdd={(option) => add(option, place)}
      counted={{ of: (option) => sameAs(option, place), onCount: (item, count) => update(item.key, { count }), onRemove: (item) => remove(item.key) }}
      onOpen={setOpen}
    />
  );
  const openFor = (name: string, place: Place) => setAdding({ name, place });
  const camps: { camp: Camp; side: PreparedParticipant['side']; title: string; hint: string }[] = [
    { camp: 'friend', side: 'players', title: w.ourSide, hint: w.ourSideHint },
    { camp: 'foe', side: 'enemies', title: w.opponents, hint: w.opponentsHint },
    { camp: 'neutral', side: 'neutral', title: t.sides.neutral, hint: w.neutralHint },
  ];

  return (
    <div className="realm-participants">
      <div className="min-w-0">
        {factions ? (
          <FactionBoard dictionary={dictionary} {...factions} tile={tile} onAdd={beside ? undefined : openFor} />
        ) : (
          <div className="realm-participant-groups">
            {camps.map(({ camp, side, title, hint }) => {
              const items = participants.filter((item) => campOf(item.side) === camp);
              if (camp === 'neutral' && items.length === 0) return null;
              return (
                <ParticipantGroup
                  key={camp}
                  title={title}
                  hint={hint}
                  nobody={w.nobody}
                  actions={
                    !beside && (
                      <Button size="sm" icon="plus" onClick={() => openFor(title, (item) => ({ ...item, side }))} aria-label={formatMessage(w.addTo, { name: title })}>
                        {t.add}
                      </Button>
                    )
                  }
                >
                  {items.map((item) => tile(item, ENCOUNTER_SIDES.map((other) => ({ id: `move:${other}`, label: t.sides[other], selected: item.side === other, onSelect: () => update(item.key, { side: other }) }))))}
                </ParticipantGroup>
              );
            })}
          </div>
        )}
      </div>
      <div className="realm-participants__beside">
        {beside && (
          <section className="space-y-2" aria-labelledby="participant-search">
            <h3 id="participant-search" className="realm-fight-heading">
              {t.add}
            </h3>
            {picker()}
          </section>
        )}
        {aside}
      </div>

      {!beside && adding && (
        <Dialog
          open
          title={formatMessage(w.addTo, { name: adding.name })}
          keepsInput
          onClose={() => setAdding(null)}
          closeLabel={dictionary.ui.close}
          footer={
            <Button variant="primary" onClick={() => setAdding(null)}>
              {t.factions.done}
            </Button>
          }
        >
          {picker(adding.place)}
        </Dialog>
      )}
      {later && (
        <ArrivalDialog
          key={later.key}
          dictionary={dictionary}
          lang={lang}
          item={later}
          whole={full}
          name={nameOf(later)}
          speedOf={speedOf}
          onClose={() => setLateKey(null)}
          onSet={(count, arrival) => onChange(moveSome(participants, later.key, count, arrival))}
        />
      )}
      <DetailDrawer open={open !== null} title={open?.name ?? ''} onClose={() => setOpen(null)} closeLabel={dictionary.ui.close}>
        {open && details(open)}
      </DetailDrawer>
    </div>
  );
}
