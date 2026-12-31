/**
 * The address of one entry in the content of a campaign (redesign, stage 10):
 * own content links to where it is used. Only the id of the row stands in it
 * ([DB-5]); without membership and keys it opens nothing.
 */
import { campaignPath } from '../campaign/invites';
import { isUuid } from '../validate';

const PARAM = 'entry';

export const contentEntryPath = (publicId: string, contentId: string): string => `${campaignPath(publicId)}/content?${PARAM}=${encodeURIComponent(contentId)}`;

/** The entry an address asks for; null without one or when it is no id */
export function entryOf(search: string): string | null {
  const id = new URLSearchParams(search).get(PARAM);
  return isUuid(id) ? id : null;
}
