import { describe, expect, it } from 'vitest';
import { loadContentOutline } from '../server';
import type { CampaignContentKind } from '../../../types/database.types';

const ROWS = (['wiki', 'npc_secret'] as const).map((kind, index) => ({ id: String(index), kind, visibility: 'gm', rekey_required: false }));

/** The part of the client the outline asks, over rows in memory */
function client() {
  let rows = ROWS;
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    in: (_column: string, kinds: string[]) => ((rows = rows.filter((row) => kinds.includes(row.kind))), query),
    neq: (_column: string, kind: string) => ((rows = rows.filter((row) => row.kind !== kind)), query),
    range: async () => ({ data: rows, error: null }),
  };
  return { from: () => query } as unknown as Parameters<typeof loadContentOutline>[0];
}

const kindsOf = async (kinds?: CampaignContentKind[]) => (await loadContentOutline(client(), 'c', kinds))?.map((row) => row.kind);

describe('the outline of the content', () => {
  it('names the notes about NPCs only when asked: open pages of older versions refuse a kind they do not know', async () => {
    expect(await kindsOf()).toEqual(['wiki']);
    expect(await kindsOf(['npc_secret'])).toEqual(['npc_secret']);
  });
});
