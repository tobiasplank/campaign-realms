import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WindowLimiter } from '../../realtime/live';
import { parseScenePicture, parseStagePiece, pieceOf, PICTURE_LIMITS, type ScenePicturePayload, type StagePiece } from '../piece';
import { scaledPicture } from '../pictures';
import { clearTable, EMPTY_QUEUE, EMPTY_STAGE, isOnStage, moved, nextInQueue, onlyOnTable, parseStage, parseStageQueue, queued, reworded, show, shownToday, STAGE_LIMITS, unqueued, withoutPiece } from '../stage';
import { TableViewers } from '../viewers';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const file = (n: number) => ({ path: `${id(1)}/${id(n)}.bin`, key: `${'A'.repeat(43)}=`, width: 2560, height: 1440 });
const picture: ScenePicturePayload = { v: 1, image: file(10), preview: file(11), line: 'The road', note: 'The stag is a druid' };
const NOW = new Date('2026-12-27T18:00:00.000Z');
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const piece = (n: number, at = NOW): StagePiece => pieceOf(id(n), picture, at);
const SESSION = id(900);

describe('pictures of scenes', () => {
  it('reads a picture with and without its words', () => {
    expect(parseScenePicture({ ...picture })).toEqual(picture);
    expect(parseScenePicture({ v: 1, image: file(10), preview: file(11) })).toEqual({ v: 1, image: file(10), preview: file(11) });
    expect(parseScenePicture({ ...picture, name: 'Mill', once: true })).toEqual({ ...picture, name: 'Mill', once: true });
  });

  it('refuses unknown fields, long words and broken files', () => {
    const wrong = [{ title: 'x' }, { line: 'x'.repeat(PICTURE_LIMITS.line + 1) }, { line: '' }, { name: '' }, { name: 'x'.repeat(PICTURE_LIMITS.name + 1) }, { once: false }, { note: 'x'.repeat(PICTURE_LIMITS.note + 1) }, { preview: undefined }, { image: { ...file(10), alt: 'x' } }, { image: { ...file(10), path: 'x' } }];
    for (const change of wrong) expect(parseScenePicture({ ...picture, ...change })).toBeNull();
  });

  it('never puts name or note on the table', () => {
    expect(pieceOf(id(1), { ...picture, name: 'Druid in disguise', once: true }, NOW)).toEqual(piece(1));
    expect(JSON.stringify(piece(1))).not.toContain('druid');
    expect(parseStagePiece({ ...piece(1), note: 'x' })).toBeNull();
    expect(parseStagePiece({ ...piece(1), at: 'today' })).toBeNull();
    expect(parseStagePiece({ ...piece(1), type: 'map' })).toBeNull();
  });
});

describe('the table', () => {
  it('reads what it writes and refuses the rest', () => {
    const stage = show(EMPTY_STAGE, piece(1), SESSION, NOW);
    expect(parseStage({ ...stage })).toEqual(stage);
    expect(parseStage({ ...EMPTY_STAGE })).toEqual(EMPTY_STAGE);
    for (const change of [{ extra: 1 }, { shown: undefined }, { session: 'x' }, { today: [{}] }, { today: Array.from({ length: STAGE_LIMITS.today + 1 }, (_, n) => piece(n)) }]) expect(parseStage({ ...stage, ...change })).toBeNull();
  });

  it('keeps what was shown in the session, each once and the newest first', () => {
    const stage = [1, 2, 1].reduce((state, n, at) => show(state, piece(n, later(at)), SESSION, later(at)), EMPTY_STAGE);
    expect(stage.shown?.id).toBe(id(1));
    expect(stage.today.map((entry) => entry.id)).toEqual([id(1), id(2)]);
    expect(shownToday(clearTable(stage), SESSION, later(30))).toHaveLength(2);
  });

  it('forgets it with the session, and without one after half a day', () => {
    const played = show(EMPTY_STAGE, piece(1), SESSION, NOW);
    expect(shownToday(played, null, NOW)).toEqual([]);
    expect(show(played, piece(2), id(901), NOW).today.map((entry) => entry.id)).toEqual([id(2)]);
    const alone = show(EMPTY_STAGE, piece(1), null, NOW);
    expect(shownToday(alone, null, later(11))).toHaveLength(1);
    expect(shownToday(alone, null, later(13))).toEqual([]);
  });

  it('keeps nothing of a picture that is shown only once', () => {
    const before = show(show(EMPTY_STAGE, piece(1), SESSION, NOW), piece(2), SESSION, NOW);
    const once = show(before, piece(1), SESSION, NOW, true);
    expect(once.shown?.id).toBe(id(1));
    expect(once.today.map((entry) => entry.id)).toEqual([id(2)]);
    expect(isOnStage(clearTable(once), id(1))).toBe(false);
    expect(isOnStage(show(once, piece(3), SESSION, NOW), id(1))).toBe(false);
  });

  it('never grows past its limit', () => {
    const full = Array.from({ length: STAGE_LIMITS.today + 5 }, (_, n) => n).reduce((state, n) => show(state, piece(n), SESSION, NOW), EMPTY_STAGE);
    expect(full.today).toHaveLength(STAGE_LIMITS.today);
    expect(parseStage({ ...full })).not.toBeNull();
  });

  it('takes a deleted picture off everywhere', () => {
    const stage = show(show(EMPTY_STAGE, piece(1), null, NOW), piece(2), null, NOW);
    expect(isOnStage(stage, id(1))).toBe(true);
    const without = withoutPiece(stage, id(2));
    expect([without.shown, without.today.map((entry) => entry.id)]).toEqual([null, [id(1)]]);
    expect(withoutPiece(without, id(2))).toBe(without);
  });
});

