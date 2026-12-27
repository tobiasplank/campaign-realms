/** A DM role's changes on a player's sheet reach the owner exactly once, whatever happens to the answers */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPlayPatch, RequestRefused, type PlayOutcome, type PlayRequestBody, type PlayRequestEnvelope } from '../requests';
import { arrivedIds, sendChange, takeState, type ChangeSender, type Sent } from '../sendChange';
import { emptyPlayState, type CharacterPlayState } from '../state';

const start = emptyPlayState();
const keep = (state: CharacterPlayState) => state;
const DAY = 24 * 60 * 60 * 1000;
const fresh = (full: CharacterPlayState = start): { current: Sent | null } => ({ current: { full, open: [], shown: full, normalize: keep } });

/** The server with the owner's browser behind it, which applies what it gets */
function server() {
  const bodies = new Map<string, PlayRequestBody>();
  const known = new Map<string, PlayOutcome>();
  const sender = {
    seal: vi.fn(async (body: PlayRequestBody, id: string): Promise<PlayRequestEnvelope> => {
      bodies.set(id, body);
      return { id, keyVersion: 1, iv: '', ciphertext: '' };
    }),
    post: vi.fn(async ({ id }: PlayRequestEnvelope) => {
      if (known.has(id)) throw new RequestRefused('here already');
      known.set(id, 'waiting');
    }),
    outcomes: vi.fn(async (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, known.get(id) ?? 'unknown'] as const))),
  } satisfies ChangeSender;
  const apply = (state: CharacterPlayState) =>
    [...known].reduce((now, [id, outcome]) => {
      const body = bodies.get(id);
      if (outcome !== 'waiting' || body?.kind !== 'change') return now;
      known.set(id, 'applied');
      return applyPlayPatch(now, body.patch, body.merge) ?? now;
    }, state);
  const patches = () => sender.seal.mock.calls.map(([body]) => (body.kind === 'change' ? body.patch : null));
  return { sender, known, apply, patches };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('sending', () => {
  it('takes only what changed since the last request, and nothing without a change', async () => {
    const [sent, { sender, patches }] = [fresh(), server()];
    expect((await sendChange(sent, { ...start, damage: 5 }, sender))?.result).toBe('arrived');
    expect((await sendChange(sent, { ...start, damage: 5, inspiration: true }, sender))?.result).toBe('arrived');
    expect(await sendChange(sent, { ...start, damage: 5, inspiration: true }, sender)).toBeNull();
    expect(patches()).toEqual([{ damage: 5 }, { inspiration: true }]);
    expect(arrivedIds(sent.current)).toHaveLength(2);
  });

  it('puts a refused change along with the next one', async () => {
    const [sent, { sender, patches }] = [fresh(), server()];
    sender.post.mockRejectedValueOnce(new RequestRefused('full'));
    await expect(sendChange(sent, { ...start, damage: 5 }, sender)).rejects.toThrow('full');
    expect(sent.current).toMatchObject({ open: [], shown: { damage: 0 } });
    await sendChange(sent, { ...start, damage: 5, inspiration: true }, sender);
    expect(patches().at(-1)).toEqual({ damage: 5, inspiration: true });
    expect(sender.post).toHaveBeenCalledTimes(2);
  });

  it('repeats a change without an answer under its id, whether it had arrived or not', async () => {
    for (const arrived of [true, false]) {
      const [sent, { sender, known, patches }] = [fresh(), server()];
      const lost = vi.fn();
      sender.post.mockImplementationOnce(async ({ id }) => {
        if (arrived) known.set(id, 'waiting');
        throw new Error('no answer');
      });
      const sending = sendChange(sent, { ...start, damage: 5 }, sender, lost);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(lost).toHaveBeenCalledOnce();
      expect(arrivedIds(sent.current)).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_000);
      const change = await sending;
      expect(change?.result).toBe('arrived');
      expect(new Set(sender.post.mock.calls.map(([envelope]) => envelope.id))).toEqual(new Set([change?.id]));
      expect(patches()).toHaveLength(1);
      expect(known.size).toBe(1);
    }
  });

  it('believes a refusal after a lost answer only when the server never had the change', async () => {
    const [sent, { sender }] = [fresh(), server()];
    sender.post.mockRejectedValueOnce(new Error('no answer')).mockRejectedValue(new RequestRefused('signed out'));
    // Asking fails first as well
    sender.outcomes.mockRejectedValueOnce(new RequestRefused('signed out'));
    const sending = sendChange(sent, { ...start, damage: 5 }, sender);
    const refused = expect(sending).rejects.toThrow('signed out');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sent.current?.open).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5_000);
    await refused;
    expect(sent.current?.open).toEqual([]);
  });

  it('stops after a day and says that nobody can tell, also when the device slept', async () => {
    for (const sleeps of [true, false]) {
      const [sent, { sender }] = [fresh(), server()];
      sender.post.mockRejectedValue(new Error('no answer'));
      const sending = sendChange(sent, { ...start, damage: 5 }, sender);
      await vi.advanceTimersByTimeAsync(1_000);
      if (sleeps) vi.setSystemTime(Date.now() + 3 * DAY);
      const before = sender.post.mock.calls.length;
      await vi.advanceTimersByTimeAsync(sleeps ? 60_000 : DAY + 120_000);
      expect((await sending)?.result).toBe('unclear');
      if (sleeps) expect(sender.post).toHaveBeenCalledTimes(before);
      const calls = sender.post.mock.calls.length;
      await vi.advanceTimersByTimeAsync(DAY);
      expect(sender.post).toHaveBeenCalledTimes(calls);
    }
  });

  it('asks once more after a day before it gives up', async () => {
    const [sent, { sender, known }] = [fresh(), server()];
    sender.post.mockImplementationOnce(async ({ id }) => {
      known.set(id, 'applied');
      throw new Error('no answer');
    });
    const sending = sendChange(sent, { ...start, damage: 5 }, sender);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.setSystemTime(Date.now() + 1.5 * DAY);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await sending)?.result).toBe('arrived');
    expect(sender.post).toHaveBeenCalledOnce();
  });
});

