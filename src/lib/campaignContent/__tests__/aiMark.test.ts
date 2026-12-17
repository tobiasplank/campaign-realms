import { describe, expect, it } from 'vitest';
import { keepAiMark, readAiMark } from '../aiMark';

type Titled = { title: string; ai?: true };

describe('assistant mark', () => {
  it('reads only true or nothing', () => {
    expect(readAiMark(undefined)).toEqual({});
    expect(readAiMark(true)).toEqual({ ai: true });
    expect(readAiMark(false)).toBeNull();
    expect(readAiMark('true')).toBeNull();
    expect(readAiMark(1)).toBeNull();
  });

  it('keeps the stored mark when an edit lacks it', () => {
    expect(keepAiMark<Titled>({ title: 'Edited' }, { ai: true })).toEqual({ title: 'Edited', ai: true });
    expect(keepAiMark<Titled>({ title: 'Edited' }, null)).toEqual({ title: 'Edited' });
    expect(keepAiMark<Titled>({ title: 'Edited' }, {})).toEqual({ title: 'Edited' });
    const marked = { title: 'New', ai: true as const };
    expect(keepAiMark(marked, undefined)).toBe(marked);
  });
});
