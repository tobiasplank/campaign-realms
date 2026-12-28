/** Packs with small pictures of SRD entries: format, addresses, versions and what a page asks for */
import { afterEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type { createSupabaseServerClient, createSupabaseServiceClient } from '../../supabase';
import { loadPacks, PACK_COUNT, parsePack, writePack } from '../picturePacks';
import { packOf, picturePack, picturePackAddresses, smallPicture } from '../picturePacksServer';

// Only what admins gave; the default pictures and painted portraits have their own test
vi.mock('../artPictures', () => ({ ART_PACKS: [], artPictures: () => [], readArtPicture: () => Promise.reject(new Error('none')) }));
vi.mock('../../../data/srd-pictures/pictures.json', () => ({ default: {} }));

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

/** Answers at most 1000 rows, as PostgREST does */
function serverWith(rows: readonly Row[]) {
  let asked = [0, 999];
  const chain = { select: () => chain, eq: () => chain, in: () => chain, not: () => chain, order: () => chain, range: (from: number, to: number) => ((asked = [from, to]), chain), then: (resolve: (answer: unknown) => unknown) => Promise.resolve({ data: rows.slice(asked[0], Math.min(asked[1] + 1, asked[0] + 1000)), error: null }).then(resolve) };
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
    // The item, and the monster as a square and in both sizes for the cards of fights
    expect(addresses).toHaveLength(4);
    expect(addresses.join()).not.toMatch(/longsword|wolf|wizard/);
  });

  it('has the size of the desktop pictures in the version of their pack alone', async () => {
    const addresses = await picturePackAddresses(serverWith([row('monster', 'wolf')]));
    const [square, small, large] = ['monster', 'wide', 'wide-large'].map((kind) => addresses.find((address) => address.includes(`/${kind}/`))?.split('?')[1]);
    expect(small).toBe(square);
    expect(large).not.toBe(small);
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

  it('reads every picture when there are more than one answer holds', async () => {
    const items = Array.from({ length: 1000 }, (_, index) => row('item', `item-${index}`));
    const spells = Array.from({ length: 100 }, (_, index) => row('spell', `spell-${index}`));
    const addresses = await picturePackAddresses(serverWith([...items, ...spells]));
    expect(addresses.filter((address) => address.includes('/spell/'))).toHaveLength(PACK_COUNT);
    const { service, calls } = serviceWith(async () => null);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await picturePack(serverWith([...items, ...spells]), service, 'spell', 0);
    expect(calls).toHaveLength(spells.filter(({ slug }) => packOf(slug) === 0).length);
    vi.restoreAllMocks();
  });

  it('makes one pack at a time, once for everyone who asks', async () => {
    let running = 0;
    let most = 0;
    const { service, calls } = serviceWith(async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return picture();
    });
    const rows = [row('item', 'rope'), row('monster', 'bear')];
    const ask = (kind: 'item' | 'monster', slug: string) => picturePack(serverWith(rows), service, kind, packOf(slug));
    await Promise.all(Array.from({ length: 20 }, (_, index) => (index % 2 ? ask('item', 'rope') : ask('monster', 'bear'))));
    expect(calls).toHaveLength(2);
    expect(most).toBe(1);
  });

  it('gives up on a file that hangs, so the other packs go on', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const limits: number[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      limits.push(ms);
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 5);
      return controller.signal;
    });
    const hanging = {
      storage: { from: () => ({ download: (_path: string, _options: unknown, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))) }) },
    } as unknown as NonNullable<ReturnType<typeof createSupabaseServiceClient>>;
    const stuck = picturePack(serverWith([row('spell', 'web')]), hanging, 'spell', packOf('web'));
    const next = picturePack(serverWith([row('spell', 'jump')]), serviceWith(picture).service, 'spell', packOf('jump'));
    expect((await stuck)?.complete).toBe(false);
    expect((await next)?.complete).toBe(true);
    expect(limits[0]).toBe(15_000);
    vi.restoreAllMocks();
  });

  it('tries only the missing picture again, once for all, after a minute and then later each time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const slugs = Array.from({ length: 200 }, (_, index) => `gem-${index}`).filter((slug) => packOf(slug) === packOf('gem-0')).slice(0, 2);
    const gone = pathOf('item', slugs[1]);
    let there = false;
    const { service, calls } = serviceWith(async (path) => (path === gone && !there ? null : picture()));
    const ask = () => picturePack(serverWith(slugs.map((slug) => row('item', slug))), service, 'item', packOf('gem-0'));
    const settled = () => new Promise((resolve) => setTimeout(resolve, 50));
    expect((await ask())?.complete).toBe(false);
    expect(calls).toHaveLength(2);
    now.mockReturnValue(1_000_000 + 59_000);
    await ask();
    expect(calls).toHaveLength(2);
    now.mockReturnValue(1_000_000 + 60_000);
    const answers = await Promise.all(Array.from({ length: 20 }, ask));
    expect(answers.every((answer) => answer?.complete === false)).toBe(true);
    await settled();
    expect(calls.slice(2)).toEqual([gone]);
    there = true;
    now.mockReturnValue(1_000_000 + 60_000 + 119_000);
    await ask();
    await settled();
    expect(calls).toHaveLength(3);
    now.mockReturnValue(1_000_000 + 60_000 + 120_000);
    await ask();
    // The missing picture is made in the background, which takes longer on a busy machine
    const whole = await vi.waitFor(async () => {
      const answer = await ask();
      expect(answer?.complete).toBe(true);
      return answer;
    }, 4000);
    expect(parsePack(whole!.body)).toHaveLength(2);
    expect(calls).toHaveLength(4);
    vi.restoreAllMocks();
  });

  it('keeps the shown part sharp', async () => {
    const source = new Uint8Array(await sharp({ create: { width: 1000, height: 800, channels: 3, background: 'gray' } }).jpeg().toBuffer());
    const image = { path: pathOf('item', 'shield'), width: 1000, height: 800 };
    expect(await sharp(await smallPicture(source, 'item', image)).metadata()).toMatchObject({ format: 'webp', width: 200, height: 160 });
    const cropped = { ...image, crops: { avatar: { x: 0, y: 0, width: 0.5, height: 0.5 } } };
    expect(await sharp(await smallPicture(source, 'item', cropped)).metadata()).toMatchObject({ width: 400, height: 320 });
    expect(await sharp(await smallPicture(source, 'monster', cropped)).metadata()).toMatchObject({ width: 480, height: 384 });
  });

  it('keeps a wide monster picture with its square on the right at the height of a fight card', async () => {
    const source = new Uint8Array(await sharp({ create: { width: 1280, height: 720, channels: 3, background: 'gray' } }).jpeg().toBuffer());
    const image = { path: pathOf('monster', 'wolf'), width: 1280, height: 720, crops: { avatar: { x: 0.4375, y: 0, width: 0.5625, height: 1 } } };
    expect(await sharp(await smallPicture(source, 'wide', image)).metadata()).toMatchObject({ width: 569, height: 320 });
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
