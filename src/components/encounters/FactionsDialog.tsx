/**
 * DM roles change how the factions of a running fight stand to each other, or
 * reveal a hidden one (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). Changes are
 * sent together; what concerns a hidden faction stays with the DM roles.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { relateEvent, revealFaction } from '../../lib/encounters/factionState';
import { relationOf, withRelation, type RelationEntry } from '../../lib/encounters/factions';
import { ownFaction, type EncounterState, type FightFaction } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import FactionBadge from './FactionBadge';
import RelationRow from './RelationRow';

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
  const row = (a: FightFaction, b: FightFaction, own: boolean) => {
    const text = own ? b.name : formatMessage(t.relationBetween, { a: a.name, b: b.name });
    return <RelationRow key={`${a.id} ${b.id}`} dictionary={dictionary} factions={own ? [b] : [a, b]} text={text} label={text} value={relationOf(relations, a, b)} onChange={(relation) => setRelations((current) => withRelation(current, { a: a.id, b: b.id, relation }))} />;
  };
  const hidden = state.factions.filter((item) => item.hidden);

  return (
    <Dialog
      open
      size="lg"
      icon="flag"
      title={t.title}
      description={t.dialogHint}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon="check" busy={busy} disabled={locked || changed.length === 0} onClick={() => void apply()}>
            {t.apply}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {ours && others.length > 0 && (
          <section className="space-y-3" aria-labelledby="factions-ours">
            <h3 id="factions-ours" className="font-serif text-sm font-semibold text-fg-secondary">
              {formatMessage(t.relationTo, { name: ours.name })}
            </h3>
            {others.map((other) => row(ours, other, true))}
          </section>
        )}
        {pairs.length > 0 && (
          <section className="space-y-3" aria-labelledby="factions-among">
            <h3 id="factions-among" className="font-serif text-sm font-semibold text-fg-secondary">
              {t.among}
            </h3>
            {pairs.map(([a, b]) => row(a, b, false))}
          </section>
        )}
        {hidden.map((faction) => (
          <div key={faction.id} className="flex flex-wrap items-center gap-3">
            <FactionBadge faction={faction} />
            <span className="min-w-32 flex-1">
              <span className="block break-words text-sm font-semibold text-fg">{faction.name}</span>
              <span className="block text-2xs text-fg-muted">{t.dialogHidden}</span>
            </span>
            <Button size="sm" variant="secondary" icon="eye" disabled={locked} onClick={() => void onSend(revealFaction(state, faction.id))}>
              {t.reveal}
            </Button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
