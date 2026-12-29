/** Default pictures of SRD entries: the delivered files, and how they reach the browser in packs */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import backgrounds from '../../../data/srd/5.2.1/backgrounds.json';
import feats from '../../../data/srd/5.2.1/feats.json';
import items from '../../../data/srd/5.2.1/items.json';
import languages from '../../../data/srd/5.2.1/languages.json';
import monsters from '../../../data/srd/5.2.1/monsters.json';
import spells from '../../../data/srd/5.2.1/spells.json';
import subclasses from '../../../data/srd/5.2.1/subclasses.json';
import list from '../../../data/srd-pictures/pictures.json';
import type { createSupabaseServerClient, createSupabaseServiceClient } from '../../supabase';
import { parseCombatantImage } from '../../encounters/eventParts';
import { artPictures } from '../artPictures';
import { defaultImage, defaultPicturesOf, defaultPictureVersion, readDefaultPicture } from '../defaultPictures';
import { parseSrdImage } from '../overrides';
import { artPicturePath, defaultPicturePath, isDefaultPicture, PICTURE_KINDS, type PackKind } from '../pictureKinds';
import { parsePack } from '../picturePacks';
import { packOf, picturePack, picturePackAddresses } from '../picturePacksServer';

const folder = join(import.meta.dirname, '../../../data/srd-pictures');
const slugs = { item: items, monster: monsters, spell: spells, feat: feats, subclass: subclasses, background: backgrounds, language: languages };

