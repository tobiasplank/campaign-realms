import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetDraftCampaign, parseDraftCampaign, readDraftCampaign, rememberDraftCampaign } from '../draftCampaign';

const PARTY = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const DRAFT = '01a25000-0000-7000-8000-000000000001';

afterEach(() => vi.unstubAllGlobals());

describe('parseDraftCampaign', () => {
  it('accepts a public id and party ids, without duplicates', () => {
    expect(parseDraftCampaign({ campaign: 'y73hj5bsbn', parties: [PARTY, PARTY] })).toEqual({ campaign: 'y73hj5bsbn', parties: [PARTY] });
    expect(parseDraftCampaign({ campaign: 'y73hj5bsbn', parties: [] })).toEqual({ campaign: 'y73hj5bsbn', parties: [] });
  });

  it('rejects unknown keys, bad ids and names', () => {
    expect(parseDraftCampaign({ campaign: 'y73hj5bsbn', parties: [], name: 'x' })).toBeNull();
    expect(parseDraftCampaign({ campaign: 'Y73HJ5BSBN', parties: [] })).toBeNull();
    expect(parseDraftCampaign({ campaign: '01a240e4-26d7-79b3-b850-bfdd13a7bc1d', parties: [] })).toBeNull();
    expect(parseDraftCampaign({ campaign: 'y73hj5bsbn', parties: ['Night Watch'] })).toBeNull();
    expect(parseDraftCampaign({ campaign: 'y73hj5bsbn', parties: Array(51).fill(PARTY) })).toBeNull();
    expect(parseDraftCampaign(['y73hj5bsbn'])).toBeNull();
    expect(parseDraftCampaign(null)).toBeNull();
  });
});

describe('draft campaign storage', () => {
  it('remembers, reads and forgets per draft', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    });
    rememberDraftCampaign(DRAFT, { campaign: 'y73hj5bsbn', parties: [PARTY] });
    expect(readDraftCampaign(DRAFT)).toEqual({ campaign: 'y73hj5bsbn', parties: [PARTY] });
    store.set(`realm:draft-campaign:${DRAFT}`, '{"campaign":"y73hj5bsbn"}');
    expect(readDraftCampaign(DRAFT)).toBeNull();
    forgetDraftCampaign(DRAFT);
    expect(readDraftCampaign(DRAFT)).toBeNull();
  });
});
