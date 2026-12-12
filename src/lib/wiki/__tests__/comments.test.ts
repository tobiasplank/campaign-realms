import { describe, expect, it } from 'vitest';
import { isCommentAudience, parseWikiComment, WIKI_COMMENT_LIMITS } from '../comments';

const entryId = '01a2660c-ee12-7c36-958e-7175bd966121';

describe('wiki comments', () => {
  it('accepts the three audiences', () => {
    expect(isCommentAudience('all')).toBe(true);
    expect(isCommentAudience('dm')).toBe(true);
    expect(isCommentAudience(`p:${entryId}`)).toBe(true);
    expect(isCommentAudience('c:' + entryId)).toBe(false);
    expect(isCommentAudience('p:nope')).toBe(false);
  });

  it('trims the text and rejects empty or long comments', () => {
    expect(parseWikiComment({ v: 1, entryId, text: '  Hello  ', audience: 'all' })).toEqual({ v: 1, entryId, text: 'Hello', audience: 'all' });
    expect(parseWikiComment({ v: 1, entryId, text: '   ', audience: 'all' })).toBeNull();
    expect(parseWikiComment({ v: 1, entryId, text: 'x'.repeat(WIKI_COMMENT_LIMITS.text + 1), audience: 'all' })).toBeNull();
    expect(parseWikiComment({ v: 1, entryId: 'nope', text: 'Hi', audience: 'all' })).toBeNull();
    expect(parseWikiComment({ v: 2, entryId, text: 'Hi', audience: 'all' })).toBeNull();
  });
});
