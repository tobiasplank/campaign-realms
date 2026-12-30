import { describe, expect, it } from 'vitest';
import { avatarsOf, faceOf, facesOf } from '../overviewPeople';

const face = (ownerId: string, name: string) => ({ id: name, ownerId, name, portrait: null });

describe('faceOf', () => {
  it('takes the named character of the sender, else another of the same sender', () => {
    const faces = [face('a', 'Bram'), face('a', 'Ilva'), face('b', 'Ilva')];
    expect(faceOf(faces, 'a', 'Ilva')).toBe(faces[1]);
    expect(faceOf(faces, 'a', 'Tamsin')).toBe(faces[0]);
    expect(faceOf(faces, 'c', 'Ilva')).toBeNull();
  });
});

describe('facesOf and avatarsOf', () => {
  it('leave out what could not be opened and who has no picture', () => {
    const records = [{ id: 'c1', owner: { id: 'a' } }, { id: 'c2', owner: { id: 'b' } }];
    expect(facesOf(records, new Map([['c1', { name: 'Bram', portrait: null }]]))).toEqual([{ id: 'c1', ownerId: 'a', name: 'Bram', portrait: null, art: undefined }]);
    expect([...avatarsOf([{ id: 'a', avatarUrl: '/x.webp' }, { id: 'b', avatarUrl: null }])]).toEqual([['a', '/x.webp']]);
  });
});
