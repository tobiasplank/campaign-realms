/** In which order a page asks for the pictures of SRD entries: it must not tell who stands in a fight ([SEC-1]) */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackKind, ViewPackKind } from '../pictureKinds';

const order: string[] = [];
const idle: (() => void)[] = [];
const ends = new Map<PackKind, () => void>();

vi.mock('../../ui/whenIdle', () => ({ whenIdle: (run: () => void) => idle.push(run) }));
vi.mock('../../ui/pictures', () => ({ picturesWanted: () => true, onPicturesChange: () => () => undefined }));
vi.mock('../picturePacks', () => ({
  loadPacks: (kind: PackKind) => {
    order.push(kind);
    return new Promise<void>((resolve) => ends.set(kind, resolve));
  },
}));

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
/** The page's quiet moments, in the given order */
async function quiet(runs = idle.splice(0)) {
  for (const run of runs) run();
  await settled();
}

let desktop = false;
beforeEach(() => {
  desktop = false;
  vi.stubGlobal('window', { matchMedia: () => ({ matches: desktop }) });
  vi.resetModules();
  order.length = 0;
  idle.length = 0;
  ends.clear();
});

describe('askForPictures', () => {
  it.each<[string, ViewPackKind[]]>([
    ['the wide pictures first', ['wide', 'monster', 'wide']],
    ['the squares first', ['monster', 'monster', 'wide']],
    ['only the wide pictures', ['wide']],
  ])('loads the squares of monsters before the wide pictures when a view asks for %s', async (_name, kinds) => {
    const { askForPictures } = await import('../useSrdPicture');
    for (const kind of kinds) askForPictures(kind);
    await quiet();
    expect(order).toEqual(['monster']);
    ends.get('monster')?.();
    await settled();
    expect(order).toEqual(['monster', 'wide']);
  });

  it('loads the larger pictures on desktops, in the same order, and one size only', async () => {
    desktop = true;
    const { askForPictures } = await import('../useSrdPicture');
    for (const kind of ['wide', 'item', 'end'] as const) askForPictures(kind);
    await quiet();
    for (const kind of ['monster', 'item'] as const) ends.get(kind)?.();
    await settled();
    ends.get('wide-large')?.();
    await settled();
    expect(order).toEqual(['monster', 'item', 'wide-large', 'end-large']);
  });

  it('keeps the order when the quiet moments come the other way round', async () => {
    const { askForPictures } = await import('../useSrdPicture');
    askForPictures('wide');
    await quiet(idle.splice(0).reverse());
    expect(order).toEqual(['monster']);
  });

  it('loads the endings, the painting of a death and surroundings after everything else, and nothing waits for them', async () => {
    const { askForPictures } = await import('../useSrdPicture');
    askForPictures('item');
    askForPictures('end');
    askForPictures('death');
    askForPictures('place');
    await quiet();
    expect(order).toEqual(['item']);
    ends.get('item')?.();
    await settled();
    expect(order).toEqual(['item', 'end', 'death', 'place']);
    askForPictures('wide');
    await quiet();
    ends.get('monster')?.();
    await settled();
    expect(order).toEqual(['item', 'end', 'death', 'place', 'monster', 'wide']);
  });
});
