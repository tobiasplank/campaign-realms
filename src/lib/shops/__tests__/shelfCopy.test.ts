/** What customers may read of a paper without a seal: never more than the paper itself */
import { describe, expect, it } from 'vitest';
import type { DocumentPayload, DocumentTextPayload } from '../../documents/document';
import { CIPHERTEXT_TIERS, padPlaintext } from '../../crypto/padding';
import { veilToken } from '../../textFragments/fragment';
import { PICTURE_BYTES_MAX, parseShelfCopy, pictureIdOf, shelfCopyOf } from '../shelfCopy';

const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
const outside: DocumentPayload = { v: 1, kind: 'letter', cover: 'For the miller', textId: id(2), wear: 'worn', ai: 'assisted' };
const inside: DocumentTextPayload = { v: 1, documentId: id(1), title: 'The old mill', pages: ['Behind the beam.'], image: { path: 'campaign/picture.enc', key: 'A'.repeat(43) + '=', ink: true }, ai: 'generated' };

describe('the copy of a paper on the shelf', () => {
  it('names neither the document nor its picture file nor who wrote it', () => {
    const copy = shelfCopyOf(id(5), outside, inside);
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
    expect(shelfCopyOf(id(5), outside, plain).picture).toBeUndefined();
    expect(pictureIdOf(id(5).slice(0, -1) + 'f')).toBe(id(0));
  });

  it('says nothing of a passage that has no veil', () => {
    const [open, shut] = [veilToken(id(7)), veilToken(id(8))];
    const pages = [`The beam ${shut} hides ${open} it.`, shut, `Look ${shut}.\n\n${shut}\n\nThen go.`];
    const { inside: copy } = shelfCopyOf(id(5), outside, { ...inside, pages, veils: { [id(7)]: 'Smudged', [id(9)]: 'Of a page torn out' } });
    expect(copy.pages).toEqual([`The beam hides ${open} it.`, 'Look.\n\nThen go.']);
    expect(copy.veils).toEqual({ [id(7)]: 'Smudged' });
    // A paper that is hidden as a whole is an empty sheet
    expect(shelfCopyOf(id(5), outside, { ...inside, pages: [shut] }).inside.pages).toEqual(['']);
  });

  it('keeps its picture within 64 KiB', () => {
    const picture = JSON.stringify({ v: 1, data: 'A'.repeat(Math.ceil(PICTURE_BYTES_MAX / 3) * 4) });
    expect(padPlaintext(new TextEncoder().encode(picture)).length).toBeLessThan(CIPHERTEXT_TIERS[3]);
  });

  it('is refused with the file of its picture, with an oversized one or with anything unknown', () => {
    const copy = shelfCopyOf(id(5), outside, inside);
    for (const bad of [{ ...copy, inside }, { ...copy, picture: { id: 'x', ink: true } }, { ...copy, picture: { id: id(6), ink: true, path: 'x' } }, { ...copy, documentId: id(1) }, { v: 1, data: '' }, { v: 1, data: 'not base64!' }, { v: 1, data: 'A'.repeat(PICTURE_BYTES_MAX * 2) }, { v: 1 }])
      expect(parseShelfCopy(bad)).toBeNull();
  });
});
