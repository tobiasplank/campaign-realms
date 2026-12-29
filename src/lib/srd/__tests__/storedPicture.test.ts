/** The picture a stored fight names, after an admin replaced or removed it */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultPicturePath } from '../pictureKinds';
import type { PackedPicture } from '../picturePacks';

const OLD = 'monster/bandit/0193a1b2-0000-7000-8000-0000000000f1.webp';
const NEW = 'monster/bandit/0193a1b2-0000-7000-8000-0000000000f2.webp';
const DEFAULT = defaultPicturePath('monster', 'bandit');
const crop = { x: 0.1, y: 0, width: 0.5, height: 0.5 };

let pack: PackedPicture[] = [];
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useEffect: (run: () => void) => run(), useSyncExternalStore: (_: unknown, read: () => unknown) => read() }));
vi.mock('../../ui/whenIdle', () => ({ whenIdle: (run: () => void) => run() }));
vi.mock('../../ui/pictures', () => ({ picturesWanted: () => true, onPicturesChange: () => () => undefined }));
vi.mock('../picturePacks', () => ({ loadPacks: async (_: string, onPack: (pictures: PackedPicture[]) => void) => onPack(pack) }));

const picture = (path: string): PackedPicture => ({ path, bytes: new Uint8Array(12) });
/** What a fight shows that stored `path`, before and after the packs arrived */
async function shown(path: string, kind: 'monster' | 'wide' = 'monster') {
  const { useStoredPicture } = await import('../useSrdPicture');
  // Hooks are stand-ins here: no component is needed
  const read = useStoredPicture.bind(null, kind, { srd: path, crop });
  const before = read();
  await vi.waitFor(async () => expect((await import('../useSrdPicture')).usePicturesEnded(kind)).toBe(true));
  return { before, after: read() };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  pack = [];
});

describe('useStoredPicture', () => {
  it('shows the stored picture with its crop while it is there', async () => {
    pack = [picture(OLD), picture('monster/wolf/0193a1b2-0000-7000-8000-0000000000f3.webp')];
    const { before, after } = await shown(OLD);
    expect(before).toEqual({ path: OLD, src: null, crop });
    expect(after).toEqual({ path: OLD, src: expect.stringMatching(/^blob:/), crop });
  });

  it.each([['replaced by an admin', OLD, NEW], ['removed again', OLD, DEFAULT], ['given instead of the default one', DEFAULT, NEW]])('shows the one of today without the old crop when it was %s', async (_, stored, now) => {
    pack = [picture(now)];
    expect((await shown(stored)).after).toEqual({ path: now, src: expect.stringMatching(/^blob:/), crop: undefined });
  });

  it('prefers the picture an admin gave where the pack holds the default one too', async () => {
    pack = [picture(NEW), picture(DEFAULT)];
    expect((await shown(OLD, 'wide')).after.path).toBe(NEW);
  });

  it('shows none of another entry', async () => {
    pack = [picture('monster/bandit-captain/0193a1b2-0000-7000-8000-0000000000f4.webp')];
    expect((await shown(OLD)).after).toEqual({ path: OLD, src: null, crop });
  });
});
