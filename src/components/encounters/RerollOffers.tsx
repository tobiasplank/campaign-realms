/**
 * Homebrew re-rolls in a running encounter (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, M9): the
 * reader's own characters may re-roll the d20 of their own attack or save,
 * or of an attack against them, while its outcome waits. The owner's
 * browser rolls, applies the trait's keep rule, sends the `reroll` event and
 * spends the use in the play state. Where the player picks the die, the roll
 * is stored first and the pick follows as a second event, so an offer
 * survives a reload with both dice.
 */
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/fightField';
import type { RerollEvent } from '../../lib/encounters/events';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { AttackRecord, Combatant } from '../../lib/encounters/state';
import { cryptoRng, type Rng } from '../../lib/play/dice';
import { keptDie, rerollChoices, spendReroll, type RerollChoice } from '../../lib/play/rerolls';
import { localize } from '../../lib/srd/content';
import type { RerollRoll } from '../../lib/srd/schema';
import type { Say } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import type { OwnPlay } from './CharacterLink';
import '../../styles/fight.css';

interface RerollOffersProps {
  dictionary: TranslationDictionary;
  lang: string;
  records: readonly AttackRecord[];
  combatants: readonly Combatant[];
  /** Whether the reader owns the combatant */
  mine: (item: Combatant) => boolean;
  pcSheets: ReadonlyMap<string, DerivedSheet>;
  ownPlay: ReadonlyMap<string, OwnPlay>;
  say: Say;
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
  /** The die rolled for it, while the player still picks (`choose` traits) */
  rolled: number | null;
}

export default function RerollOffers({ dictionary, lang, records, combatants, mine, pcSheets, ownPlay, say, busy, onSend, rng = cryptoRng }: RerollOffersProps) {
  const t = dictionary.fightField.reroll;
  const find = (pid: string) => combatants.find((item) => item.pid === pid);

  const offers: Offer[] = [];
  const consider = (record: AttackRecord, pid: string, whose: 'own' | 'against', roll: RerollRoll, old: number | null | undefined) => {
    const item = find(pid);
    if (!item?.characterId || !mine(item) || old === null || old === undefined) return;
    const done = record.rerolls?.find((entry) => entry.pid === pid);
    const offer = { key: `${record.seq}:${record.target}:${pid}`, record, pid, characterId: item.characterId, whose, roll, old };
    if (done) {
      if (done.keep === 'open') offers.push({ ...offer, choices: [], rolled: done.die });
      return;
    }
    const traits = pcSheets.get(item.characterId)?.sheet.traits?.rerolls ?? [];
    const play = ownPlay.get(item.characterId);
    if (traits.length === 0 || !play) return;
    const choices = rerollChoices(traits, play.state, play.limits, roll, whose);
    if (choices.length > 0) offers.push({ ...offer, choices, rolled: null });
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

  const eventOf = ({ record, pid }: Offer, die: number, keep: RerollEvent['keep']): RerollEvent => ({ t: 'reroll', attack: record.seq, target: record.target, pid, die, keep });
  const reroll = async (offer: Offer, { trait }: RerollChoice) => {
    const play = ownPlay.get(offer.characterId);
    if (!play || !spendReroll(play.state, play.limits, trait)) return;
    const die = rng(20);
    const stored = await onSend(eventOf(offer, die, trait.keep === 'choose' ? 'open' : keptDie(trait.keep, offer.whose, offer.old, die)));
    if (!stored) return;
    play.update((now) => spendReroll(now, play.limits, trait) ?? now);
    play.storeNow();
  };

  const label = ({ pid, record, roll, whose, old }: Offer) => say(roll === 'save' ? t.save : whose === 'against' ? t.against : t.own, { name: pid, target: record.target, attacker: record.pid }, { action: record.name, die: old });

  return (
    <section className="space-y-2" aria-labelledby="reroll-offers">
      <h3 id="reroll-offers" className="realm-fight-heading">
        {t.title}
      </h3>
      <ul className="realm-surface realm-list-rule realm-fight-states">
        {offers.map((offer) => (
          <li key={offer.key} className="flex-wrap">
            <span className="min-w-0 flex-1 text-fg">{label(offer)}</span>
            {offer.rolled !== null ? (
              <span className="flex w-full flex-wrap items-center gap-x-4 gap-y-1" aria-live="polite">
                <span className="w-full text-xs text-fg-secondary sm:w-auto">{formatMessage(t.rolled, { die: offer.rolled })}</span>
                {([['new', offer.rolled], ['old', offer.old]] as const).map(([keep, die]) => (
                  <Button key={keep} size="sm" disabled={busy} onClick={() => void onSend(eventOf(offer, offer.rolled ?? die, keep))}>
                    {formatMessage(t.keep, { die })}
                  </Button>
                ))}
              </span>
            ) : (
              offer.choices.map((choice) => (
                <Button key={choice.trait.use} size="sm" icon="dices" disabled={busy} onClick={() => void reroll(offer, choice)}>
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
