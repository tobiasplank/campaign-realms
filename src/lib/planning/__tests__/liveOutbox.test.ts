import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutbox, postedAs, type Posted } from '../liveOutbox';

const text = (value: string) => new TextEncoder().encode(value);
const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

function outbox(answers: (Posted | Error)[], whole: () => Uint8Array | null = () => text('all')) {
  const sent: string[] = [];
  const reachable: boolean[] = [];
  const box = createOutbox({
    post: async (type, bytes) => {
      sent.push(`${type} ${read(bytes)}`);
      const answer = answers.shift() ?? 'sent';
      if (answer instanceof Error) throw answer;
      return answer;
    },
    question: () => text('?'),
    whole,
    presence: () => text('me'),
    onReachable: (value) => reachable.push(value),
  });
  return { box, sent, reachable };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('packets of a document edited together', () => {
  it('knows which answers are worth another try', () => {
    expect([200, 429, 502, 408, 503, 403, 413, 412].map(postedAs)).toEqual(['sent', 'later', 'later', 'later', 'down', 'refused', 'refused', 'refused']);
  });

  it('sends the whole document after a change that did not arrive', async () => {
    for (const failure of ['later', new Error('offline')] as const) {
      const { box, sent, reachable } = outbox([failure]);
      box.send('update', text('a'));
      box.send('update', text('b'));
      box.send('awareness', text('c'));
      await pass(0);
      expect(sent).toEqual(['update a']);
      await pass(1000);
      expect(sent).toEqual(['update a', 'awareness me', 'sync all']);
      box.send('update', text('d'));
      await pass(60_000);
      expect(sent).toEqual(['update a', 'awareness me', 'sync all', 'update d']);
      expect(reachable).toEqual([]);
    }
  });

  it('waits longer after every try that fails', async () => {
    const { box, sent } = outbox(Array.from({ length: 6 }, () => 'later' as const));
    box.send('update', text('a'));
    const at: number[] = [];
    for (let second = 1; second <= 60; second++) {
      const before = sent.length;
      await pass(1000);
      if (sent.length > before) at.push(second);
    }
    expect(at).toEqual([1, 3, 7, 15, 30, 45]);
  });

  it('asks the lost question again, also without a document of its own', async () => {
    const { box, sent } = outbox(['later'], () => null);
    box.send('hello', text('?'));
    await pass(1000);
    expect(sent).toEqual(['hello ?', 'hello ?']);
    expect(await box.settled()).toBe('sent');
  });

  it('leaves out a lost cursor', async () => {
    const { box, sent } = outbox(['later']);
    box.send('awareness', text('c'));
    await pass(60_000);
    expect(sent).toEqual(['awareness c']);
    expect(await box.settled()).toBe('sent');
  });

  it('sends a cursor again that the others have to get', async () => {
    const { box, sent } = outbox(['later']);
    box.send('awareness', text('c'), true);
    await pass(1000);
    expect(sent).toEqual(['awareness c', 'awareness me', 'sync all']);
  });

  it('tries at once when somebody wants to save', async () => {
    const { box, sent } = outbox(['later', 'later', 'sent']);
    box.send('update', text('a'));
    await pass(0);
    expect(await box.settled()).toBe('later');
    expect(await box.settled()).toBe('sent');
    expect(sent).toEqual(['update a', 'awareness me', 'awareness me', 'sync all']);
  });

  it('says when the relay is down and when it is back', async () => {
    const { box, reachable } = outbox(['down', 'down', 'sent']);
    box.send('update', text('a'));
    await pass(1000);
    expect(reachable).toEqual([false]);
    await pass(2000);
    expect(reachable).toEqual([false, true]);
  });

  it('gives up what is refused until the page connects again', async () => {
    const { box, sent } = outbox(['refused']);
    box.send('update', text('a'));
    box.send('update', text('b'));
    await pass(60_000);
    expect(sent).toEqual(['update a']);
    expect(await box.settled()).toBe('refused');
    box.again();
    await pass(0);
    expect(sent).toEqual(['update a', 'awareness me', 'sync all']);
  });

  it('sends nothing more once it stopped', async () => {
    const { box, sent } = outbox(['later']);
    box.send('update', text('a'));
    await pass(0);
    box.stop();
    box.send('update', text('b'));
    await pass(60_000);
    expect(sent).toEqual(['update a']);
  });
});
