import { describe, expect, it } from 'vitest';
import { keepAiMark, nextAiStage, readAiMark, type AiMarked } from '../aiMark';
import { parseWorldNode } from '../../world/node';

type Titled = AiMarked & { title: string };

describe('assistant mark', () => {
  it('reads the stages, older marks as generated, and nothing else', () => {
    expect(readAiMark(undefined)).toEqual({});
    expect(readAiMark(true)).toEqual({ ai: 'generated' });
    expect(readAiMark('generated')).toEqual({ ai: 'generated' });
    expect(readAiMark('assisted')).toEqual({ ai: 'assisted' });
    expect(readAiMark('translated')).toEqual({ ai: 'translated' });
    expect(readAiMark(false)).toBeNull();
    expect(readAiMark('true')).toBeNull();
    expect(readAiMark('written')).toBeNull();
    expect(readAiMark(1)).toBeNull();
  });

  it('keeps payloads stored before the stages readable', () => {
    const stored = { v: 1, title: 'Mill', type: 'building', parentId: null, summary: '', wikiId: null, ai: true };
    expect(parseWorldNode(stored)?.ai).toBe('generated');
    expect(parseWorldNode({ ...stored, ai: 'assisted' })?.ai).toBe('assisted');
    expect(parseWorldNode({ ...stored, ai: false })).toBeNull();
  });

  it('keeps the stored mark when an edit lacks it', () => {
    expect(keepAiMark<Titled>({ title: 'Edited' }, { ai: 'assisted' })).toEqual({ title: 'Edited', ai: 'assisted' });
    expect(keepAiMark<Titled>({ title: 'Edited' }, null)).toEqual({ title: 'Edited' });
    expect(keepAiMark<Titled>({ title: 'Edited' }, {})).toEqual({ title: 'Edited' });
    const marked: Titled = { title: 'New', ai: 'generated' };
    expect(keepAiMark(marked, undefined)).toBe(marked);
  });

  it('removes the mark only when the edit says so, and never stores false', () => {
    const removed = keepAiMark<Titled>({ title: 'Rewritten', ai: false }, { ai: 'generated' });
    expect(removed).toEqual({ title: 'Rewritten' });
    expect('ai' in removed).toBe(false);
  });

  it('keeps generated text generated when the assistant works on it again', () => {
    expect(nextAiStage({ ai: 'generated' }, 'assisted')).toBe('generated');
    expect(nextAiStage({ ai: 'assisted' }, 'translated')).toBe('translated');
    expect(nextAiStage({}, 'assisted')).toBe('assisted');
    expect(nextAiStage(null, 'translated')).toBe('translated');
  });
});
