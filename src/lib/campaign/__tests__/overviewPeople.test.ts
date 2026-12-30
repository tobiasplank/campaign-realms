import { describe, expect, it } from 'vitest';
import { faceOf } from '../overviewPeople';

const face = (ownerId: string, name: string) => ({ ownerId, name, portrait: null });

describe('faceOf', () => {
  it('takes the named character of the sender, else another of the same sender', () => {
    const faces = [face('a', 'Bram'), face('a', 'Ilva'), face('b', 'Ilva')];
    expect(faceOf(faces, 'a', 'Ilva')).toBe(faces[1]);
    expect(faceOf(faces, 'a', 'Tamsin')).toBe(faces[0]);
    expect(faceOf(faces, 'c', 'Ilva')).toBeNull();
  });
});
