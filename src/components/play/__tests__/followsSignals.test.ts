/**
 * An open NPC page follows its play state by the signals of the campaign: what
 * a DM role stores elsewhere (a rest, damage a fight booked) shows at once,
 * and what was changed here goes on top of it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import { catchUpStatBlock } from '../../../lib/npcs/rebase';
import { emptyStatBlockPlay, restStatBlock, type NpcStatBlockPlay } from '../../../lib/npcs/statBlock';
import { fakeDocument } from './fakeReact';
import { usePlayState, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));

const key = new Uint8Array(32);
let stored: { value: NpcStatBlockPlay; revision: number };
let heard: number | null;
let reads: number;
let conflicts: number;
/** While the newest state loads */
let during: (() => void) | null;
let shown: ReturnType<typeof fakeDocument>;
let play: PlayStateStore<NpcStatBlockPlay>;
let opened: typeof stored;

const handleOf = (revision: number): SectionHandle => ({ key, keyVersion: 1, revision });
const store = async (value: NpcStatBlockPlay, handle: SectionHandle) => {
  if (handle.revision !== stored.revision) throw new CharacterApiError(409, 'changed');
  stored = { value, revision: handle.revision + 1 };
  return handleOf(stored.revision);
};
const draw = () =>
  page.render(() => {
    play = usePlayState<NpcStatBlockPlay>({
      keyVersion: 1,
      initial: opened.value,
      handle: opened.revision > 0 ? handleOf(opened.revision) : null,
      enabled: true,
      store,
      rebase: async (local) => {
        reads++;
        const { value, revision } = stored;
        await new Promise((resolve) => setTimeout(resolve, 50));
        during?.();
        during = null;
        return catchUpStatBlock(local, { value, handle: handleOf(revision) });
      },
      heard,
      onConflict: () => void conflicts++,
    });
  });
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    draw();
  }
};
/** Another member stores, and the page loads the NPC again with the signal */
const elsewhere = (value: NpcStatBlockPlay) => {
  stored = { value, revision: stored.revision + 1 };
  heard = stored.revision;
};
const open = (value: NpcStatBlockPlay, revision: number) => {
  page.reset();
  stored = opened = { value, revision };
  heard = revision || null;
  draw();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  shown = fakeDocument();
  vi.stubGlobal('document', shown);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  reads = conflicts = 0;
  during = null;
  open({ ...emptyStatBlockPlay(), damage: 9, legendaryResistances: 2 }, 3);
});
afterEach(() => {
  page.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('shows a rest another DM role took, and goes on from there', async () => {
  elsewhere(restStatBlock(stored.value));
  await wait(200);
  expect(play.state).toEqual(emptyStatBlockPlay());
  play.update({ ...play.state, damage: 2 });
  await wait(3000);
  expect([stored.value.damage, stored.revision, conflicts]).toEqual([2, 5, 0]);
});

it('asks for nothing when the page hears of its own save', async () => {
  play.update({ ...play.state, damage: 11 });
  await wait(3000);
  heard = stored.revision;
  await wait(1000);
  expect([reads, stored.revision]).toEqual([0, 4]);
});

it('shows the first play state another member stored', async () => {
  open(emptyStatBlockPlay(), 0);
  elsewhere({ ...emptyStatBlockPlay(), damage: 5 });
  await wait(200);
  expect(play.state.damage).toBe(5);
});

it('puts a change made here at the same moment on top', async () => {
  play.update({ ...play.state, damage: 12 });
  elsewhere({ ...stored.value, inLair: true });
  await wait(3000);
  expect([stored.value.damage, stored.value.inLair, play.state, conflicts]).toEqual([12, true, stored.value, 0]);
});

it('does not miss what is stored while the newest state loads', async () => {
  elsewhere({ ...stored.value, damage: 10 });
  during = () => {
    elsewhere({ ...stored.value, damage: 20 });
    draw();
  };
  await wait(400);
  expect(play.state.damage).toBe(20);
});

it('waits while someone types', async () => {
  shown.focus();
  elsewhere({ ...stored.value, damage: 1 });
  await wait(1000);
  expect(play.state.damage).toBe(9);
  shown.blur();
  await wait(1000);
  expect(play.state.damage).toBe(1);
});
