import { describe, expect, it } from 'vitest';
import { KINDS_ON_REQUEST, loadContentOutline } from '../server';
import { CAMPAIGN_CONTENT_KINDS, type CampaignContentKind } from '../../../types/database.types';

/** Kinds every open page knows. Closed: a new kind goes into `KINDS_ON_REQUEST`, or pages of the release before it stop working */
const KNOWN_EVERYWHERE: readonly CampaignContentKind[] = [
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset', 'party', 'advancements',
  'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter', 'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry',
  'item_conditions', 'quest', 'quest_secret', 'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language',
  'encounter_report', 'quest_board', 'whereabouts', 'encounter_note', 'document', 'document_text', 'document_secret', 'document_place',
  'text_item_notes', 'map', 'map_secret', 'map_drawing', 'map_view', 'map_board', 'shop_paper', 'scene_picture', 'stage', 'stage_queue',
];

const ROWS = CAMPAIGN_CONTENT_KINDS.map((kind, index) => ({ id: String(index), kind, visibility: 'gm', rekey_required: false }));

/** The part of the client the outline asks, over rows in memory */
function client() {
  let rows = ROWS;
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    in: (_column: string, kinds: string[]) => ((rows = rows.filter((row) => kinds.includes(row.kind))), query),
    not: (_column: string, _operator: 'in', list: string) => ((rows = rows.filter((row) => !list.slice(1, -1).split(',').includes(row.kind))), query),
    range: async () => ({ data: rows, error: null }),
  };
  return { from: () => query } as unknown as Parameters<typeof loadContentOutline>[0];
}

const kindsOf = async (kinds?: CampaignContentKind[]) => (await loadContentOutline(client(), 'c', kinds))?.map((row) => row.kind);

describe('the outline of the content', () => {
  it('names only kinds every open page knows', async () => {
    expect(await kindsOf()).toEqual(CAMPAIGN_CONTENT_KINDS.filter((kind) => KNOWN_EVERYWHERE.includes(kind)));
  });

  it('names the others when asked for them', async () => {
    for (const kind of KINDS_ON_REQUEST) expect(await kindsOf([kind])).toEqual([kind]);
  });

  it('has every kind in exactly one of the two lists', () => {
    expect([...KNOWN_EVERYWHERE, ...KINDS_ON_REQUEST].sort()).toEqual([...CAMPAIGN_CONTENT_KINDS].sort());
  });
});