describe('the queue', () => {
  const queue = [1, 2, 3].reduce((state, n) => queued(state, id(n)), EMPTY_QUEUE);
  const all = () => true;

  it('holds each picture once', () => {
    expect(queued(queue, id(2))).toBe(queue);
    expect(unqueued(queue, id(9))).toBe(queue);
    expect(parseStageQueue({ ...queue })).toEqual(queue);
    for (const items of [[id(1), id(1)], ['x'], 'x']) expect(parseStageQueue({ v: 1, items })).toBeNull();
  });

  it('moves a row past those that do not show, which keep their place', () => {
    expect(moved(queue, id(3), -1, (item) => item !== id(2)).items).toEqual([id(3), id(2), id(1)]);
    expect(moved(queue, id(1), -1, all)).toBe(queue);
  });

  it('knows what comes next', () => {
    expect(nextInQueue(queue, null, all)).toBe(id(1));
    expect(nextInQueue(queue, id(1), (item) => item !== id(2))).toBe(id(3));
    expect(nextInQueue(queue, id(3), all)).toBeNull();
    // Shown from outside of the queue: it starts at the beginning
    expect(nextInQueue(queue, id(9), all)).toBe(id(1));
  });
});

describe('scaling a picture', () => {
  const sizes = (...bytes: number[]) => {
    const left = [...bytes];
    return async () => ({ blob: { size: left.shift() ?? 0 } as Blob, width: 1, height: 1 });
  };
  it('takes the best quality that is small enough', async () => {
    expect((await scaledPicture(new Blob(), sizes(2_000_000, 590_000, 1))).blob.size).toBe(590_000);
  });
  it('takes the smallest when none is', async () => {
    expect((await scaledPicture(new Blob(), sizes(2_900_000, 2_500_000, 2_000_000, 2_100_000))).blob.size).toBe(2_000_000);
  });
});

describe('a picture that is shown only once from now on', () => {
  it('stays on the table but not in what was shown today', () => {
    const stage = show(EMPTY_STAGE, piece(1), SESSION, NOW);
    const next = onlyOnTable(stage, id(1));
    expect([next.shown?.id, next.today]).toEqual([id(1), []]);
    expect(onlyOnTable(next, id(1))).toBe(next);
  });
});

describe('new words for a picture', () => {
  it('reach the table and today, and nothing else changes', () => {
    const stage = show(show(EMPTY_STAGE, piece(1), SESSION, NOW), piece(2, later(1)), SESSION, later(1));
    const changed = reworded(stage, id(2), 'The bridge');
    expect(changed.shown).toMatchObject({ line: 'The bridge' });
    expect(changed.today.map((item) => item.line)).toEqual(stage.today.map((item) => (item.id === id(2) ? 'The bridge' : item.line)));
    expect(reworded(stage, id(2), undefined).shown).not.toHaveProperty('line');
    expect(reworded(stage, id(9), 'x')).toBe(stage);
    expect(reworded(changed, id(2), 'The bridge')).toBe(changed);
  });
});

describe('who looks at the table', () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());
  const watching = () => new TableViewers(new WindowLimiter(15, 30_000));

  it('names who was heard of a moment ago, campaign by campaign', () => {
    const viewers = watching();
    viewers.note(id(1), id(11));
    vi.advanceTimersByTime(40_000);
    viewers.note(id(1), id(12));
    viewers.note(id(2), id(13));
    expect(viewers.present(id(1))).toEqual([id(11), id(12)]);
    vi.advanceTimersByTime(20_000);
    expect(viewers.present(id(1))).toEqual([id(12)]);
    expect(viewers.present(id(2))).toEqual([id(13)]);
  });

  it('forgets everyone in less than a minute, also when nobody asks again', () => {
    const viewers = watching();
    vi.advanceTimersByTime(3_000);
    viewers.allow(id(10));
    vi.advanceTimersByTime(3_000);
    expect(viewers.allow(id(11))).toBe(true);
    viewers.note(id(1), id(11));
    expect(viewers.remembered).toBe(3);
    vi.advanceTimersByTime(59_000);
    expect(viewers.remembered).toBe(0);
    // Nothing left to forget, nothing runs; the next one starts it again
    expect(vi.getTimerCount()).toBe(0);
    viewers.note(id(1), id(11));
    vi.advanceTimersByTime(59_000);
    expect(viewers.remembered).toBe(0);
  });
});
