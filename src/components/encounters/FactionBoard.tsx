/**
 * The chosen participants of a fight by faction (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). Without
 * factions of its own the encounter shows its sides here; the first change
 * turns them into factions. Factions come from the world, from adventuring
 * parties or are made new.
 */
import { useState, type ReactNode } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { adopt, aligned, factionOf, freeTone, heirOf, inFaction, relationInDraft, sideFactions, type FactionSource } from '../../lib/encounters/factionDraft';
import { FACTIONS_MAX, type PreparedFaction, type RelationEntry } from '../../lib/encounters/factions';
import { ENCOUNTER_PARTICIPANTS_MAX, ENCOUNTER_SIDES, participantKey, type EncounterDraft, type PreparedParticipant } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import FactionBadge from './FactionBadge';
import type { FactionPickerProps } from './FactionPicker';
import RelationTag from './RelationTag';
import '../../styles/factions.css';

const FactionEditor = later(() => import('./FactionEditor'), { spinner: true });
const FactionPicker = later<FactionPickerProps>(() => import('./FactionPicker'));

export type FactionPatch = Pick<EncounterDraft, 'participants' | 'factions' | 'relations'>;
type Board = { factions: PreparedFaction[]; relations: RelationEntry[]; participants: PreparedParticipant[] };

interface FactionBoardProps {
  dictionary: TranslationDictionary;
  draft: FactionPatch;
  onChange: (patch: FactionPatch) => void;
  /** Where factions come from */
  sources: Pick<FactionPickerProps, 'campaignId' | 'keys' | 'identity' | 'graph' | 'parties'>;
  tile: (item: PreparedParticipant, moves: ActionMenuItem[]) => ReactNode;
}

export default function FactionBoard({ dictionary, draft, onChange, sources, tile }: FactionBoardProps) {
  const t = dictionary.encounters.factions;
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const own = draft.factions ?? null;
  const placed = aligned(own ?? sideFactions(draft.participants), draft.participants);
  const board: Board = { factions: placed.factions, relations: draft.relations ?? [], participants: placed.members };
  const { factions } = board;
  const ours = factions.find((item) => item.side === 'players')!;
  const nameOf = (item: PreparedFaction) => item.name || dictionary.encounters.sides[item.side];

  /** Members name their faction before it changes its side, so they go with it */
  const commit = (change: (current: Board) => Board) => {
    const next = change(board);
    const { factions: all, members } = aligned(next.factions, next.participants);
    onChange({ factions: all, relations: next.relations, participants: members });
  };
  const create = () => {
    const id = participantKey();
    commit((current) => ({ ...current, factions: [...current.factions, { id, tone: freeTone(current.factions), symbol: 'swords', side: 'enemies' }] }));
    setPicking(false);
    setEditing(id);
  };
  const take = (source: FactionSource) => {
    commit((current) => {
      const next = adopt(current.factions, current.participants, source, participantKey, (member, side) => ({ key: participantKey(), source: member.source, ref: member.ref, count: 1, side }));
      return { ...current, factions: next.factions, participants: next.participants.slice(0, ENCOUNTER_PARTICIPANTS_MAX) };
    });
    setPicking(false);
  };
  const remove = (id: string) => {
    commit((current) => {
      const heir = heirOf(current.factions, id);
      return {
        factions: current.factions.filter((item) => item.id !== id),
        relations: current.relations.filter((item) => item.a !== id && item.b !== id),
        participants: heir ? current.participants.map((item) => (item.faction === id ? inFaction(item, heir) : item)) : current.participants,
      };
    });
    setEditing(null);
  };
  const movesOf = (item: PreparedParticipant): ActionMenuItem[] =>
    own
      ? factions.map((faction) => ({
          id: `move:${faction.id}`,
          label: nameOf(faction),
          icon: faction.symbol,
          selected: item.faction === faction.id,
          onSelect: () => commit((current) => ({ ...current, participants: current.participants.map((other) => (other.key === item.key ? inFaction(other, faction) : other)) })),
        }))
      : ENCOUNTER_SIDES.map((side) => ({
          id: `move:${side}`,
          label: dictionary.encounters.sides[side],
          selected: item.side === side,
          onSelect: () => onChange({ ...draft, participants: draft.participants.map((other) => (other.key === item.key ? { ...other, side } : other)) }),
        }));

  return (
    <section className="space-y-3" aria-labelledby="participant-factions">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="participant-factions" className="font-serif font-bold text-heading">
          {t.title}
        </h2>
        <Button variant="secondary" icon="plus" disabled={factions.length >= FACTIONS_MAX} title={factions.length >= FACTIONS_MAX ? formatMessage(t.full, { max: FACTIONS_MAX }) : undefined} onClick={() => setPicking(true)}>
          {t.add}
        </Button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {factions.map((faction) => {
          const name = nameOf(faction);
          const members = board.participants.filter((item) => factionOf(factions, item)?.id === faction.id);
          const open = editing === faction.id;
          return (
            <section key={faction.id} className="realm-faction-card" data-faction-tone={faction.tone} aria-label={name}>
              <header className="flex items-start gap-3">
                <FactionBadge faction={faction} size="lg" />
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="break-words font-serif text-lg font-semibold text-heading">{name}</h3>
                  <p className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
                    {faction === ours ? <span>{t.ours}</span> : <RelationTag relation={relationInDraft(board, ours, faction)} dictionary={dictionary} />}
                    {faction.ref && (
                      <span className="inline-flex items-center gap-1">
                        <Icon name={faction.ref.startsWith('world:') ? 'globe' : 'users'} />
                        {faction.ref.startsWith('world:') ? t.fromWorld : t.fromParty}
                      </span>
                    )}
                    {faction.hidden && (
                      <Tag variant="warning">
                        <Icon name="eye-off" />
                        {t.hidden}
                      </Tag>
                    )}
                  </p>
                </div>
                <Button size="sm" variant="ghost" icon={open ? 'chevron-up' : 'pencil'} aria-expanded={open} aria-label={formatMessage(open ? t.closeNamed : t.editNamed, { name })} onClick={() => setEditing(open ? null : faction.id)} />
              </header>
              {open && (
                <FactionEditor
                  dictionary={dictionary}
                  campaignId={sources.campaignId}
                  faction={faction}
                  factions={factions}
                  relations={board.relations}
                  nameOf={nameOf}
                  onFaction={(changed) => commit((current) => ({ ...current, factions: current.factions.map((item) => (item.id === changed.id ? changed : item)) }))}
                  onRelations={(next) => commit((current) => ({ ...current, ...next }))}
                  onRemove={faction === ours ? undefined : () => remove(faction.id)}
                />
              )}
              {members.length === 0 ? <p className="text-xs text-fg-muted">{dictionary.encounters.wizard.nobody}</p> : <ul className="space-y-2">{members.map((item) => tile(item, movesOf(item)))}</ul>}
            </section>
          );
        })}
      </div>
      {!own && <p className="text-sm text-fg-secondary">{t.withoutHint}</p>}
      {picking && <FactionPicker {...sources} dictionary={dictionary} factions={factions} participants={board.participants} onPick={take} onCreate={create} onClose={() => setPicking(false)} />}
    </section>
  );
}
