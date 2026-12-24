/**
 * The items a text item can be exchanged for (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3 and 7): the rules
 * items and every item of the campaign, also those players don't know yet.
 * Such an item is opened to everyone only when it is really exchanged;
 * until then nothing about it leaves the DM roles.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { characterContentSources, setCharacterOption } from '../campaignContent/characterContent';
import { loadCampaignLibrary, updateRulesetManifest } from '../campaignContent/library';
import { reconcileUnlocks } from '../campaignContent/unlocks';
import type { CampaignContext } from '../characters/campaignCheck';
import { createRulesContent, type ContentSource, type RulesContent } from '../rules/srd521/content';
import { parseContentRef } from '../srd/content';
import { CARD_RARITIES, cardRarity } from './cards';
import type { SuggestCandidate } from './suggest';

export interface ExchangeItems {
  content: RulesContent;
  /** Content ids not everyone may use yet; `secret`: not everyone even sees them */
  closed: ReadonlyMap<string, 'locked' | 'secret'>;
}

export function exchangeItems(sources: readonly ContentSource[], context: Pick<CampaignContext, 'library' | 'revisions'>): ExchangeItems {
  const { manifest } = context.library.ruleset;
  const options = { ...manifest.characterOptions };
  const closed = new Map<string, 'locked' | 'secret'>();
  const rows = context.library.entries.map((row) => {
    // A variant stands in for its rules item already
    if (row.kind !== 'item' || parseContentRef(row.payload.lineageId)?.source === 'srd') return row;
    const secret = row.visibility !== 'party';
    if (secret || options[row.id]?.scope !== 'all') closed.set(row.id, secret ? 'secret' : 'locked');
    options[row.id] = { ...options[row.id], scope: 'all' };
    return secret ? { ...row, visibility: 'party' as const } : row;
  });
  return { content: createRulesContent(characterContentSources(sources, { ...manifest, characterOptions: options }, rows, context.revisions, { characterId: null, partyIds: [] })), closed };
}

/** How far an item is from the players; null when everyone may use it */
export function closedState(items: ExchangeItems, ref: string): 'locked' | 'secret' | null {
  const parsed = parseContentRef(ref);
  return parsed?.source === 'campaign' ? (items.closed.get(parsed.contentId) ?? null) : null;
}

/**
 * Lets everyone in the campaign see and use the item, so whoever carries it
 * can read it, also after a trade. Resolves with its reference at the
 * revision everyone can open.
 */
export async function openItemToAll(campaignId: string, keys: CampaignKeys, identity: Identity, context: CampaignContext, ref: string): Promise<string> {
  const parsed = parseContentRef(ref);
  if (parsed?.source !== 'campaign') return ref;
  const id = parsed.contentId;
  await updateRulesetManifest(campaignId, keys, identity, context.library.ruleset, (manifest) => setCharacterOption(manifest, [id], { ...manifest.characterOptions[id], scope: 'all' }));
  await reconcileUnlocks(campaignId, keys, identity);
  const row = (await loadCampaignLibrary(campaignId, keys, identity)).entries.find((entry) => entry.id === id);
  if (!row || row.visibility !== 'party') throw new Error('item-not-opened');
  return `campaign:${id}@${row.handle.revision}`;
}

/** Candidates for the suggestions, with their names and descriptions in every language stored */
export function suggestCandidates(items: ExchangeItems, carried: ReadonlySet<string>): SuggestCandidate[] {
  const carriedIds = new Set(
    [...carried].flatMap((ref) => {
      const parsed = parseContentRef(ref);
      return parsed?.source === 'campaign' ? [parsed.contentId] : [];
    }),
  );
  return items.content.list('item').map((entry) => {
    const parsed = parseContentRef(entry.ref);
    return {
      ref: entry.ref,
      names: textsOf(entry.name),
      texts: textsOf(entry.description),
      rarity: CARD_RARITIES.indexOf(cardRarity(entry.data)),
      ...(entry.data.cost !== undefined && { cost: entry.data.cost }),
      unused: parsed?.source === 'campaign' && !carriedIds.has(parsed.contentId),
    };
  });
}

const textsOf = (text: object | undefined): string[] => Object.values(text ?? {}).filter((value): value is string => typeof value === 'string' && value !== '');
