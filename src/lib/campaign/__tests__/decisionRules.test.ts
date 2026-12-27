/** What a character's choices need of the campaign's rules content, and what stays unread */
import { describe, expect, it } from 'vitest';
import type { CampaignLibrary } from '../../campaignContent/library';
import { buildUnreadable, itemsUnreadable, type DecisionRules } from '../decisionRules';

const FEAT = '01900000-0000-7000-8000-0000000000a1';
const ITEM = '01900000-0000-7000-8000-0000000000a2';
const OTHER = '01900000-0000-7000-8000-0000000000a3';

const library = (closed: string[], data: object = {}, overrides: Record<string, string> = {}) =>
  ({
    entries: [{ id: FEAT, payload: { data } }],
    unreadable: closed.map((id) => ({ id, kind: 'item', reason: 'damaged' })),
    ruleset: { manifest: { overrides } },
  }) as unknown as CampaignLibrary;

describe('buildUnreadable', () => {
  const build = { feats: [`campaign:${FEAT}`], background: 'srd:background:sage' };

  it('finds content chosen directly, through chosen content and as a variant of an SRD entry', () => {
    expect(buildUnreadable({ feats: [`campaign:${ITEM}`] }, library([ITEM]))).toBe(true);
    expect(buildUnreadable(build, library([ITEM], { gift: `campaign:${ITEM}` }))).toBe(true);
    expect(buildUnreadable(build, library([ITEM], {}, { 'srd:background:sage': ITEM }))).toBe(true);
  });

  it('leaves alone what the character does not use', () => {
    expect(buildUnreadable(build, library([]))).toBe(false);
    expect(buildUnreadable(build, library([OTHER], { gift: `campaign:${ITEM}` }, { 'srd:background:sage-of-old': OTHER }))).toBe(false);
    expect(buildUnreadable({ feats: [] }, library([ITEM], { gift: `campaign:${ITEM}` }))).toBe(false);
  });

  it('ends when content names each other', () => {
    expect(buildUnreadable(build, library([OTHER], { again: `campaign:${FEAT}` }))).toBe(false);
  });
});

describe('itemsUnreadable', () => {
  const rules = (closed: string[] | null) => ({ context: closed && { library: library(closed) } }) as unknown as DecisionRules;

  it('asks only for the items named', () => {
    expect(itemsUnreadable(rules([ITEM]), ['srd:item:rope', `campaign:${ITEM}@good`])).toBe(true);
    expect(itemsUnreadable(rules([OTHER]), [`campaign:${ITEM}`])).toBe(false);
    expect(itemsUnreadable(rules(null), [`campaign:${ITEM}`])).toBe(true);
    expect(itemsUnreadable(rules(null), ['srd:item:rope'])).toBe(false);
  });
});
