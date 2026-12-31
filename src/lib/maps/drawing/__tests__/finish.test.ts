/** "Done": what reaches the players' map, and what happens when something goes wrong on the way; server and painter are replaced here */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../campaign/keys';
import type { Identity } from '../../../crypto/identity';
import type { MapPayload } from '../../map';
import type { MapMarks } from '../../marks';
import type { OpenMap } from '../../marksStore';
import { NO_ROADS, splitRoads } from '../../network/roads';
import type { MapSource, MapUploadParts } from '../../upload';
import type { FinishInput } from '../finish';
import type { DrawnScene } from '../paint';
import type { DrawingPart, LinePart, PlacePart } from '../parts';
import type { DrawingSettings } from '../settings';
import type { DrawingAction } from '../wire';
import { barrel, idOf, room } from './examples';

const world = vi.hoisted(() => ({
  map: null as { payload: MapPayload; revision: number } | null,
  locked: false,
  painted: [] as { scene: DrawnScene; pixels: number }[],
  created: [] as Record<string, unknown>[],
  deleted: [] as string[],
  actions: [] as DrawingAction[],
  marks: [] as MapMarks[],
  /** Another DM saves the map this many times in between */
  between: 0,
  refuseSave: null as Error | null,
  /** The map is stored, but the answer never comes */
  loseAnswer: false,
  /** What another DM does to the places in between */
  movePlaces: null as MapPayload['places'] | null,
  /** Reading the maps fails once the picture is sent */
  deaf: false,
  outline: [] as { id: string }[],
  /** Id of the stored map */
  id: 'm',
  loseMade: null as 'stored' | 'unknown' | 'taken' | null,
  keepMade: false,
  refuseAction: null as { action: string; error: Error } | null,
  uploadFails: false,
  refuseMarks: false,
  /** The device sleeps this long while it uploads, or before its second try */
  sleeps: 0,
  sleepsLater: 0,
}));

const HOUR = 60 * 60 * 1000;
const asleep = (hours: number) => hours > 0 && vi.setSystemTime(Date.now() + hours * HOUR);
const paint = async (source: MapSource) => {
  if (source instanceof Blob) throw new Error('a drawing is painted, not cut');
  await source(new Uint8Array(32));
};
vi.mock('../../cutBeside', () => ({
  cutterBeside: (_: unknown, { scene, pixels }: { scene: DrawnScene; pixels: number }) => {
    world.painted.push({ scene, pixels });
    return Promise.resolve(null);
  },
  openCutterBeside: vi.fn(),
}));
vi.mock('../../upload', async (original) => ({
  ...(await original<object>()),
  uploadMapPicture: async (target: { campaignId: string }, source: MapSource, _: unknown, parts: MapUploadParts) => {
    await paint(source);
    if (world.uploadFails) {
      await parts.remove(target.campaignId, ['half']);
      throw new Error('stopped');
    }
    asleep(world.sleeps);
    const { pixels, scene } = world.painted[world.painted.length - 1];
    return { width: scene.width * pixels, height: scene.height * pixels, key: 'new key', files: [{ path: 'new', lengths: [1] }] };
  },
}));
vi.mock('../../store', async (original) => ({
  ...(await original<object>()),
  createMap: async ({ picture, id, ...rest }: { picture: MapSource; id: string }) => {
    await paint(picture);
    world.created.push(rest);
    if (world.loseMade) {
      if (world.loseMade === 'taken') throw new ContentRequestError(409, '');
      if (world.loseMade === 'stored') world.outline = [{ id }];
      throw new TypeError('line');
    }
    return { handle: { id }, placed: true };
  },
  deleteMap: (_: string, { id }: { id: string }) => (world.keepMade ? Promise.reject(new TypeError('line')) : Promise.resolve(void world.deleted.push(id))),
}));
vi.mock('../../marksStore', async (original) => ({
  ...(await original<object>()),
  loadMaps: () => {
    if (world.deaf && world.painted.length > 0) return Promise.reject(new TypeError('line'));
    const handle = { id: world.id, visibility: 'party', revision: world.map?.revision };
    const maps = world.map && !world.locked ? [{ id: world.id, map: { payload: world.map.payload, handle, rekeyRequired: false, savedAt: '' }, secret: null, secretIds: [] }] : [];
    return Promise.resolve({ maps, locked: world.locked ? [{ id: world.id }] : [], secretRows: [] });
  },
  saveMarks: (_: string, __: OpenMap, marks: MapMarks) => (world.refuseMarks ? Promise.reject(new TypeError('line')) : Promise.resolve(void world.marks.push(marks))),
}));
vi.mock('../client', async (original) => ({
  ...(await original<object>()),
  sendDrawingAction: (_: string, action: DrawingAction) => {
    world.actions.push(action);
    return world.refuseAction?.action === action.action ? Promise.reject(world.refuseAction.error) : Promise.resolve();
  },
}));
vi.mock('../../../campaignContent/client', async (original) => {
  const actual = await original<typeof import('../../../campaignContent/client')>();
  return {
    ...actual,
    requestContentOutline: () => (world.loseMade === 'unknown' ? Promise.reject(new TypeError('line')) : Promise.resolve(world.outline)),
    saveCampaignContent: (_: unknown, { payload, previous }: { payload: MapPayload; previous: { revision: number } }) => {
      if (!world.map) return Promise.reject(new actual.ContentRequestError(404, ''));
      if (world.refuseSave) return Promise.reject(world.refuseSave);
      if (world.between > 0) {
        world.between -= 1;
        asleep(world.sleepsLater);
        world.map = { payload: { ...world.map.payload, title: 'Renamed', ...(world.movePlaces ? { places: world.movePlaces } : {}) }, revision: world.map.revision + 1 };
      }
      if (world.map.revision !== previous.revision) return Promise.reject(new actual.ContentRequestError(409, ''));
      world.map = { payload, revision: previous.revision + 1 };
      if (world.loseAnswer) return Promise.reject(new TypeError('line'));
      return Promise.resolve({ id: 'm', visibility: 'party', revision: previous.revision + 1 });
    },
  };
});

