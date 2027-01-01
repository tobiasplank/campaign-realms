/**
 * What a fight needs of its NPCs: their combat values, and the gear of their
 * stat block, which they get when it begins, and again before their loot is
 * worked out (plan 20261229_plan_npc_like_characters.md, phase 5). Loaded
 * late: the encounter pages have no room for it.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/closing';
import '../../i18n/parts/encounters';
import '../../i18n/parts/npcPage';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { npcRulesContent } from '../../lib/encounters/npcCombat';
import { loadNpcCombatStats, type NpcCombatInput } from '../../lib/encounters/npcCombatStats';
import { sourceKey, type CombatStats } from '../../lib/encounters/sources';
import { fillGear } from '../../lib/npcs/carry';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { formatMessage } from '../../lib/ui/format';

export interface NpcFightStats {
  stats: ReadonlyMap<string, CombatStats>;
  /** What to tell about NPCs whose values can't be right, so they count only once a DM confirmed them */
  unconfirmed?: string;
}

export async function loadFightStats(dictionary: TranslationDictionary, names: ReadonlyMap<string, string>, input: NpcCombatInput): Promise<NpcFightStats> {
  const waiting = new Set<string>();
  const stats = await loadNpcCombatStats({ ...input, onUnconfirmed: (npcId) => waiting.add(npcId) });
  if (waiting.size === 0) return { stats };
  const npcs = [...waiting].map((id) => ({ id, name: names.get(sourceKey('npc', id)) ?? dictionary.encounters.unknownParticipant }));
  const { namedWithDoubts } = await import('../campaign/former/npcDoubts');
  const doubted = await namedWithDoubts(input.campaignId, npcs, input.keys, input.identity, dictionary, input.locale);
  const { former } = dictionary.closing;
  if (doubted) return { stats, unconfirmed: formatMessage(former.npcFightValues, { names: doubted }) };
  return { stats, unconfirmed: formatMessage(former.npcFight, { names: new Intl.ListFormat(input.locale, { type: 'conjunction' }).format(npcs.map(({ name }) => name)) }) };
}

export const fillFightGear = (campaignId: string, keys: CampaignKeys, identity: Identity, sources: readonly ContentSource[], dictionary: TranslationDictionary, npcIds: readonly string[]): Promise<void> =>
  fillGear(campaignId, keys, identity, npcIds, () => npcRulesContent(campaignId, keys, identity, sources), dictionary.npcPage.gearReason);
