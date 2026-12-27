/**
 * The campaign's own rules a DM browser needs before it decides about goods
 * by itself (shop orders, transfers): currencies, item conditions and rules
 * content. While one of them can't be read (after a change of a campaign key,
 * until this browser holds the new one), standing in with the SRD would give
 * wrong prices and holdings, so the automats wait. No browser decides on
 * half of what it needs (`incompleteHolders` says the same for the ledger).
 */
import type { CampaignLibrary } from '../campaignContent/library';
import { loadCampaignContext, type CampaignContext } from '../characters/campaignContext';
import type { Identity } from '../crypto/identity';
import { loadConditionSettings } from '../items/conditionStore';
import type { ConditionSettings } from '../items/conditions';
import { defaultCurrencyBook, type CurrencyBook } from './currency';
import { loadCurrencyBook } from './currencyStore';
import type { CampaignKeys } from './keys';

export interface DecisionRules {
  book: CurrencyBook;
  conditions: ConditionSettings | null;
  /** Null when the rules content could not be loaded */
  context: CampaignContext | null;
  /** Currencies or conditions can't be read: nothing can be priced or counted */
  unreadable: boolean;
  /** Rules content or the campaign key is missing, so no sheet can be derived in full */
  contentMissing: boolean;
}

/**
 * Whether this browser may decide about goods by itself: only with both keys.
 * Without the campaign key the rules of the campaign stay closed, and it
 * can't tell in every case what it is missing.
 */
export const decidesAlone = ({ keys, dmKeypair }: Pick<CampaignKeys, 'keys' | 'dmKeypair'>): boolean => dmKeypair !== null && keys.campaign !== undefined;

/** Rows whose key hasn't arrived; damaged ones stay as they are and hold up nobody */
const missesKeys = (library: Pick<CampaignLibrary, 'unreadable'>): boolean => library.unreadable.some((row) => row.reason === 'no-key');

export async function loadDecisionRules(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<DecisionRules> {
  const failed = (what: string) => (err: unknown) => {
    console.error(`[inventory] Loading the ${what} failed:`, err);
    return null;
  };
  const [currencies, conditions, context] = await Promise.all([
    loadCurrencyBook(campaignId, keys, identity).catch(failed('currencies')),
    loadConditionSettings(campaignId, keys, identity).catch(failed('item conditions')),
    loadCampaignContext(campaignId, keys, identity).catch(failed('rules content')),
  ]);
  return {
    book: currencies?.book ?? defaultCurrencyBook(),
    conditions: conditions?.settings ?? null,
    context,
    unreadable: !currencies || currencies.unreadable || !conditions || conditions.unreadable,
    contentMissing: !keys.keys.campaign || !context || missesKeys(context.library),
  };
}

/**
 * Whether a character's choices lead to rules content that is there but can't
 * be read: chosen directly, as the campaign's variant of an SRD entry, or
 * named by content chosen. Its sheet then lacks something.
 */
export function buildUnreadable(build: unknown, { entries, ruleset, unreadable }: Pick<CampaignLibrary, 'entries' | 'ruleset' | 'unreadable'>): boolean {
  if (unreadable.length === 0) return false;
  const variants = Object.entries(ruleset.manifest.overrides);
  const seen = new Set<string>();
  const texts = [JSON.stringify(build)];
  for (let text = texts.pop(); text !== undefined; text = texts.pop()) {
    const used = (id: string) => text!.includes(id) || variants.some(([ref, variant]) => variant === id && text!.includes(`"${ref}"`));
    if (unreadable.some((row) => used(row.id))) return true;
    for (const entry of entries) {
      if (seen.has(entry.id) || !used(entry.id)) continue;
      seen.add(entry.id);
      texts.push(JSON.stringify(entry.payload.data));
    }
  }
  return false;
}

/** Whether one of these items is campaign content that is there but can't be read */
export const itemsUnreadable = ({ context }: Pick<DecisionRules, 'context'>, refs: readonly string[]): boolean => {
  const own = refs.flatMap((ref) => (ref.startsWith('campaign:') ? [ref.slice('campaign:'.length).split('@')[0]] : []));
  return own.length > 0 && (!context || context.library.unreadable.some((row) => own.includes(row.id)));
};