const { ContentRequestError } = await import('../../../campaignContent/client');
const { DrawingRequestError } = await import('../client');
const { finishDrawing, firstMapId, FinishConflictError, FinishOverwritesError, FinishUnknownError, marksIn, pixelsFor } = await import('../finish');

const settings: DrawingSettings = { title: 'Lantern house', x: 0, y: 0, width: 32, height: 20, ground: 'meadow@1', cell: { value: 5, unit: 'ft' }, grid: { shape: 'square', color: 'dark', opacity: 40, shown: true } };
const parts: DrawingPart[] = [room(1), barrel(2)];
const old: MapPayload = { v: 1, title: 'Lantern house', folder: 'Harbour', placeId: null, picture: { width: 4096, height: 2560, key: 'old key', files: [{ path: 'old', lengths: [1] }] }, grid: null, cell: null, north: 30, links: [], places: [{ id: 'p', x: 100, y: 200, nodeId: 'mill' }], roads: { lines: [], bridges: [], off: true } };
const finish = (change: { parts?: DrawingPart[]; settings?: Partial<DrawingSettings>; mapId?: string | null; agreed?: FinishInput['agreed'] } = {}) =>
  finishDrawing({ campaignId: 'c', drawing: { id: idOf(9), mapId: change.mapId === undefined ? 'm' : change.mapId }, settings: { ...settings, ...change.settings }, parts: change.parts ?? parts, agreed: change.agreed ?? [] }, {} as CampaignKeys, {} as Identity);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(world, { map: { payload: old, revision: 4 }, locked: false, painted: [], created: [], deleted: [], actions: [], marks: [], between: 0, refuseSave: null, loseAnswer: false, movePlaces: null, deaf: false, outline: [], id: 'm', loseMade: null, keepMade: false, refuseAction: null, uploadFails: false, refuseMarks: false, sleeps: 0, sleepsLater: 0 });
});
afterEach(() => vi.useRealTimers());

