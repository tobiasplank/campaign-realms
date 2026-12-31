import { describe, expect, it } from 'vitest';
import { avatarsOf, faceOf, facesOf } from '../overviewPeople';

const face = (ownerId: string, name: string) => ({ id: name, ownerId, name, portrait: null });

describe('faceOf', () => {
  it('takes the named character of the sender and never another in its place', () => {
    const faces = [face('a', 'Bram'), face('a', 'Ilva'), face('b', 'Ilva')];
    expect(faceOf(faces, 'a', 'Ilva')).toBe(faces[1]);
    expect(faceOf(faces, 'b', 'Ilva')).toBe(faces[2]);
    expect(faceOf(faces, 'a', 'Tamsin')).toBeNull();
    expect(faceOf(faces, 'c', 'Ilva')).toBeNull();
  });

  it('takes any character of the sender for a line without a name', () => {
    const faces = [face('a', 'Bram'), face('a', 'Ilva')];
    expect(faceOf(faces, 'a')).toBe(faces[0]);
    expect(faceOf(faces, 'a', '')).toBe(faces[0]);
    expect(faceOf(faces, 'c')).toBeNull();
  });
});

describe('facesOf and avatarsOf', () => {
  it('leave out what could not be opened and who has no picture', () => {
    const records = [{ id: 'c1', owner: { id: 'a' } }, { id: 'c2', owner: { id: 'b' } }];
    expect(facesOf(records, new Map([['c1', { name: 'Bram', portrait: null }]]))).toEqual([{ id: 'c1', ownerId: 'a', name: 'Bram', portrait: null, art: undefined }]);
    expect([...avatarsOf([{ id: 'a', avatarUrl: '/x.webp' }, { id: 'b', avatarUrl: null }])]).toEqual([['a', '/x.webp']]);
  });
});