describe('delivered files', () => {
  it.each(PICTURE_KINDS)('belong to entries of the SRD and are all listed (%s)', (kind) => {
    const known = new Set(slugs[kind].map(({ slug }) => slug));
    const pictures = defaultPicturesOf(kind);
    // Cards of one step show pictures only when every option has one
    if (['feat', 'subclass', 'background', 'language'].includes(kind)) expect(pictures).toHaveLength(known.size);
    else expect(pictures.length).toBeGreaterThan(0);
    expect(pictures.filter(({ slug }) => !known.has(slug))).toEqual([]);
    const wanted = pictures.flatMap(({ slug, wide }) => [`${slug}.avif`, ...(wide ? [`${slug}.wide.avif`, `${slug}.wide-large.avif`] : [])]);
    expect(existsSync(join(folder, kind)) ? readdirSync(join(folder, kind)).sort() : []).toEqual(wanted.sort());
  });

  it('tell their version by entry, and nothing for entries and kinds without one', () => {
    const [{ slug, version }] = defaultPicturesOf('item');
    expect(defaultPictureVersion('item', slug)).toBe(version);
    expect(defaultPictureVersion('item', 'periapt-of-health')).toBeNull();
    expect(defaultPictureVersion('feat', slug)).toBeNull();
  });

  it('name their sheet, model and day', () => {
    for (const picture of Object.values(list)) expect(picture).toMatchObject({ version: expect.stringMatching(/^[0-9a-f]{12}$/), sheet: expect.any(String), model: expect.any(String), painted: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it('stand with a wide one for monsters, in the sizes the views need', async () => {
    expect(defaultPicturesOf('monster').every(({ wide }) => wide)).toBe(true);
    expect([...defaultPicturesOf('item'), ...defaultPicturesOf('spell')].some(({ wide }) => wide)).toBe(false);
    const { slug } = defaultPicturesOf('monster')[0];
    expect(await sharp(await readDefaultPicture('monster', slug, 'square')).metadata()).toMatchObject({ width: 192, height: 192 });
    expect(await sharp(await readDefaultPicture('spell', defaultPicturesOf('spell')[0].slug, 'square')).metadata()).toMatchObject({ width: 192, height: 192 });
    expect(await sharp(await readDefaultPicture('monster', slug, 'wide')).metadata()).toMatchObject({ width: 569, height: 320 });
    expect(await sharp(await readDefaultPicture('monster', slug, 'wide-large')).metadata()).toMatchObject({ width: 960, height: 540 });
  });

  it('are not among the public files, where an address would name the entry', () => {
    expect(existsSync(join(import.meta.dirname, '../../../../public/srd-pictures'))).toBe(false);
  });
});

describe('the picture of an entry', () => {
  it('reads like one an admin gave, also in stored fights', () => {
    const image = defaultImage('monster', 'goblin-warrior');
    expect(parseSrdImage(image)).toEqual(image);
    expect(parseCombatantImage({ srd: image?.path })).toEqual({ srd: image?.path });
    expect(isDefaultPicture(image?.path ?? '')).toBe(true);
    expect(isDefaultPicture('monster/wolf/01a2a8db-3345-7635-9c8a-c057f77b77e5.webp')).toBe(false);
  });

  it('is null for entries without one', () => {
    expect(defaultImage('item', 'no-such-item')).toBeNull();
    expect(defaultImage('class', 'wizard')).toBeNull();
  });
});

describe('packs with default pictures', () => {
  const own = { path: 'monster/goblin-warrior/01a2a8db-3345-7635-9c8a-c057f77b77e5.jpg', width: 800, height: 600 };
  const serverWith = (rows: unknown[]) => {
    const chain = { select: () => chain, eq: () => chain, in: () => chain, not: () => chain, order: () => chain, range: () => chain, then: (resolve: (answer: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve) };
    return { from: () => chain } as unknown as ReturnType<typeof createSupabaseServerClient>;
  };
  const download = vi.fn(async () => ({ data: new Blob([new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: 'gray' } }).jpeg().toBuffer())]), error: null }));
  const service = { storage: { from: () => ({ download }) } } as unknown as NonNullable<ReturnType<typeof createSupabaseServiceClient>>;
  const pathsIn = async (rows: unknown[], kind: PackKind, slug: string) => parsePack((await picturePack(serverWith(rows), service, kind, packOf(slug)))!.body)?.map(({ path }) => path);

  it('hold them without asking the storage, and name none in an address', async () => {
    expect(await pathsIn([], 'item', 'longsword')).toContain(defaultPicturePath('item', 'longsword'));
    for (const kind of ['monster', 'wide', 'wide-large'] as const) expect(await pathsIn([], kind, 'goblin-warrior')).toContain(defaultPicturePath('monster', 'goblin-warrior'));
    expect(download).not.toHaveBeenCalled();
    expect((await picturePackAddresses(serverWith([]))).join()).not.toMatch(/longsword|goblin/);
  });

  it('hold the painted portraits, classes and creature types', async () => {
    const all = artPictures('art').map(({ id }) => id);
    expect(all).toEqual(expect.arrayContaining(['species-dwarf-2', 'class-wizard', 'monster-undead']));
    expect(all.some((id) => /^(event|banner|empty)-/.test(id))).toBe(false);
    for (const id of all) expect(await pathsIn([], 'art', id)).toContain(artPicturePath(id));
    const endings = artPictures('end').map(({ id }) => id);
    expect([...endings].sort()).toEqual(['event-caught', 'event-defeat', 'event-ended', 'event-escape', 'event-victory']);
    for (const id of endings) for (const kind of ['end', 'end-large'] as const) expect(await pathsIn([], kind, id)).toContain(artPicturePath(id));
    expect(artPictures('death').map(({ id }) => id)).toEqual(['event-death']);
    expect(await pathsIn([], 'death', 'event-death')).toEqual([artPicturePath('event-death')]);
    const places = artPictures('place').map(({ id }) => id);
    expect(places).toEqual(expect.arrayContaining(['banner-city', 'banner-forest', 'banner-underdark']));
    for (const id of places) expect(await pathsIn([], 'place', id)).toContain(artPicturePath(id));
    expect((await picturePackAddresses(serverWith([]))).join()).not.toMatch(/dwarf|wizard|undead|victory|defeat|caught|forest|banner/);
  });

  it("hold an admin's picture instead, while the wide one stays for stored fights", async () => {
    const rows = [{ kind: 'monster', slug: 'goblin-warrior', image: own }];
    const squares = await pathsIn(rows, 'monster', 'goblin-warrior');
    expect(squares).toContain(own.path);
    expect(squares).not.toContain(defaultPicturePath('monster', 'goblin-warrior'));
    for (const kind of ['wide', 'wide-large'] as const) {
      const wide = await pathsIn(rows, kind, 'goblin-warrior');
      expect(wide).toContain(defaultPicturePath('monster', 'goblin-warrior'));
      expect(wide).toContain(own.path);
    }
  });
});
