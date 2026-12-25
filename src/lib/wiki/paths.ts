/** Browser URLs of the codex; a file of its own, so links to it load no articles */
import { campaignPath } from '../campaign/invites';
import { wikiCode } from './graph';

/** The codex, or one of its entries */
export const codexPath = (campaignPublicId: string, contentId?: string | null): string =>
  `${campaignPath(campaignPublicId)}/codex${contentId ? `?entry=${wikiCode(contentId)}` : ''}`;
