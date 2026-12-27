/** What customers may read of a paper without a seal: never more than the paper itself */
import { describe, expect, it } from 'vitest';
import type { DocumentPayload, DocumentTextPayload } from '../../documents/document';
import { PICTURE_BYTES_MAX, parseShelfCopy, shelfCopyOf } from '../shelfCopy';

const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
const outside: DocumentPayload = { v: 1, kind: 'letter', cover: 'For the miller', textId: id(2), wear: 'worn', ai: 'assisted' };
const inside: DocumentTextPayload = { v: 1, documentId: id(1), title: 'The old mill', pages: ['Behind the beam.'], image: { path: 'campaign/picture.enc', key: 'A'.repeat(43) + '=', ink: true }, ai: 'generated' };

describe('the copy of a paper on the shelf', () => {
  it('names neither the document nor its picture file nor who wrote it', () => {
    const copy = shelfCopyOf(id(5), outside, inside, id(6));
    expect(copy).toEqual({
      v: 1,
      outside: { v: 1, kind: 'letter', cover: 'For the miller', textId: id(5), wear: 'worn' },
      inside: { v: 1, documentId: id(5), title: 'The old mill', pages: ['Behind the beam.'] },
      picture: { id: id(6), ink: true },
    });
    const text = JSON.stringify(copy);
    for (const secret of [id(1), id(2), 'picture.enc', 'assisted', 'generated']) expect(text).not.toContain(secret);
    expect(parseShelfCopy(copy)).toEqual(copy);
  });

  it('has a picture only when the document has one', () => {
    const { image: _image, ...plain } = inside;
    expect(shelfCopyOf(id(5), outside, plain, id(6)).picture).toBeUndefined();
  });

  it('is refused with the file of its picture, with an oversized one or with anything unknown', () => {
    const copy = shelfCopyOf(id(5), outside, inside, id(6));
    for (const bad of [{ ...copy, inside }, { ...copy, picture: { id: 'x', ink: true } }, { ...copy, picture: { id: id(6), ink: true, path: 'x' } }, { ...copy, documentId: id(1) }, { v: 1, data: '' }, { v: 1, data: 'not base64!' }, { v: 1, data: 'A'.repeat(PICTURE_BYTES_MAX * 2) }, { v: 1 }])
      expect(parseShelfCopy(bad)).toBeNull();
  });
});
