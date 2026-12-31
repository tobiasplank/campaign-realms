/** The mark of a change on the stroke of hit points (redesign, stage 6) */
import { describe, expect, it } from 'vitest';
import { markChange, nextMark } from '../hitPointMark';

describe('the mark of a change', () => {
  it('keeps a gain until the red has followed', () => {
    const mark = markChange(null, 39);
    expect(mark).toEqual({ from: 39, follows: false });
    const following = nextMark(mark, 47);
    expect(following).toEqual({ from: 39, follows: true });
    expect(nextMark(following!, 47)).toBeNull();
  });

  it('goes at once after a loss, whose red has already followed, and when nothing is left of a change', () => {
    expect(nextMark(markChange(null, 47), 39)).toBeNull();
    expect(nextMark(markChange(null, 47), 47)).toBeNull();
  });

  it('counts changes in a row from the first one', () => {
    expect(markChange(markChange(null, 20), 25)).toEqual({ from: 20, follows: false });
  });

  it('starts anew at the value the red already moves to', () => {
    expect(markChange({ from: 20, follows: true }, 25)).toEqual({ from: 25, follows: false });
  });
});
