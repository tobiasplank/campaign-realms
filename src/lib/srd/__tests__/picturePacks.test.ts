/** Packs with small pictures of SRD entries: format, addresses, versions and what a page asks for */
import { afterEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type { createSupabaseServerClient, createSupabaseServiceClient } from '../../supabase';
import { loadPacks, PACK_COUNT, parsePack, writePack } from '../picturePacks';
import { packOf, picturePack, picturePackAddresses, smallPicture } from '../picturePacksServer';

afterEach(() => vi.unstubAllGlobals());

const id = '01a2a8db-3345-7635-9c8a-c057f77b77e5';
const pathOf = (kind: string, slug: string, file = id) => `${kind}/${slug}/${file}.jpg`;
const bytes = (...values: number[]) => new Uint8Array(values);

describe('pack format', () => {
  const pictures = [
    { path: pathOf('item', 'longsword'), bytes: bytes(1, 2, 3) },
    { path: pathOf('item', 'shield'), bytes: bytes(4) },
  ];

  it('gives back what was written', () => {
    expect(parsePack(writePack(pictures))?.map(({ path, bytes: read }) => ({ path, bytes: new Uint8Array(read) }))).toEqual(pictures);
    expect(parsePack(writePack([]))).toEqual([]);
  });

  const withList = (list: unknown, rest = bytes(1)) => {
    const text = new TextEncoder().encode(typeof list === 'string' ? list : JSON.stringify(list));
    const pack = new Uint8Array(4 + text.length + rest.length);
    new DataView(pack.buffer).setUint32(0, text.length);
    pack.set(text, 4);
    pack.set(rest, 4 + text.length);
    return pack;
  };

  it.each([
    ['too short', bytes(0, 0)],
    ['a list longer than the pack', bytes(0, 0, 1, 0, 1)],
    ['no JSON', withList('nope')],
    ['no list', withList({})],
    ['unknown keys', withList([{ path: pathOf('item', 'shield'), size: 1, name: 'x' }])],
    ['a foreign path', withList([{ path: 'https://example.test/x.webp', size: 1 }])],
    ['an empty picture', withList([{ path: pathOf('item', 'shield'), size: 0 }])],
    ['a picture past the end', withList([{ path: pathOf('item', 'shield'), size: 2 }])],
    ['bytes left over', withList([{ path: pathOf('item', 'shield'), size: 1 }], bytes(1, 2))],
  ])('refuses %s', (_name, pack) => {
    expect(parsePack(pack)).toBeNull();
  });
});

interface Row {
  kind: string;
  slug: string;
  image: unknown;
}
const row = (kind: string, slug: string, file = id): Row => ({ kind, slug, image: { path: pathOf(kind, slug, file), width: 800, height: 600 } });

function serverWith(rows: readonly Row[]) {
  const chain = { select: () => chain, eq: () => chain, in: () => chain, not: () => chain, order: () => chain, then: (resolve: (answer: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve) };
  return { from: () => chain } as unknown as ReturnType<typeof createSupabaseServerClient>;
}

function serviceWith(download: (path: string) => Promise<Blob | null>) {
  const calls: string[] = [];
  const service = {
    storage: { from: () => ({ download: async (path: string) => (calls.push(path), { data: await download(path), error: null }) }) },
  } as unknown as NonNullable<ReturnType<typeof createSupabaseServiceClient>>;
  return { service, calls };
}
const picture = async () => new Blob([new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: 'gray' } }).jpeg().toBuffer())]);

describe('packs on the server', () => {
  it('renews only the pack of a changed picture', async () => {
    const slugs = Array.from({ length: 40 }, (_, index) => `item-${index}`);
    const before = await picturePackAddresses(serverWith(slugs.map((slug) => row('item', slug))));
    const after = await picturePackAddresses(serverWith(slugs.map((slug) => row('item', slug, slug === 'item-7' ? id.replace('01', '02') : id))));
    expect(before).toHaveLength(PACK_COUNT);
    expect(after.filter((address) => !before.includes(address))).toEqual([expect.stringContaining(`/item/${packOf('item-7')}?`)]);
  });

  it('names no entry in an address', async () => {
    const addresses = await picturePackAddresses(serverWith([row('item', 'longsword'), row('monster', 'wolf'), row('class', 'wizard')]));
    expect(addresses).toHaveLength(2);
    expect(addresses.join()).not.toMatch(/longsword|wolf|wizard/);
  });

  it('makes a pack once, and again only for another version', async () => {
    const { service, calls } = serviceWith(picture);
    const first = await picturePack(serverWith([row('spell', 'light')]), service, 'spell', packOf('light'));
    const again = await picturePack(serverWith([row('spell', 'light')]), service, 'spell', packOf('light'));
    expect(calls).toHaveLength(1);
    expect(again?.body).toBe(first?.body);
    expect(first?.complete).toBe(true);
    expect(parsePack(first!.body)?.map(({ path }) => path)).toEqual([pathOf('spell', 'light')]);
    const changed = await picturePack(serverWith([row('spell', 'light', id.replace('01', '02'))]), service, 'spell', packOf('light'));
    expect(changed?.version).not.toBe(first?.version);
    expect(calls).toHaveLength(2);
  });

  it('leaves out a file that is gone and says the pack is not complete', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { service } = serviceWith(async () => null);
    const file = await picturePack(serverWith([row('monster', 'wolf')]), service, 'monster', packOf('wolf'));
    expect(file?.complete).toBe(false);
    expect(parsePack(file!.body)).toEqual([]);
    vi.restoreAllMocks();
  });

  it('keeps the shown part sharp', async () => {
    const source = new Uint8Array(await sharp({ create: { width: 1000, height: 800, channels: 3, background: 'gray' } }).jpeg().toBuffer());
    const image = { path: pathOf('item', 'shield'), width: 1000, height: 800 };
    expect(await sharp(await smallPicture(source, 'item', image)).metadata()).toMatchObject({ format: 'webp', width: 320, height: 256 });
    const cropped = { ...image, crops: { avatar: { x: 0, y: 0, width: 0.5, height: 0.5 } } };
    expect(await sharp(await smallPicture(source, 'item', cropped)).metadata()).toMatchObject({ width: 640, height: 512 });
  });
});

describe('what a page asks for', () => {
  it('is every pack of the kind; one that fails does not cost the others', async () => {
    const asked: string[] = [];
    const addresses = [`/api/srd/pictures/item/0?v=${'a'.repeat(16)}`, `/api/srd/pictures/item/3?v=${'b'.repeat(16)}`, `/api/srd/pictures/monster/1?v=${'c'.repeat(16)}`];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      if (url === '/api/srd/pictures') return new Response(JSON.stringify({ success: true, packs: addresses }));
      return url === addresses[1] ? new Response(null, { status: 500 }) : new Response(writePack([{ path: pathOf('item', 'shield'), bytes: bytes(9) }]));
    });
    const arrived: string[] = [];
    await expect(loadPacks('item', (pack) => arrived.push(...pack.map(({ path }) => path)))).rejects.toThrow('HTTP 500');
    expect(asked).toEqual(['/api/srd/pictures', addresses[0], addresses[1]]);
    expect(arrived).toEqual([pathOf('item', 'shield')]);
  });
});
