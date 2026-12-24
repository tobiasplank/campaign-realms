import { describe, expect, it } from 'vitest';
import { mentionDocPosition, mentionDocToText, mentionQuery, mentionedRefs, mentionsOf, parseMentionRef, replaceMentions, splitMentions, textToMentionDoc } from '..';

const W = 'world:01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const S = 'srd:monster:goblin-boss';

describe('mention references', () => {
  it('parses the known kinds only', () => {
    expect(parseMentionRef(W)).toEqual({ kind: 'world', id: '01a240e4-26d7-79b3-b850-bfdd13a7bc1d' });
    expect(parseMentionRef(S)).toEqual({ kind: 'srd', srdKind: 'monster', slug: 'goblin-boss' });
    expect(parseMentionRef('srd:class:wizard')).toBeNull();
    expect(parseMentionRef('world:abc')).toBeNull();
    expect(parseMentionRef('campaign:x')).toBeNull();
  });

  it('splits text into text and mentions', () => {
    expect(splitMentions(`Met @[${W}] and @[${S}].`)).toEqual([{ text: 'Met ' }, { ref: W }, { text: ' and ' }, { ref: S }, { text: '.' }]);
    expect(splitMentions('@[world:nope] stays text')).toEqual([{ text: '@[world:nope] stays text' }]);
    expect(mentionedRefs(`@[${W}] @[${W}]`)).toEqual(new Set([W]));
    expect(replaceMentions(`At @[${W}]`, () => 'Eastbrook')).toBe('At @Eastbrook');
  });

  it('round-trips through the editor document', () => {
    const text = `First line @[${W}]\n\nThird @[${S}] end`;
    expect(mentionDocToText(textToMentionDoc(text))).toBe(text);
    expect(mentionDocToText({ content: [{ content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'mention', attrs: { ref: 'bad' } }] }] })).toBe('a\n');
  });

  it('finds the query behind an @', () => {
    expect(mentionQuery('We met @gob')).toBe('gob');
    expect(mentionQuery('@')).toBe('');
    expect(mentionQuery('mail@example')).toBeNull();
    expect(mentionQuery('We met @gob boss')).toBeNull();
  });

  it('lists the sources that mention a reference', () => {
    const sources = [{ id: 1, text: `@[${W}]` }, { id: 2, text: 'nothing' }];
    expect(mentionsOf(W, sources, (source) => [source.text]).map((source) => source.id)).toEqual([1]);
  });
});

describe('the cursor on its way from the plain field into the editor', () => {
  it('keeps its place across lines', () => {
    const text = 'We\n\nreached it';
    expect(mentionDocPosition(text, 0)).toBe(1);
    expect(mentionDocPosition(text, 2)).toBe(3);
    // The empty line, then the start of the last one
    expect(mentionDocPosition(text, 3)).toBe(5);
    expect(mentionDocPosition(text, 4)).toBe(7);
    expect(mentionDocPosition(text, text.length)).toBe(17);
  });
});
