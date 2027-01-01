/**
 * Writing changed values back to the creature of the campaign an NPC was made
 * from (plan 20261229_plan_npc_like_characters.md, phase 4). DM roles only;
 * SRD creatures are never written to ([DOM-SRD-OVERLAY]). Other NPCs made
 * from it keep their values and are told on their page.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent } from '../campaignContent/client';
import { LIBRARY_CONTENT } from '../campaignContent/kinds';
import { loadCampaignLibrary, saveWithRetry } from '../campaignContent/library';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import type { MonsterData } from '../srd/schema';
import { openNpcSection, openNpcSectionWith } from './client';
import { withoutUses } from './blockUses';
import { valuesPrint } from './given';
import { npcsWithBase } from './secretStore';
import { parseNpcStatBlockSheet } from './statBlock';
import type { NpcBase } from './secret';
import { baseOf, campaignTemplate, changedTemplate, type TemplateLibrary } from './template';
import type { NpcListResponse } from './wire';

/** Somebody changed or deleted the creature since it was shown */
export class TemplateMoved extends Error {
  override name = 'TemplateMoved';
}

/**
 * Gives the creature these values; its name stays. `shown` is the
 * fingerprint of the values the DM decided about. A second try after a later
 * step failed finds them stored and writes nothing.
 */
export async function saveTemplate(campaignId: string, ref: string, values: MonsterData, shown: string, keys: CampaignKeys, identity: Identity): Promise<string> {
  const data = withoutUses(values);
  const library = await loadCampaignLibrary(campaignId, keys, identity);
  const found = campaignTemplate(ref, library);
  const entry = found && library.entries.find((row) => row.id === found.id);
  if (!entry) throw new TemplateMoved();
  const [print, now] = await Promise.all([valuesPrint(data), valuesPrint(found.data)]);
  if (now === print) return print;
  if (now !== shown) throw new TemplateMoved();
  // Storing would sign the whole creature, which nobody reads here
  if (!mayUse(entry.handle)) throw new Error('creature not confirmed');
  const payload = { ...entry.payload, data: found.kind === 'commoner' ? { ...entry.payload.data, statBlock: data } : data };
  await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId, kind: entry.kind, visibility: entry.handle.visibility, payload, previous: entry.handle }, keys, identity));
  return print;
}

/** `changedTemplate` while the page stays open: only the creature is opened, not the whole library */
export async function changedNow(campaignId: string, base: NpcBase, keys: CampaignKeys, identity: Identity): Promise<Awaited<ReturnType<typeof changedTemplate>>> {
  const records = await fetchCampaignContent(campaignId, ['creature', 'commoner']);
  const entries: TemplateLibrary['entries'][number][] = [];
  // A commoner has its name in a row of its own
  for (let id: unknown = base.ref.slice('campaign:'.length); typeof id === 'string'; ) {
    const record = records.find((row) => row.id === id);
    const opened = record && (await openCampaignContent(LIBRARY_CONTENT, record, keys, identity));
    if (!opened?.ok || (opened.value.kind !== 'creature' && opened.value.kind !== 'commoner')) break;
    entries.push({ id: record!.id, kind: opened.value.kind, visibility: record!.visibility, payload: opened.value.payload });
    id = entries.length === 1 ? opened.value.payload.data.profile : undefined;
  }
  return changedTemplate(base, { entries });
}

/** Names of the other NPCs that still have values of this creature; one that can't be read is left out */
export async function npcsLike(campaignId: string, ref: string, except: string, list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<string[]> {
  const noted = new Map((await npcsWithBase(campaignId, ref, keys, identity)).map(({ npcId, base }) => [npcId.toLowerCase(), base]));
  const names = await Promise.all(
    list.records.map(async (record) => {
      const base = record.id === except || record.settings.combat !== 'statblock' ? undefined : noted.get(record.id.toLowerCase());
      if (!base) return '';
      const [card, sheet] = await Promise.all([openNpcSection(record, 'card', list, keys, identity).catch(() => null), openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity).catch(() => null)]);
      return card?.ok && sheet?.ok && baseOf(sheet.value, base) ? card.value.name : '';
    }),
  );
  return names.filter(Boolean);
}
