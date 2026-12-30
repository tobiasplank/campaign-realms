/**
 * DM roles change how the factions of a running fight stand to each other, or
 * reveal a hidden one (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). Changes are
 * sent together; what concerns a hidden faction stays with the DM roles.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import PictureRow from '../base/PictureRow';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { relateEvent, revealFaction } from '../../lib/encounters/factionState';
import { FACTION_RELATIONS, relationOf, withRelation, type RelationEntry } from '../../lib/encounters/factions';
import { ownFaction, type EncounterState, type FightFaction } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import FactionBadge from './FactionBadge';
import '../../styles/fight.css';

interface FactionsDialogProps {
  dictionary: TranslationDictionary;
  /** The whole state, hidden factions included */
  state: EncounterState;
  /** Sends right now */
  busy: boolean;
  /** Nothing can be sent */
  locked: boolean;
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
  onClose: () => void;
}

export default function FactionsDialog({ dictionary, state, busy, locked, onSend, onClose }: FactionsDialogProps) {
  const t = dictionary.encounters.factions;
  const [relations, setRelations] = useState<RelationEntry[]>(state.relations);
  const ours = ownFaction(state);
  // Relations of a faction nobody belongs to would change nothing
  const others = state.factions.filter((item) => item.id !== ours?.id && state.combatants.some((member) => member.faction?.id === item.id));
  const pairs = others.flatMap((a, index) => others.slice(index + 1).map((b) => [a, b] as const));
  const all = [...(ours ? others.map((other) => [ours, other] as const) : []), ...pairs];
  const changed = all.filter(([a, b]) => relationOf(relations, a, b) !== relationOf(state.relations, a, b));

  const apply = async () => {
    if (await onSend(changed.map(([a, b]) => relateEvent(state, a.id, b.id, relationOf(relations, a, b))))) onClose();
  };
  const inFight = (faction: FightFaction) => {
    const standing = state.combatants.filter((item) => item.faction?.id === faction.id && item.health !== 'defeated').length;
    return standing === 0 ? t.allDefeated : formatMessage(standing === 1 ? t.inFight.one : t.inFight.many, { count: standing });
  };

  return (
    <Dialog
      open
      title={t.title}
      description={t.dialogHint}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button variant="primary" busy={busy} disabled={locked || changed.length === 0} onClick={() => void apply()}>
            {t.apply}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {[...(ours ? [ours] : []), ...others].map((faction) => (
            <PictureRow
              key={faction.id}
              picture={<FactionBadge faction={faction} size="lg" />}
              name={faction.name}
              detail={faction.hidden ? t.dialogHidden : inFight(faction)}
              end={
                faction.hidden && (
                  <Button size="sm" disabled={locked} onClick={() => void onSend(revealFaction(state, faction.id))}>
                    {t.reveal}
                  </Button>
                )
              }
            />
          ))}
        </ul>
        {all.map(([a, b]) => {
          const text = formatMessage(t.relationBetween, { a: a.name, b: b.name });
          return (
            <div key={`${a.id} ${b.id}`} className="space-y-2">
              <h3 className="realm-fight-heading">{text}</h3>
              <SegmentedControl className="realm-relation" label={text} value={relationOf(relations, a, b)} options={FACTION_RELATIONS.map((relation) => ({ value: relation, label: t.relations[relation] }))} onChange={(relation) => setRelations((current) => withRelation(current, { a: a.id, b: b.id, relation }))} />
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