describe('any order of saves, lost answers and signals', () => {
  /** A small seeded generator, so a failure can be repeated */
  const random = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };

  it('ends with the same hit points on both sides, and every change counted once', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const next = random(seed);
      const [sent, { sender, known, apply }] = [fresh(), server()];
      sender.post.mockImplementation(async ({ id }) => {
        const roll = next();
        await new Promise((resolve) => setTimeout(resolve, 100 + 900 * next()));
        if (roll < 0.3) throw new Error('lost on the way');
        if (known.has(id)) throw new RequestRefused('here already');
        if (roll < 0.4) throw new RequestRefused('not now');
        known.set(id, 'waiting');
        if (roll < 0.7) throw new Error('answer lost');
      });
      let stored = start;
      let shown = start;
      let dealt = 0;
      let running: Promise<unknown> | null = null;
      const send = () => {
        running ??= sendChange(sent, shown, sender)
          .catch(() => null)
          .finally(() => (running = null));
      };
      const load = async () => {
        const outcomes = await sender.outcomes(arrivedIds(sent.current));
        const closed = new Set(Object.entries(outcomes).flatMap(([id, outcome]) => (outcome === 'applied' ? [id] : [])));
        shown = takeState(sent, shown, { newest: stored, closed, normalize: keep }) ?? shown;
      };
      for (let step = 0; step < 25; step++) {
        const roll = next();
        // The DM role hurts, the player changes something else and applies what waits
        if (roll < 0.3) {
          shown = { ...shown, damage: shown.damage + 1 };
          dealt++;
        } else if (roll < 0.5) send();
        else if (roll < 0.65) stored = { ...stored, tempHp: stored.tempHp + 1, tempMax: stored.tempHp + 1 };
        else if (roll < 0.8) stored = apply(stored);
        else await load();
        await vi.advanceTimersByTimeAsync(400 * next());
      }
      for (let round = 0; round < 12; round++) {
        send();
        await vi.advanceTimersByTimeAsync(300_000);
        stored = apply(stored);
        await load();
      }
      expect({ seed, stored: stored.damage, shown: shown.damage, open: sent.current?.open.length }).toEqual({ seed, stored: dealt, shown: dealt, open: 0 });
      expect(shown).toEqual(stored);
    }
  });
});
