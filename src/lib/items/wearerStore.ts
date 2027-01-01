/**
 * The Dungeon Master's exception to "Only for" (src/lib/items/wearers.ts): the
 * character's id among the named ones of the item. Read and written again
 * when somebody else changed the item in between.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, openCampaignContent, requestContentRow, saveCampaignContent } from '../campaignContent/client';
import { LIBRARY_CONTENT } from '../campaignContent/kinds';
import { saveWithRetry } from '../campaignContent/library';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { parseContentRef } from '../srd/content';
import { parseContentData } from '../srd/schema';
import { withNamedWearer } from './wearerView';

export async function nameWearer(campaignId: string, keys: CampaignKeys, identity: Identity, itemRef: string, characterId: string, on: boolean): Promise<void> {
  const ref = parseContentRef(itemRef);
  if (ref?.source !== 'campaign') throw new Error('not a campaign item');
  for (let attempt = 0; ; attempt++) {
    const row = await requestContentRow(campaignId, ref.contentId);
    const opened = row && (await openCampaignContent(LIBRARY_CONTENT, row, keys, identity));
    if (!opened?.ok || opened.rollback || opened.value.kind !== 'item') throw new Error('item not readable');
    const { payload } = opened.value;
    const { handle } = opened;
    // Storing would sign the whole item, which nobody reads here
    if (!mayUse(handle)) throw new Error('item not confirmed');
    const data = parseContentData('item', payload.data);
    if (!data?.wearers) throw new Error('item without wearers');
    const wearers = withNamedWearer(data.wearers, characterId, on);
    if (!wearers) return;
    const next = { ...payload, data: { ...payload.data, wearers } };
    try {
      await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId, kind: 'item', visibility: handle.visibility, payload: next, previous: handle }, keys, identity));
      return;
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || attempt >= 2) throw err;
    }
  }
}
