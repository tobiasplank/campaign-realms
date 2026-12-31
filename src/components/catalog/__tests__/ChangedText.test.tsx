/** A value beside that of another version (own content, redesign stage 10) */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ChangedText from '../ChangedText';

const shown = (text: string, against: string, alike?: string) => renderToStaticMarkup(<ChangedText text={text} against={against} empty="(empty)" alike={alike} />);

describe('ChangedText', () => {
  it('marks only the words that differ', () => {
    expect(shown('It takes 1d12 damage.', 'It takes 1d10 damage.', 'Only the look')).toBe('It takes <strong class="font-bold">1d12</strong> damage.');
  });

  it('says so when only the formatting differs, and only where it is asked to', () => {
    expect(shown('It **burns**.', 'It burns.', 'Only the look')).toContain('Only the look');
    expect(shown('It burns.', 'It **burns**.')).toBe('It burns.');
  });

  it('names an empty value', () => {
    expect(shown('', 'It burns.', 'Only the look')).toBe('(empty)');
  });
});
