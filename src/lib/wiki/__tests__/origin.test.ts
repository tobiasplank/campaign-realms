import { describe, expect, it } from 'vitest';
import { parseWikiOrigin, parseWikiPayload, newWikiPayload } from '../entry';
import { takeOverText, textToWikiNodes } from '../origin';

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
});
