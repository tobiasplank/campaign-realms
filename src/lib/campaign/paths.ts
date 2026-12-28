/**
 * Browser URLs inside a campaign and the address of its running fight. A
 * file of its own without anything else: nearly every view links somewhere,
 * and none of them may load the dashboard or the fights for that.
 */
import { campaignPath } from './invites';

export const campaignLogsPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/logs`;
export const campaignPlayersPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/players`;
/** An NPC's page, by the character's public id */
export const npcPath = (campaignPublicId: string, characterPublicId: string): string => `${campaignPlayersPath(campaignPublicId)}/npcs/${characterPublicId}`;
/** Element id of a party on the players page, for links from elsewhere */
export const partyAnchor = (partyId: string): string => `party-${partyId}`;
export const characterReviewPath = (campaignPublicId: string, characterPublicId: string): string =>
  `${campaignPlayersPath(campaignPublicId)}/${characterPublicId}/review`;

export const encountersPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/encounters`;
/** Route of the running fight with all its events; the fight page asks for it early (src/lib/api/early.ts) */
export const runningFightPath = (campaignId: string): string => `/api/campaigns/${campaignId}/encounters`;
/** The maps, or one of them; ids of content open nothing without membership and keys */
export const mapsPath = (campaignPublicId: string, mapId?: string): string => `${campaignPath(campaignPublicId)}/maps${mapId ? `?map=${mapId}` : ''}`;
