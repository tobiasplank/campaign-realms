/**
 * Repair offers at the table (src/lib/items/repairOffers.ts, plan
 * 20261215_plan_play_streams_and_casting.md, phase R):
 * - `RepairLinkContext`: campaign, character and identity of the own
 *   character in a campaign; the repair dialog sends offers through it;
 * - `useRepairOffers`: runs in the browser of the character's owner and
 *   plays both sides. As target it shows offers, answers them and books the
 *   repair (cantrips at once, leveled spells once the caster released them);
 *   as caster it spends the slot when an accepted answer arrives, releases
 *   the offer, and tells every answer. Nothing is spent before the target
 *   chose an item.
 * - `RepairOffersContext`: the caster's waiting offers for the spell cards.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/items';
import type { Identity } from '../../lib/crypto/identity';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { castAnnouncement } from '../../lib/campaign/rollAnnounce';
import { repairPowerOf, type RepairOption, type RepairSpell } from '../../lib/items/care';
import {
  answerRepairOffer,
  deleteRepairOffers,
  fetchRepairOffers,
  openRepairAnswer,
  openRepairOffer,
  releaseRepairOffer,
  repairAnswerBody,
  repairOfferBody,
  repairOfferStep,
  sendRepairOffer,
  type StoredRepairOffer,
} from '../../lib/items/repairOffers';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { CastWay } from '../../lib/play/spellbook';
import type { RulesLabels } from './labels';
import type { ItemCare } from './useItemCare';
import { useRollStream, useStreamCharacterName } from '../play/RollStream';

export interface RepairLink {
  campaignId: string;
  characterId: string;
  identity: Identity;
}

export const RepairLinkContext = createContext<RepairLink | null>(null);
export const useRepairLink = () => useContext(RepairLinkContext);

/** An offer waiting for the owner's choice */
export interface OpenRepairOffer {
  id: string;
  caster: string;
  spell: RepairSpell;
}

/** An offer the caster sent that waits for an answer */
export interface SentRepairOffer {
  id: string;
  spell: string;
  target: string;
}

export interface RepairChoice {
  ref: string;
  condition: string;
  name: string;
  option: RepairOption;
}

export interface RepairOffers {
  /** Offers waiting for the owner's choice, oldest first */
  incoming: readonly OpenRepairOffer[];
  /** Accepts with an item line (and the spell option for it), or declines with null */
  answer: (offer: OpenRepairOffer, choice: RepairChoice | null) => Promise<void>;
  sent: readonly SentRepairOffer[];
  withdraw: (id: string) => void;
}

export const RepairOffersContext = createContext<RepairOffers | null>(null);
export const useRepairOffersContext = () => useContext(RepairOffersContext);

const OFFER_TABLES = ['character_repair_offers'] as const;

/** Offers a repair to another character of the campaign, sealed with the campaign key; nothing is spent yet */
export async function offerRepair(link: RepairLink, target: { id: string; name: string }, spell: string, level: number, caster: string, cast?: CastWay): Promise<void> {
  const keys = await ensureCampaignKeys(link.campaignId, link.identity);
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) throw new Error('campaign key missing');
  const body = repairOfferBody({ spell, level, from: link.characterId, caster, target: target.name, ...(cast ? { cast } : {}) });
  await sendRepairOffer(campaignKey.key, campaignKey.version, link.campaignId, target.id, body);
}

type WaitingOffer = OpenRepairOffer & { stored: StoredRepairOffer };

