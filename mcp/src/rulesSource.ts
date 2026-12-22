/**
 * Rules content for the character tools: the SRD, and in a campaign the SRD
 * as the campaign changed it plus what the DM unlocked, exactly as the
 * character wizard offers it (`characterContentSources`; plan
 * 20261222_plan_assistant_reading_and_book_content.md, step 5).
 */
import { fetchWizardSources } from '../../src/lib/srd/wizardSources';
import { createRulesContent, type RulesContent } from '../../src/lib/rules/srd521/content';
import { loadCampaignLibrary } from '../../src/lib/campaignContent/library';
import { characterContentSources } from '../../src/lib/campaignContent/characterContent';
import { fetchMemberships, partiesOf } from '../../src/lib/campaign/parties';
import type { OpenCampaign } from './session';

let sourcesCache: ReturnType<typeof fetchWizardSources> | null = null;
export const srdSources = (): ReturnType<typeof fetchWizardSources> =>
  (sourcesCache ??= fetchWizardSources('all').catch((err: unknown) => {
    sourcesCache = null;
    throw err;
  }));

let contentCache: Promise<RulesContent> | null = null;
export function srdContent(): Promise<RulesContent> {
  contentCache ??= srdSources()
    .then((sources) => createRulesContent(sources))
    .catch((err: unknown) => {
      contentCache = null;
      throw err;
    });
  return contentCache;
}

/** What a character may use in the campaign; without a character what is unlocked for all */
export async function campaignContent(open: OpenCampaign, characterId: string | null): Promise<RulesContent> {
  const [sources, library, memberships] = await Promise.all([
    srdSources(),
    loadCampaignLibrary(open.summary.id, open.keys, open.identity),
    characterId ? fetchMemberships(open.summary.id) : Promise.resolve([]),
  ]);
  const revisions = new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]));
  const scope = { characterId, partyIds: characterId ? partiesOf(characterId, memberships, true) : [] };
  return createRulesContent(characterContentSources(sources, library.ruleset.manifest, library.entries, revisions, scope));
}
