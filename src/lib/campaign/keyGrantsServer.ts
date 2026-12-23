/**
 * Server side of a key rotation (plan
 * documentation/20261203_plan_character_creation_wizard.md, phase 8a; reading
 * in pages: finding A2-P-12 of documentation/20261223_audit_2a_fixplan.md).
 * `rotate_campaign_key` only accepts the complete set of grants, so a cut
 * list would stop every rotation of a large campaign.
 */
import { allPages } from '../api/paging';
import { toCharacterSection, base64ByteLength, byteaToBase64 } from '../characters/wire';
import type { createSupabaseServerClient } from '../supabase';
import { isUuid, objectWith } from '../validate';
import type { CampaignKeyKind } from '../../types/database.types';
import type { CampaignContentGrant, CampaignGrant } from './keys';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

/** Grants of one kind that a rotation carries, for characters and for content each */
export const REWRAPPED_GRANTS_MAX = 5000;
/** A wrapped DM key grant takes about 1.7 KB in the request */
export const ROTATION_BODY_BYTES = 10_000_000;

const recipientOf = (kind: CampaignKeyKind): CampaignGrant['recipientKind'] => (kind === 'dm' ? 'campaign_gm' : 'campaign');

/** Every campaign grant of a kind at its current version; null when a page fails */
export async function loadRotationGrants(
  supabase: ServerClient,
  campaignId: string,
  kind: CampaignKeyKind,
  version: number,
): Promise<{ grants: CampaignGrant[]; contentGrants: CampaignContentGrant[] } | null> {
  const recipientKind = recipientOf(kind);
  const [characterRows, contentRows] = await Promise.all([
    allPages('campaign-keys', (from, to) =>
      supabase
        .from('character_key_grants')
        .select('id, character_id, section, key_version, wrapped_key')
        .eq('recipient_id', campaignId)
        .eq('recipient_kind', recipientKind)
        .eq('campaign_key_version', version)
        .order('id')
        .range(from, to),
    ),
    allPages('campaign-keys', (from, to) =>
      supabase
        .from('campaign_content_key_grants')
        .select('id, content_id, key_version, wrapped_key')
        .eq('campaign_id', campaignId)
        .eq('recipient_kind', recipientKind)
        .eq('campaign_key_version', version)
        .order('id')
        .range(from, to),
    ),
  ]);
  if (!characterRows || !contentRows) return null;
  return {
    grants: characterRows.flatMap((row) => {
      const section = toCharacterSection(row.section);
      const wrappedKey = byteaToBase64(row.wrapped_key);
      return section && wrappedKey ? [{ id: row.id, characterId: row.character_id, section, keyVersion: row.key_version, recipientKind, wrappedKey }] : [];
    }),
    contentGrants: contentRows.flatMap((row) => {
      const wrappedKey = byteaToBase64(row.wrapped_key);
      return wrappedKey ? [{ id: row.id, contentId: row.content_id, keyVersion: row.key_version, recipientKind, wrappedKey }] : [];
    }),
  };
}

/** `[{ grantId, wrappedKey }]` with wrapped keys of the expected size; null when malformed */
export function parseRewrapped(value: unknown, grantBytes: number): { grantId: string; wrappedKey: string }[] | null {
  const list = value ?? [];
  if (!Array.isArray(list) || list.length > REWRAPPED_GRANTS_MAX) return null;
  const cleaned: { grantId: string; wrappedKey: string }[] = [];
  for (const entry of list as unknown[]) {
    const item = objectWith(entry, ['grantId', 'wrappedKey']);
    if (!item || !isUuid(item.grantId) || typeof item.wrappedKey !== 'string' || base64ByteLength(item.wrappedKey, grantBytes) !== grantBytes) return null;
    cleaned.push({ grantId: item.grantId, wrappedKey: item.wrappedKey });
  }
  return cleaned;
}
