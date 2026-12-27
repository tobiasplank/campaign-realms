/**
 * What a campaign holds for its characters (plan section 7.11): its content
 * with revisions and the party memberships, and from these the rules content
 * one character may use. Apart from the checks (campaignCheck.ts), whose
 * rules engine pages that only show names of content don't need.
 */
import { loadCampaignLibrary } from '../campaignContent/library';
import { characterContentSources } from '../campaignContent/characterContent';
import { fetchMemberships, partiesOf, type PartyMembership } from '../campaign/parties';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { createRulesContent, type ContentSource, type RulesContent } from '../rules/srd521/content';

export interface CampaignContext {
  library: Awaited<ReturnType<typeof loadCampaignLibrary>>;
  memberships: PartyMembership[];
  revisions: Map<string, number>;
}

export async function loadCampaignContext(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<CampaignContext> {
  const [library, memberships] = await Promise.all([loadCampaignLibrary(campaignId, keys, identity), fetchMemberships(campaignId)]);
  return { library, memberships, revisions: new Map(library.entries.map((entry) => [entry.id, entry.handle.revision])) };
}

/** The rules content one character may use */
export function contentForCharacter(sources: ContentSource[], context: CampaignContext, characterId: string): RulesContent {
  const partyIds = partiesOf(characterId, context.memberships, true);
  return createRulesContent(
    characterContentSources(sources, context.library.ruleset.manifest, context.library.entries, context.revisions, { characterId, partyIds }),
  );
}