describe('the first "Done"', () => {
  it('makes a map and names it in the drawing', async () => {
    const { mapId, ...made } = await finish({ mapId: null, settings: { placeId: idOf(7) } });
    expect(made).toMatchObject({ outcome: 'new', placed: true, finished: { pixels: 128 } });
    expect(world.created).toEqual([{ campaignId: 'c', title: 'Lantern house', folder: '', placeId: idOf(7), cell: settings.cell, grid: { ...settings.grid, size: 128, originX: 64, originY: 64 }, noTravel: true }]);
    expect(world.actions).toEqual([{ action: 'link', drawingId: idOf(9), mapId }]);
  });

  it('takes the map back when it can not be named', async () => {
    world.refuseAction = { action: 'link', error: new DrawingRequestError(409, '') };
    await expect(finish({ mapId: null })).rejects.toBeInstanceOf(FinishConflictError);
    expect(world.deleted).toEqual(world.actions.map((action) => 'mapId' in action && action.mapId));
    expect(world.deleted).toHaveLength(1);
  });

  it('takes the map back when the line breaks while naming it, and says so when even that fails', async () => {
    world.refuseAction = { action: 'link', error: new DrawingRequestError(500, '') };
    await expect(finish({ mapId: null })).rejects.toMatchObject({ status: 500 });
    expect(world.deleted).toHaveLength(1);
    world.keepMade = true;
    await expect(finish({ mapId: null })).rejects.toBeInstanceOf(FinishUnknownError);
  });

  it('goes on with a map that was stored without an answer', async () => {
    world.loseMade = 'stored';
    const { mapId, outcome } = await finish({ mapId: null });
    expect([mapId, outcome]).toEqual([world.outline[0].id, 'new']);
    expect(world.actions).toMatchObject([{ action: 'link', mapId }]);
    world.loseMade = 'unknown';
    await expect(finish({ mapId: null })).rejects.toBeInstanceOf(FinishUnknownError);
  });

  it('finds the map of an earlier try instead of making a second one', async () => {
    const id = await firstMapId(idOf(9));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await firstMapId(idOf(8))).not.toBe(id);
    world.id = id;
    expect(await finish({ mapId: null })).toMatchObject({ mapId: id, outcome: 'new' });
    expect(world.created).toEqual([]);
    expect(world.actions).toMatchObject([{ action: 'link', mapId: id }, { action: 'tidy', mapId: id, keep: ['new'], replaced: ['old'] }]);
    world.refuseAction = { action: 'link', error: new DrawingRequestError(500, '') };
    await expect(finish({ mapId: null })).rejects.toMatchObject({ status: 500 });
    expect(world.deleted).toEqual([]);
  });

  it('is a conflict when another DM made the map meanwhile', async () => {
    world.loseMade = 'taken';
    await expect(finish({ mapId: null })).rejects.toBeInstanceOf(FinishConflictError);
    expect(world.actions).toEqual([]);
  });

  it('makes a new one when the map was deleted, but none beside a map that can not be opened', async () => {
    world.map = null;
    expect((await finish()).outcome).toBe('new');
    world.locked = true;
    await expect(finish()).rejects.toThrow('map locked');
    expect(world.created).toHaveLength(1);
  });
});

describe('travel roads of a drawing', () => {
  const road = (change: Partial<LinePart> = {}): LinePart => ({ id: idOf(20), kind: 'line', order: 0, line: 'road', material: 'gravel@1', points: [{ x: 1, y: 1 }, { x: 9, y: 1 }], width: 1, ...change });
  const land = { cell: { value: 1, unit: 'mi' as const } };
  const plain: MapPayload = { ...old, roads: undefined };

  it('reach the map with its first picture', async () => {
    world.id = await firstMapId(idOf(9));
    world.map = null;
    // The map is there as soon as it was made
    const made = finish({ mapId: null, settings: land, parts: [road()] });
    world.map = { payload: plain, revision: 1 };
    const result = await made;
    expect(result).toMatchObject({ marked: true, roads: { taken: 1, hidden: 0, left: 0 }, finished: { roads: [{ part: idOf(20) }] } });
    expect(world.marks[0].roads.lines).toMatchObject([{ kind: 'road', points: [{ x: 128, y: 128 }, { x: 1152, y: 128 }] }]);
  });

  it('are hidden before the new picture is stored', async () => {
    world.map = { payload: plain, revision: 4 };
    const { finished } = await finish({ settings: land, parts: [road()] });
    const { roads } = world.marks[0];
    world.map = { payload: { ...plain, roads: splitRoads(roads).open }, revision: 5 };
    world.marks = [];
    world.painted = [];
    world.uploadFails = true;
    await expect(finish({ settings: { ...land, finished }, parts: [road({ secret: true })] })).rejects.toThrow('stopped');
    expect(world.marks).toHaveLength(1);
    expect([...world.marks[0].roads.hidden]).toEqual([roads.lines[0].id]);
  });

  it('stay as they are when they could not be stored, so the next "Done" tries again', async () => {
    world.map = { payload: plain, revision: 4 };
    world.refuseMarks = true;
    const { finished, roads, marked } = await finish({ settings: land, parts: [road()] });
    expect([roads, marked, finished.roads]).toEqual([null, false, undefined]);
  });

  it('come over once although the drawing never heard of them', async () => {
    world.map = { payload: plain, revision: 4 };
    await finish({ settings: land, parts: [road()] });
    const { roads } = world.marks[0];
    world.map = { payload: { ...plain, roads: splitRoads(roads).open }, revision: 5 };
    world.marks = [];
    await finish({ settings: land, parts: [road({ secret: true })] });
    expect(world.marks.at(-1)?.roads.lines).toHaveLength(1);
    expect([...(world.marks.at(-1)?.roads.hidden ?? [])]).toEqual([roads.lines[0].id]);
  });

  it('say which of them another DM changed while the picture was on its way', async () => {
    world.map = { payload: plain, revision: 4 };
    const { finished } = await finish({ settings: land, parts: [road()] });
    const { roads } = world.marks[0];
    const lines = roads.lines.map((line) => ({ ...line, own: true as const, points: [{ x: 1, y: 1 }, { x: 90, y: 90 }] }));
    world.map = { payload: { ...plain, roads: splitRoads({ ...roads, lines }).open }, revision: 5 };
    const result = await finish({ settings: { ...land, finished }, parts: [road({ points: [{ x: 1, y: 1 }, { x: 9, y: 5 }] })] });
    expect(result.roads).toMatchObject({ taken: 0, waiting: [{ how: 'changed', kind: 'road' }] });
    expect(world.map.payload.roads?.lines).toMatchObject([{ points: lines[0].points }]);
  });
});

