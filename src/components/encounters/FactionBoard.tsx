/**
 * The chosen participants of a fight by faction (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). Without
 * factions of its own the encounter shows its sides here; the first change
 * turns them into factions. Factions come from the world, from adventuring
 * parties or are made new.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { adopt, aligned, factionOf, freeTone, heirOf, inFaction, relate, relationInDraft, sideFactions, type FactionSource } from '../../lib/encounters/factionDraft';
import { FACTION_RELATIONS, FACTIONS_MAX, type FactionRelation, type PreparedFaction, type RelationEntry } from '../../lib/encounters/factions';
import { ENCOUNTER_PARTICIPANTS_MAX, ENCOUNTER_SIDES, participantKey, type EncounterDraft, type PreparedParticipant } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import FactionBadge from './FactionBadge';
import type { FactionPickerProps } from './FactionPicker';
import ParticipantGroup from './ParticipantGroup';
import '../../styles/factions.css';
import '../../styles/fight.css';

const FactionEditor = later(() => import('./FactionEditor'));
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
  /** Opens the search for one faction, where it doesn't stand beside the board */
  onAdd?: (name: string, place: (item: PreparedParticipant) => PreparedParticipant) => void;
}

export default function FactionBoard({ dictionary, draft, onChange, sources, tile, onAdd }: FactionBoardProps) {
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

  const pairs = factions.flatMap((a, index) => factions.slice(index + 1).map((b) => [a, b] as const));
  const setRelation = (a: PreparedFaction, b: PreparedFaction, relation: FactionRelation) => commit((current) => ({ ...current, ...relate(current, a.id, b.id, relation) }));
  /** Who joins here from the start; without own factions everyone only has a side */
  const place = (faction: PreparedFaction) => (item: PreparedParticipant) => (own ? inFaction(item, faction) : { ...item, side: faction.side });
  const open = factions.find((item) => item.id === editing);
  const full = factions.length >= FACTIONS_MAX;

  return (
    <div className="space-y-6">
      <div className="realm-participant-groups">
        {factions.map((faction) => {
          const name = nameOf(faction);
          const members = board.participants.filter((item) => factionOf(factions, item)?.id === faction.id);
          const known = [faction === ours ? null : t.relations[relationInDraft(board, ours, faction)], faction.ref ? (faction.ref.startsWith('world:') ? t.fromWorld : t.fromParty) : null].filter(Boolean).join(', ');
          return (
            <ParticipantGroup
              key={faction.id}
              title={name}
              sign={<FactionBadge faction={faction} />}
              hint={
                <>
                  {faction === ours ? t.ours : known}
                  {faction.hidden && (
                    <Tag variant="warning">
                      <Icon name="eye-off" />
                      {t.hidden}
                    </Tag>
                  )}
                </>
              }
              actions={
                <>
                  {onAdd && (
                    <Button size="sm" icon="plus" onClick={() => onAdd(name, place(faction))} aria-label={formatMessage(dictionary.encounters.wizard.addTo, { name })}>
                      {dictionary.encounters.add}
                    </Button>
                  )}
                  <Button size="sm" className={onAdd ? 'realm-btn--icon' : undefined} icon="pencil" onClick={() => setEditing(faction.id)} aria-label={formatMessage(t.editNamed, { name })} title={onAdd ? formatMessage(t.editNamed, { name }) : undefined}>
                    {onAdd ? undefined : t.edit}
                  </Button>
                </>
              }
              nobody={dictionary.encounters.wizard.nobody}
            >
              {members.map((item) => tile(item, movesOf(item)))}
            </ParticipantGroup>
          );
        })}
        <div className="realm-participant-groups__more">
          <Button icon="plus" disabled={full} onClick={() => setPicking(true)}>
            {t.add}
          </Button>
          {full && <p className="text-2xs text-fg-secondary">{formatMessage(t.full, { max: FACTIONS_MAX })}</p>}
        </div>
      </div>

      {(own || pairs.length > 1) && pairs.length > 0 && (
        <section className="space-y-2" aria-labelledby="participant-relations">
          <h3 id="participant-relations" className="realm-fight-heading">
            {t.whoToWhom}
          </h3>
          <ul className="realm-surface realm-list-rule">
            {pairs.map(([a, b]) => {
              const relation = relationInDraft(board, a, b);
              const text = formatMessage(t.relationBetween, { a: nameOf(a), b: nameOf(b) });
              return (
                <li key={`${a.id}|${b.id}`} className="realm-participant-relation">
                  <span className="min-w-0 flex-1">{text}</span>
                  <ActionMenu
                    label={`${text}: ${t.relations[relation]}`}
                    trigger={{ icon: 'chevron-down', className: relation === 'hostile' ? 'realm-btn realm-btn--danger' : 'realm-btn', text: t.relations[relation] }}
                    items={FACTION_RELATIONS.map((item) => ({ id: item, label: t.relations[item], selected: item === relation, onSelect: () => setRelation(a, b, item) }))}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {open && (
        <FactionEditor
          dictionary={dictionary}
          campaignId={sources.campaignId}
          faction={open}
          onFaction={(changed) => commit((current) => ({ ...current, factions: current.factions.map((item) => (item.id === changed.id ? changed : item)) }))}
          onRemove={open === ours ? undefined : () => remove(open.id)}
          onClose={() => setEditing(null)}
        />
      )}
      {picking && <FactionPicker {...sources} dictionary={dictionary} factions={factions} participants={board.participants} onPick={take} onCreate={create} onClose={() => setPicking(false)} />}
    </div>
  );
}
