/** The own characters on a campaign's overview come with their play state (hit points) */
import { describe, expect, it } from 'vitest';
import { CIPHERTEXT_TIERS } from '../../crypto/padding';
import { HYBRID_SIGNATURE_BYTES } from '../../crypto/signing';
import { loadCampaignCharacterLists, type ServerClient } from '../server';

const CAMPAIGN = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const character = (id: string) => ({ id, public_id: id, owner_id: 'me', kind: 'pc', status: 'complete', key_version: 1, campaign_id: CAMPAIGN, rekey_required: false, ruleset: 'srd-5.2.1', updated_at: '2026-12-30T00:00:00Z', reserve_campaign_id: null, handover_from: null });
const bytes = (length: number) => `\\x${'00'.repeat(length)}`;
const part = (id: string, section: string) => ({ character_id: id, section, key_version: 1, revision: 1, iv: bytes(12), ciphertext: bytes(CIPHERTEXT_TIERS[0]), owner_signature: bytes(HYBRID_SIGNATURE_BYTES) });
const ROWS: Record<string, Record<string, unknown>[]> = {
  characters: [character('played'), character('new')],
  character_sections: [part('played', 'card'), part('played', 'sheet'), part('played', 'state'), part('played', 'notes'), part('new', 'card'), part('new', 'sheet')],
};

/** Answers with the rows the filters of the query leave */
function client(): ServerClient {
  const from = (table: string) => {
    let rows = ROWS[table] ?? [];
    const chain: Record<string, unknown> = {};
    for (const step of ['select', 'order', 'limit', 'range', 'is', 'not', 'or', 'neq']) chain[step] = () => chain;
    chain.eq = (column: string, value: unknown) => {
      rows = rows.filter((row) => !(column in row) || row[column] === value);
      return chain;
    };
    chain.in = (column: string, values: unknown[]) => {
      rows = rows.filter((row) => !(column in row) || values.includes(row[column]));
      return chain;
    };
    chain.then = (done: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(done);
    return chain;
  };
  return { from, rpc: async () => ({ data: [], error: null }) } as unknown as ServerClient;
}

describe('the character lists of a campaign', () => {
  it('bring the play state of the own characters and name those without one', async () => {
    const { own, untouched } = await loadCampaignCharacterLists(client(), 'me', CAMPAIGN, true);
    expect(own.map(({ id, sections }) => [id, Object.keys(sections).sort()])).toEqual([
      ['played', ['card', 'sheet', 'state']],
      ['new', ['card', 'sheet']],
    ]);
    expect(untouched).toEqual(['new']);
  });
});
