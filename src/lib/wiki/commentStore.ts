/**
 * Saving and deleting wiki comments (phase P4c, see comments.ts).
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { keyTrust } from '../crypto/keyTrust';
import { deleteCampaignContent, saveCampaignContent, type ContentHandle, type ContentRecipient } from '../campaignContent/client';
import { WIKI_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { fetchUnlockRecipients } from '../campaignContent/unlocks';
import { audienceUsers, toRecipients } from './audience';
import { WIKI_COMMENT_LIMITS, type OpenWikiComment, type WikiCommentAudience, type WikiCommentPayload } from './comments';

export class WikiCommentError extends Error {
  constructor(readonly reason: 'empty' | 'too-long') {
    super(reason);
  }
}

/**
 * Stores a new comment or a new version of the author's own comment. A
 * changed audience gets a new key.
 */
export async function saveWikiComment(
  input: { campaignId: string; entryId: string; text: string; audience: WikiCommentAudience; previous: OpenWikiComment | null },
  keys: CampaignKeys,
  identity: Identity,
): Promise<ContentHandle> {
  const text = input.text.trim();
  if (!text) throw new WikiCommentError('empty');
  if (text.length > WIKI_COMMENT_LIMITS.text) throw new WikiCommentError('too-long');
  const payload: WikiCommentPayload = { v: 1, entryId: input.entryId, text, audience: input.audience };
  const previous = input.previous;
  const changed = !previous || previous.payload.audience !== input.audience;

  if (input.audience === 'all') {
    return saveWithRetry(() => saveCampaignContent(WIKI_CONTENT, { campaignId: input.campaignId, id: previous?.id ?? uuidV7(), kind: 'wiki_comment', visibility: 'party', payload, previous: previous?.handle }, keys, identity));
  }

  // Selected: the author and, for a party, the players of its active members
  let recipients: ContentRecipient[] | undefined;
  if (changed) {
    const own: ContentRecipient = { userId: identity.userId, publicKeys: { x25519PublicKey: identity.publicKeys.x25519PublicKey, mlkemPublicKey: identity.publicKeys.mlkemPublicKey } };
    recipients = [own];
    if (input.audience !== 'dm') {
      const response = await fetchUnlockRecipients(input.campaignId);
      // Players whose public keys changed since this browser pinned them get no copy until the change is accepted
      const { trusted } = keyTrust(identity.userId).screen(response.publicKeys);
      const others = audienceUsers(input.audience, response);
      others.delete(identity.userId);
      recipients.push(...toRecipients(others, trusted));
    }
  }
  return saveWithRetry(() =>
    saveCampaignContent(
      WIKI_CONTENT,
      { campaignId: input.campaignId, id: previous?.id ?? uuidV7(), kind: 'wiki_comment', visibility: 'selected', payload, previous: previous?.handle, recipients },
      keys,
      identity,
    ),
  );
}

export async function deleteWikiComment(campaignId: string, comment: OpenWikiComment): Promise<void> {
  await deleteCampaignContent(campaignId, comment.id);
}