export function useRepairOffers({
  link,
  enabled,
  content,
  care,
  labels,
  dictionary,
  spend,
}: {
  link: RepairLink | null;
  /** Only the owner's browser answers and spends */
  enabled: boolean;
  content: RulesContent;
  care: ItemCare | null;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Spends the first way to cast a spell of this character; false when none is left */
  /** Spends exactly the chosen way to cast (offers from before the choice existed: the first one); false when it is used up */
  spend: (spell: string, way?: CastWay) => boolean;
}): RepairOffers {
  const t = dictionary.itemConditions.mending;
  const active = enabled && link !== null && care !== null;
  const stream = useRollStream();
  const character = useStreamCharacterName() ?? t.thisCharacter;
  const [run, setRun] = useState(0);
  const [asks, setAsks] = useState<WaitingOffer[]>([]);
  const [sent, setSent] = useState<SentRepairOffer[]>([]);
  // Steps already taken per offer, so a reload never repeats one
  const done = useRef(new Set<string>());
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(link?.campaignId ?? null, OFFER_TABLES, reload, { enabled: active, throttleMs: 300 });

  // Latest values for the pass, which runs outside render
  const latest = useRef({ care, spend, content, labels, stream, character, t });
  latest.current = { care, spend, content, labels, stream, character, t };

  const running = useRef(false);
  const again = useRef(false);
  const pass = useRef<() => Promise<void>>(async () => {});
  pass.current = async () => {
    if (!active || !link) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      const keys = await ensureCampaignKeys(link.campaignId, link.identity);
      const campaignKey = keys.keys.campaign;
      if (!campaignKey) return;
      const { care: itemCare, spend: spendSpell, content: rules, labels: names, stream: announce, character: self, t: text } = latest.current;
      const stale: string[] = [];
      const waiting: WaitingOffer[] = [];
      const mine: SentRepairOffer[] = [];
      const once = (id: string, step: string) => {
        const key = `${id}:${step}`;
        if (done.current.has(key)) return false;
        done.current.add(key);
        return true;
      };
      for (const stored of await fetchRepairOffers(link.campaignId)) {
        const body = await openRepairOffer(campaignKey.key, campaignKey.version, stored);
        const owner = stored.characterId === link.characterId;
        if (!body) {
          if (owner) stale.push(stored.id);
          continue;
        }
        const caster = body.from === link.characterId;
        if (!owner && !caster) continue;
        const answer = await openRepairAnswer(campaignKey.key, campaignKey.version, stored);
        const spellName = names.entry('spell', body.spell);
        if (owner) {
          const step = repairOfferStep('owner', body, answer, stored.release);
          const power = repairPowerOf(body.spell, rules.get('spell', body.spell)?.data ?? null);
          const spell = power ? { ref: body.spell, level: body.level, power } : null;
          if (step === 'ask') {
            // The power comes from this browser's own rules content, never from the offer
            if (spell) {
              if (!done.current.has(`${stored.id}:answered`)) waiting.push({ id: stored.id, caster: body.caster, spell, stored });
            } else if (once(stored.id, 'decline')) {
              await answerRepairOffer(campaignKey.key, link.campaignId, stored, repairAnswerBody(null));
            }
          } else if (step === 'book' && once(stored.id, 'book')) {
            const line = answer?.line;
            const option = spell && line && itemCare ? itemCare.optionsFor(line.ref, line.condition, spell).find((candidate) => candidate.method === 'spell' && !candidate.tried) : undefined;
            if (line && option && itemCare) {
              await itemCare.repair(line.ref, line.condition, option);
              announce?.(castAnnouncement(spellName, body.level, { character: self, item: answer?.item ?? '', caster: body.caster }));
            } else {
              showToast(formatMessage(text.ownerFailed, { item: answer?.item ?? '', spell: spellName }), 'warning');
            }
            stale.push(stored.id);
          } else if (step === 'no-slot' && once(stored.id, 'no-slot')) {
            showToast(formatMessage(text.ownerNoSlot, { caster: body.caster, spell: spellName, item: answer?.item ?? '' }), 'warning');
            stale.push(stored.id);
          } else if (step === 'expired') {
            stale.push(stored.id);
          }
        }
        if (caster) {
          const step = repairOfferStep('caster', body, answer, stored.release);
          if (step === 'wait' && !answer) {
            mine.push({ id: stored.id, spell: body.spell, target: body.target });
          } else if (step === 'heard' && once(stored.id, 'heard')) {
            showToast(
              answer?.accepted
                ? formatMessage(text.repaired, { character: body.target, item: answer.item ?? '', spell: spellName })
                : formatMessage(text.declined, { character: body.target, spell: spellName }),
              answer?.accepted ? 'success' : 'info',
            );
            stale.push(stored.id);
          } else if (step === 'spend' && once(stored.id, 'spend')) {
            const spent = spendSpell(body.spell, body.cast);
            await releaseRepairOffer(link.campaignId, stored.id, spent ? 'go' : 'no_slot');
            showToast(formatMessage(spent ? text.castSpent : text.noSlot, { character: body.target, item: answer?.item ?? '', spell: spellName }), spent ? 'success' : 'warning');
          } else if (step === 'expired') {
            stale.push(stored.id);
          }
        }
      }
      setAsks(waiting);
      setSent(mine);
      await deleteRepairOffers(link.campaignId, [...new Set(stale)]);
    } catch (err) {
      console.error('[repair] Handling repair offers failed:', err);
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void pass.current();
      }
    }
  };

  useEffect(() => {
    void pass.current();
  }, [active, run]);

  const answer = useCallback<RepairOffers['answer']>(
    async (offer, choice) => {
      const stored = asks.find((entry) => entry.id === offer.id)?.stored;
      if (!link || !stored) return;
      const keys = await ensureCampaignKeys(link.campaignId, link.identity);
      const campaignKey = keys.keys.campaign;
      if (!campaignKey) throw new Error('campaign key missing');
      await answerRepairOffer(campaignKey.key, link.campaignId, stored, repairAnswerBody(choice ? { item: choice.name, line: { ref: choice.ref, condition: choice.condition } } : null));
      done.current.add(`${offer.id}:answered`);
      setAsks((list) => list.filter((entry) => entry.id !== offer.id));
      if (!choice) return;
      const spellName = labels.entry('spell', offer.spell.ref);
      if (offer.spell.level > 0) {
        // The caster's browser spends the slot first; the repair is booked when it releases the offer
        showToast(formatMessage(t.ownerWaiting, { caster: offer.caster, spell: spellName, item: choice.name }));
        return;
      }
      await care?.repair(choice.ref, choice.condition, choice.option);
      stream?.(castAnnouncement(spellName, 0, { character, item: choice.name, caster: offer.caster }));
    },
    [link, asks, labels, t, care, stream, character],
  );

  const withdraw = useCallback(
    (id: string) => {
      if (!link) return;
      setSent((list) => list.filter((entry) => entry.id !== id));
      deleteRepairOffers(link.campaignId, [id])
        .then(() => showToast(t.withdrawn))
        .catch((err) => {
          console.error('[repair] Withdrawing a repair offer failed:', err);
          showToast(t.offerFailed, 'danger');
        });
    },
    [link, t],
  );

  return { incoming: asks, answer, sent, withdraw };
}