describe('a later "Done"', () => {
  it('replaces only the picture and lets the old one go', async () => {
    expect(await finish()).toMatchObject({ mapId: 'm', outcome: 'changed' });
    expect(world.map?.payload).toMatchObject({ title: 'Lantern house', folder: 'Harbour', north: 30, places: old.places, picture: { key: 'new key' } });
    expect(world.actions).toEqual([{ action: 'tidy', drawingId: idOf(9), mapId: 'm', revision: 5, keep: ['new'], replaced: ['old'] }]);
    expect(world.marks).toEqual([]);
  });

  it('takes the spot of the grid from the drawing and its look from the map', async () => {
    const look = { color: 'gold', opacity: 70, shown: false, dashed: true, exact: true } as const;
    world.map = { payload: { ...old, grid: { shape: 'square', size: 64, originX: 32, originY: 32, ...look } }, revision: 4 };
    await finish();
    expect(world.map?.payload.grid).toEqual({ shape: 'square', size: 128, originX: 64, originY: 64, ...look });
    // A map without one gets the grid as the drawing has it, and none goes when the drawing has none
    world.map = { payload: old, revision: 4 };
    await finish();
    expect(world.map?.payload.grid).toMatchObject(settings.grid ?? {});
    world.map = { payload: { ...old, grid: { ...look, shape: 'square', size: 64, originX: 32, originY: 32 } }, revision: 4 };
    await finish({ settings: { grid: null } });
    expect(world.map?.payload.grid).toBeNull();
  });

  it('sends nothing when players would see no difference', async () => {
    const { finished, followed } = await finish();
    const [mill] = followed.changed;
    expect(mill).toMatchObject({ kind: 'place', nodeId: 'mill', x: 100 / 128, y: 200 / 128 });
    world.painted = [];
    const secret = [room(3, { secret: true, outline: { shape: 'corners', corners: [{ x: 20, y: 5 }, { x: 24, y: 5 }, { x: 24, y: 8 }, { x: 20, y: 8 }] } }), barrel(4, { x: 22, y: 6 })];
    expect((await finish({ settings: { finished }, parts: [room(1, { name: 'Wine cellar' }), barrel(2), mill, ...secret] })).outcome).toBe('same');
    expect(world.marks).toEqual([]);
    expect(world.painted).toEqual([]);
    expect((await finish({ settings: { finished }, parts: [room(1), barrel(2, { x: 5 }), mill] })).outcome).toBe('changed');
    expect((await finish({ settings: { finished, grid: null } })).outcome).toBe('changed');
  });

  it('never gives anything secret to the painter', async () => {
    const door = { kind: 'door', wall: 0, width: 1 } as const;
    await finish({ parts: [room(1, { openings: [{ ...door, id: idOf(11), at: 0.2 }, { ...door, id: idOf(12), at: 0.8, secret: true }] }), barrel(2, { secret: true }), room(3, { secret: true, outline: { shape: 'corners', corners: [{ x: 20, y: 5 }, { x: 24, y: 5 }, { x: 24, y: 8 }, { x: 20, y: 8 }] } }), barrel(4, { x: 22, y: 6 })] });
    const text = JSON.stringify(world.painted);
    expect(text).toContain(idOf(11));
    for (const hidden of [12, 2, 3, 4]) expect(text).not.toContain(idOf(hidden));
  });

  it('keeps what another DM changed in between', async () => {
    world.between = 2;
    expect((await finish()).outcome).toBe('changed');
    expect(world.map?.payload).toMatchObject({ title: 'Renamed', picture: { key: 'new key' } });
  });

  it('gives up after too many conflicts and takes its files back', async () => {
    world.between = 9;
    await expect(finish()).rejects.toBeInstanceOf(FinishConflictError);
    expect(world.map?.payload.picture.key).toBe('old key');
    expect(world.actions).toEqual([{ action: 'tidy', drawingId: idOf(9), mapId: 'm', revision: 7, keep: ['old'], replaced: ['new'] }]);
  });

  it('leaves the new files when nobody knows whether the map was stored', async () => {
    world.refuseSave = new Error('broken line');
    await expect(finish()).rejects.toBeInstanceOf(FinishUnknownError);
    expect(world.actions).toEqual([]);
  });

  it('is done when the map was stored but the answer got lost', async () => {
    world.loseAnswer = true;
    expect(await finish()).toMatchObject({ outcome: 'changed', marked: true });
    expect(world.actions).toMatchObject([{ action: 'tidy', revision: 5, keep: ['new'], replaced: ['old'] }]);
  });

  it('never says that nothing changed when nobody can tell', async () => {
    Object.assign(world, { loseAnswer: true, deaf: true });
    await expect(finish()).rejects.toBeInstanceOf(FinishUnknownError);
    expect(world.map?.payload.picture.key).toBe('new key');
    expect(world.actions).toEqual([]);
  });

  it('never names files that may be gone when the device slept for long', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    world.sleeps = 11;
    expect((await finish()).outcome).toBe('changed');
    Object.assign(world, { map: { payload: old, revision: 4 }, actions: [], sleeps: 13 });
    await expect(finish()).rejects.toMatchObject({ name: 'MapUploadError', problem: 'failed' });
    expect(world.map).toEqual({ payload: old, revision: 4 });
    expect(world.actions).toEqual([{ action: 'tidy', drawingId: idOf(9), mapId: 'm', revision: 4, keep: ['old'], replaced: ['new'] }]);
    // Also between two tries
    Object.assign(world, { actions: [], sleeps: 0, sleepsLater: 13, between: 1 });
    await expect(finish()).rejects.toMatchObject({ problem: 'failed' });
    expect(world.map?.payload.picture.key).toBe('old key');
    expect(world.actions).toMatchObject([{ action: 'tidy', keep: ['old'], replaced: ['new'] }]);
  });

  it('takes half an upload back without touching the map', async () => {
    world.uploadFails = true;
    await expect(finish()).rejects.toThrow('stopped');
    expect(world.actions).toEqual([{ action: 'tidy', drawingId: idOf(9), mapId: 'm', revision: 4, keep: ['old'], replaced: ['half'] }]);
    expect(world.map?.revision).toBe(4);
  });

  it('is done although the old files can not go, as in an archived campaign', async () => {
    world.refuseAction = { action: 'tidy', error: new DrawingRequestError(403, '') };
    expect((await finish()).outcome).toBe('changed');
    expect(world.actions).toHaveLength(1);
  });

  it('refuses for good when the map may not be changed', async () => {
    world.refuseSave = new ContentRequestError(403, '');
    await expect(finish()).rejects.toMatchObject({ status: 403 });
    expect(world.actions).toMatchObject([{ keep: ['old'], replaced: ['new'] }]);
  });

  it('moves places when the picture gets other pixels', async () => {
    await finish({ settings: { width: 128, height: 80, finished: { pixels: 128, digest: `${'A'.repeat(43)}=` } } });
    expect(world.painted[0].pixels).toBe(64);
    expect(world.map?.payload.places).toEqual([{ id: 'p', x: 50, y: 100, nodeId: 'mill' }]);
  });
});

