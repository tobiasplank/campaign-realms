/**
 * Homebrew re-rolls in a running encounter (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, M9): the
 * reader's own characters may re-roll the d20 of their own attack or save,
 * or of an attack against them, while its outcome waits. The owner's
 * browser rolls, applies the trait's keep rule (or asks which die counts),
 * sends the `reroll` event and spends the use in the play state.
 */
import { useState } from 'react';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import type { RerollEvent } from '../../lib/encounters/events';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { AttackRecord, Combatant } from '../../lib/encounters/state';
import { cryptoRng, type Rng } from '../../lib/play/dice';
import { keptDie, rerollChoices, spendReroll, type RerollChoice } from '../../lib/play/rerolls';
import { localize } from '../../lib/srd/content';
import type { RerollRoll } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';
import type { OwnPlay } from './CharacterLink';

interface RerollOffersProps {
  dictionary: TranslationDictionary;
  lang: string;
  records: readonly AttackRecord[];
  combatants: readonly Combatant[];
  /** Whether the reader owns the combatant */
  mine: (item: Combatant) => boolean;
  pcSheets: ReadonlyMap<string, DerivedSheet>;
  ownPlay: ReadonlyMap<string, OwnPlay>;
  busy: boolean;
  /** Sends the event; resolves to whether it was stored */
  onSend: (event: RerollEvent) => Promise<boolean>;
  rng?: Rng;
}

interface Offer {
  key: string;
  record: AttackRecord;
  /** The character using its trait */
  pid: string;
  characterId: string;
  whose: 'own' | 'against';
  roll: RerollRoll;
  old: number;
  choices: RerollChoice[];
}

/** A rolled die waiting for the player's pick (`choose` traits) */
interface Picking {
  key: string;
  choice: RerollChoice;
  die: number;
}

export default function RerollOffers({ dictionary, lang, records, combatants, mine, pcSheets, ownPlay, busy, onSend, rng = cryptoRng }: RerollOffersProps) {
  const t = dictionary.encounters.attack.reroll;
  const [picking, setPicking] = useState<Picking | null>(null);
  const find = (pid: string) => combatants.find((item) => item.pid === pid);
  const nameOf = (pid: string) => find(pid)?.name ?? dictionary.cockpitChat.encounter.someone;

  const offers: Offer[] = [];
  const consider = (record: AttackRecord, pid: string, whose: 'own' | 'against', roll: RerollRoll, old: number | null | undefined) => {
    const item = find(pid);
    if (!item?.characterId || !mine(item) || old === null || old === undefined || record.rerolls?.some((entry) => entry.pid === pid)) return;
    const traits = pcSheets.get(item.characterId)?.sheet.traits?.rerolls ?? [];
    const play = ownPlay.get(item.characterId);
    if (traits.length === 0 || !play) return;
    const choices = rerollChoices(traits, play.state, play.limits, roll, whose);
    if (choices.length > 0) offers.push({ key: `${record.seq}:${record.target}:${pid}`, record, pid, characterId: item.characterId, whose, roll, old, choices });
  };
  for (const record of records) {
    if (record.outcome !== 'pending') continue;
    if (record.kind === 'attack') {
      consider(record, record.pid, 'own', 'attack', record.natural);
      consider(record, record.target, 'against', 'attack', record.natural);
    } else if (record.kind === 'save') {
      consider(record, record.target, 'own', 'save', record.save?.natural);
    }
  }
  if (offers.length === 0) return null;

  const finish = async (offer: Offer, choice: RerollChoice, die: number, keep: 'new' | 'old') => {
    const play = ownPlay.get(offer.characterId);
    if (!play || !spendReroll(play.state, play.limits, choice.trait)) return;
    const stored = await onSend({ t: 'reroll', attack: offer.record.seq, target: offer.record.target, pid: offer.pid, die, keep });
    if (stored) play.update((now) => spendReroll(now, play.limits, choice.trait) ?? now);
    setPicking(null);
  };
  const reroll = (offer: Offer, choice: RerollChoice) => {
    const die = rng(20);
    if (choice.trait.keep === 'choose') {
      setPicking({ key: offer.key, choice, die });
      return;
    }
    void finish(offer, choice, die, keptDie(choice.trait.keep, offer.whose, offer.old, die));
  };

  const label = (offer: Offer) => {
    const values = { name: nameOf(offer.pid), action: offer.record.name, target: nameOf(offer.record.target), attacker: nameOf(offer.record.pid), die: offer.old };
    return formatMessage(offer.roll === 'save' ? t.save : offer.whose === 'against' ? t.against : t.own, values);
  };

  return (
    <section className="space-y-2 rounded-lg border border-line-gold bg-surface-sunken p-3" aria-labelledby="reroll-offers">
      <h3 id="reroll-offers" className="text-2xs font-semibold uppercase tracking-wider text-accent">
        {t.title}
      </h3>
      <ul className="space-y-2">
        {offers.map((offer) => (
          <li key={offer.key} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 text-fg">{label(offer)}</span>
            {picking?.key === offer.key ? (
              <span className="flex flex-wrap items-center gap-2" aria-live="polite">
                <span className="text-xs text-fg-secondary">{formatMessage(t.rolled, { die: picking.die })}</span>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void finish(offer, picking.choice, picking.die, 'new')}>
                  {formatMessage(t.keep, { die: picking.die })}
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void finish(offer, picking.choice, picking.die, 'old')}>
                  {formatMessage(t.keep, { die: offer.old })}
                </Button>
              </span>
            ) : (
              offer.choices.map((choice) => (
                <Button key={choice.trait.use} size="sm" variant="secondary" icon="dices" disabled={busy || picking !== null} onClick={() => reroll(offer, choice)}>
                  {formatMessage(t.use, { trait: localize(choice.trait.name, lang, ['en']), left: choice.left })}
                </Button>
              ))
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
