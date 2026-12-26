/** Asks which of the campaign's current keys only one member holds, for the question before they go (`MembersPanel`, DM roles) */
import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';
import { fetchWire } from '../api/client';
import { arr, looseObject, oneOf } from '../api/wire';
import { ServerMessageError } from '../ui/serverMessage';

export const fetchOnlyKeys = async (campaignId: string, userId: string): Promise<CampaignKeyKind[]> =>
  (await fetchWire(`/api/campaigns/${campaignId}/members?keysOf=${userId}`, {}, looseObject({ onlyWith: arr(oneOf(CAMPAIGN_KEY_KINDS)) }), (status, message) => new ServerMessageError(message ?? '', status), { requireSuccess: true })).onlyWith;
