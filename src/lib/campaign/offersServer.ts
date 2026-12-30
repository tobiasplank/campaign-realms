/**
 * Which offers wait for an answer of the caller's own characters, by plain
 * ids (offers.ts). Row level security applies: the caller's own client reads.
 */
import type { createSupabaseServerClient } from '../supabase';
import { REPAIR_OFFER_MAX_AGE_MS } from '../items/repairOffers';
import type { WaitingOffer } from './offers';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

/** More than these nobody reads one by one; the sheet shows all */
const MOST = 50;

export interface TradeRow {
  id: string;
  distribution_id: string;
  from_character_id: string;
  to_character_id: string;
  changed_by_side: string;
  from_confirmed: boolean;
  to_confirmed: boolean;
}

/** The own side of a trade that has to answer: the other one changed the table last or confirmed (as useInventoryLedger.ts) */
export function tradesToAnswer(trades: readonly TradeRow[], own: ReadonlyMap<string, string>): WaitingOffer[] {
  return trades.flatMap((trade) =>
    (['from', 'to'] as const).flatMap((side): WaitingOffer[] => {
      const [mine, theirs] = side === 'from' ? [trade.from_confirmed, trade.to_confirmed] : [trade.to_confirmed, trade.from_confirmed];
      const [characterId, partnerId] = side === 'from' ? [trade.from_character_id, trade.to_character_id] : [trade.to_character_id, trade.from_character_id];
      const publicId = own.get(characterId);
      if (publicId === undefined || mine || (trade.changed_by_side === side && !theirs)) return [];
      return [{ id: trade.id, kind: 'trade', state: trade.distribution_id, characterId, publicId, partnerId, own: side === 'from' }];
    }),
  );
}

export async function loadWaitingOffers(supabase: ServerClient, campaignId: string, userId: string, now = Date.now()): Promise<WaitingOffer[]> {
  const { data: characters, error } = await supabase.from('characters').select('id, public_id').eq('campaign_id', campaignId).eq('owner_id', userId).eq('kind', 'pc').eq('status', 'complete').eq('rekey_required', false);
  if (error) throw error;
  if (characters.length === 0) return [];
  const own = new Map(characters.map((row) => [row.id, row.public_id]));
  const ids = [...own.keys()];
  const [trades, gifts, repairs] = await Promise.all([
    supabase
      .from('campaign_trades')
      .select('id, distribution_id, from_character_id, to_character_id, changed_by_side, from_confirmed, to_confirmed')
      .eq('campaign_id', campaignId)
      .eq('status', 'open')
      .or(`from_character_id.in.(${ids.join(',')}),to_character_id.in.(${ids.join(',')})`)
      .order('updated_at', { ascending: false })
      .limit(MOST),
    supabase
      .from('campaign_inventory_parties')
      .select('entry_id, character_id, campaign_inventory_entries!inner(distribution_id, author_id, status)')
      .eq('campaign_id', campaignId)
      .eq('must_confirm', true)
      .eq('recipient_id', userId)
      .in('character_id', ids)
      .eq('campaign_inventory_entries.status', 'pending')
      .neq('campaign_inventory_entries.author_id', userId)
      .limit(MOST),
    supabase
      .from('character_repair_offers')
      .select('id, character_id')
      .eq('campaign_id', campaignId)
      .in('character_id', ids)
      .is('answer_iv', null)
      .gt('created_at', new Date(now - REPAIR_OFFER_MAX_AGE_MS).toISOString())
      .order('created_at')
      .limit(MOST),
  ]);
  for (const result of [trades, gifts, repairs]) if (result.error) throw result.error;
  const tables = new Set((trades.data ?? []).map((row) => row.distribution_id));
  const simple = (kind: 'gift' | 'repair', id: string, characterId: string | null): WaitingOffer[] => {
    const publicId = characterId && own.get(characterId);
    return publicId ? [{ id, kind, state: id, characterId, publicId, partnerId: null, own: false }] : [];
  };
  return [
    ...tradesToAnswer(trades.data ?? [], own),
    // The table of a trade consists of entries of the same kind
    ...(gifts.data ?? []).flatMap((row) => (tables.has(row.campaign_inventory_entries.distribution_id ?? '') ? [] : simple('gift', row.entry_id, row.character_id))),
    ...(repairs.data ?? []).flatMap((row) => simple('repair', row.id, row.character_id)),
  ];
}
