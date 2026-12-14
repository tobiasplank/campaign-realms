import { describe, expect, it } from 'vitest';
import { cleanWikiPayload, parseWikiOrigin, parseWikiPayload, newWikiPayload } from '../entry';
import { takenOrigin, takeOverText, textToWikiNodes } from '../origin';

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';

describe('encyclopedia originals', () => {
  it('accepts SRD and campaign references only', () => {
    expect(parseWikiOrigin({ ref: 'srd:monster:goblin-boss', mode: 'after' })).toEqual({ ref: 'srd:monster:goblin-boss', mode: 'after' });
    expect(parseWikiOrigin({ ref: `campaign:${ID}`, mode: 'replace' })).toEqual({ ref: `campaign:${ID}`, mode: 'replace' });
    expect(parseWikiOrigin({ ref: 'srd:class:wizard', mode: 'after' })).toBeNull();
    expect(parseWikiOrigin({ ref: 'srd:monster:goblin', mode: 'inline' })).toBeNull();
    expect(parseWikiOrigin({ ref: 'srd:monster:goblin', mode: 'after', name: 'Goblin' })).toBeNull();
  });

  it('keeps the original in a wiki payload', () => {
    const payload = { ...newWikiPayload(ID, 'Goblins'), type: 'monster' as const, source: { ref: 'srd:monster:goblin-warrior', mode: 'before' as const } };
    expect(parseWikiPayload(payload)?.source).toEqual({ ref: 'srd:monster:goblin-warrior', mode: 'before' });
    expect(parseWikiPayload({ ...payload, source: { ref: 'x', mode: 'before' } })).toBeNull();
  });

  it('turns text into paragraphs and places it by mode', () => {
    expect(textToWikiNodes('One\ntwo\n\nThree')).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'One' }, { type: 'hardBreak' }, { type: 'text', text: 'two' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Three' }] },
    ]);
    const own = { type: 'doc' as const, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mine' }] }] };
    expect(takeOverText(own, 'Original', 'after').content.map((node) => node.content?.[0]?.text)).toEqual(['Original', 'Mine']);
    expect(takeOverText(own, 'Original', 'before').content.map((node) => node.content?.[0]?.text)).toEqual(['Mine', 'Original']);
    expect(takeOverText({ type: 'doc', content: [{ type: 'paragraph' }] }, 'Original', 'after').content).toHaveLength(1);
  });

  it('keeps a taken-over SRD original only as a marker for the notice (audit WP-07, F-A9b-10)', () => {
    expect(takenOrigin({ ref: 'srd:spell:fireball', mode: 'replace' })).toEqual({ ref: 'srd:spell:fireball', mode: 'replace', taken: true });
    expect(takenOrigin({ ref: `campaign:${ID}`, mode: 'after' })).toBeUndefined();
    expect(parseWikiOrigin({ ref: 'srd:spell:fireball', mode: 'after', taken: true })).toEqual({ ref: 'srd:spell:fireball', mode: 'after', taken: true });
    expect(parseWikiOrigin({ ref: `campaign:${ID}`, mode: 'after', taken: true })).toBeNull();
    expect(parseWikiOrigin({ ref: 'srd:spell:fireball', mode: 'after', taken: false })).toBeNull();
  });

  it('drops the original of entries that are no encyclopedia type, but keeps a taken-over marker', () => {
    const base = { ...newWikiPayload(ID, 'The old war'), type: 'event' as const };
    expect(cleanWikiPayload({ ...base, source: { ref: 'srd:monster:goblin-boss', mode: 'after' } }, ID).source).toBeUndefined();
    expect(cleanWikiPayload({ ...base, source: { ref: 'srd:monster:goblin-boss', mode: 'after', taken: true } }, ID).source).toEqual({ ref: 'srd:monster:goblin-boss', mode: 'after', taken: true });
    expect(cleanWikiPayload({ ...base, type: 'monster', source: { ref: 'srd:monster:goblin-boss', mode: 'after' } }, ID).source).toEqual({ ref: 'srd:monster:goblin-boss', mode: 'after' });
  });
});