describe('places', () => {
  const mill = (x: number, y: number): PlacePart => ({ kind: 'place', id: idOf(20), order: 0, nodeId: 'mill', x, y });

  it('go onto a new map', async () => {
    world.map = null;
    const first = await finish({ mapId: null, parts: [...parts, mill(4, 2)] });
    // The map was made here, but not found again
    expect(first).toMatchObject({ outcome: 'new', marked: false });
    expect(await finish({ mapId: null, parts })).toMatchObject({ outcome: 'new', marked: true });
  });

  it('move on the map when only they changed, without a new picture', async () => {
    const { finished } = await finish();
    world.painted = [];
    const moved = await finish({ settings: { finished }, parts: [...parts, mill(4, 2)] });
    expect(moved).toMatchObject({ outcome: 'changed', marked: true, finished: { places: [{ nodeId: 'mill', x: 4, y: 2 }] } });
    expect(world.painted).toEqual([]);
    expect(world.marks).toEqual([{ placeId: null, links: [], places: [{ id: 'p', nodeId: 'mill', x: 512, y: 256 }], roads: { ...NO_ROADS, off: true } }]);
  });

  it('in a room that is hidden go from map and marks together with it', async () => {
    const vault = room(3, { secret: true, outline: { shape: 'corners', corners: [{ x: 20, y: 5 }, { x: 24, y: 5 }, { x: 24, y: 8 }, { x: 20, y: 8 }] } });
    const settled = { finished: { pixels: 128, digest: `${'A'.repeat(43)}=`, places: [{ nodeId: 'mill', x: 100 / 128, y: 200 / 128 }] } };
    const { finished } = await finish({ parts: [room(1), vault, mill(22, 6)], settings: settled });
    expect(world.map?.payload).not.toHaveProperty('places');
    expect(JSON.stringify([world.map, world.painted, finished])).not.toContain('mill');
    // Shown on purpose, without a new picture
    world.painted = [];
    await finish({ parts: [room(1), vault, { ...mill(22, 6), shownIn: [idOf(3)] }], settings: { finished } });
    expect(world.marks).toMatchObject([{ places: [{ nodeId: 'mill', x: 2816, y: 768 }] }]);
    expect(world.painted).toEqual([]);
  });

  it('replace a change on the map only when the DM was told', async () => {
    const settled = { finished: { pixels: 128, digest: `${'A'.repeat(43)}=`, places: [{ nodeId: 'mill', x: 9, y: 9 }] } };
    const refused = await finish({ parts: [...parts, mill(4, 2)], settings: settled }).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(FinishOverwritesError);
    expect(refused).toMatchObject({ places: [{ nodeId: 'mill', how: 'moved' }] });
    expect([world.painted, world.marks, world.actions]).toEqual([[], [], []]);
    expect(await finish({ parts: [...parts, mill(4, 2)], settings: settled, agreed: [{ nodeId: 'mill', how: 'moved' }] })).toMatchObject({ outcome: 'changed', marked: true });
  });

  it('name what someone moved on the map while the picture was on its way', async () => {
    const settled = { finished: { pixels: 128, digest: `${'A'.repeat(43)}=`, places: [{ nodeId: 'mill', x: 100 / 128, y: 200 / 128 }] } };
    const moved = { settings: settled, parts: [...parts, mill(4, 2)] };
    expect((await finish(moved)).replacedLate).toEqual([]);
    Object.assign(world, { map: { payload: old, revision: 4 }, between: 1, movePlaces: [{ id: 'p', x: 1000, y: 900, nodeId: 'mill' }] });
    expect((await finish(moved)).replacedLate).toEqual([{ nodeId: 'mill', how: 'moved' }]);
    // Only the name changed in between
    Object.assign(world, { map: { payload: old, revision: 4 }, between: 1, movePlaces: null });
    expect((await finish(moved)).replacedLate).toEqual([]);
  });

  it('go when they are taken off the drawing', async () => {
    const { finished } = await finish();
    await finish({ settings: { finished } });
    expect(world.marks).toMatchObject([{ places: [] }]);
  });
});

describe('the size of the picture', () => {
  it('is as sharp as the largest map allows and stays while it fits', () => {
    const of = (width: number, height: number, pixels?: number) => pixelsFor({ ...settings, width, height, ...(pixels ? { finished: { pixels, digest: '' } } : {}) });
    expect([of(32, 20), of(64, 64), of(200, 125), of(250, 4)]).toEqual([128, 128, 40, 32]);
    expect([of(32, 20, 40), of(200, 125, 128)]).toEqual([40, 40]);
  });

  it('keeps marks beyond a new edge at the edge', () => {
    expect(marksIn({ placeId: null, places: [{ id: 'p', x: 90, y: 10, nodeId: 'mill' }], links: [], roads: NO_ROADS }, 2, { width: 100, height: 100 }).places).toEqual([{ id: 'p', x: 100, y: 20, nodeId: 'mill' }]);
  });
});
