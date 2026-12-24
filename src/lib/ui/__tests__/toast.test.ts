import { describe, expect, it } from 'vitest';
import { parseToastQueue, saysTheSame } from '../toast';

describe('parseToastQueue', () => {
  it('keeps well-formed entries', () => {
    const raw = JSON.stringify([{ message: 'Campaign created', tone: 'success', durationMs: 4000 }]);
    expect(parseToastQueue(raw)).toEqual([{ message: 'Campaign created', tone: 'success', durationMs: 4000 }]);
  });

  it('drops malformed input and unknown tones', () => {
    expect(parseToastQueue(null)).toEqual([]);
    expect(parseToastQueue('not json')).toEqual([]);
    expect(parseToastQueue('{"message":"x"}')).toEqual([]);
    const raw = JSON.stringify([
      { message: 'ok', tone: 'info', durationMs: 1 },
      { message: 'bad tone', tone: 'neon', durationMs: 1 },
      { message: 42, tone: 'info', durationMs: 1 },
      null,
    ]);
    expect(parseToastQueue(raw).map((entry) => entry.message)).toEqual(['ok']);
  });
});

describe('saysTheSame', () => {
  const said = { message: 'Players still see it.', tone: 'danger' };

  it('lets a repeated message take the place of the one still standing', () => {
    expect(saysTheSame(said, { ...said })).toBe(true);
    expect(saysTheSame({ ...said, topic: 'map:1:seen' }, { ...said, topic: 'map:1:seen' })).toBe(true);
  });

  it('keeps equal words about different things apart', () => {
    expect(saysTheSame({ ...said, topic: 'map:1:seen' }, { ...said, topic: 'map:2:seen' })).toBe(false);
    expect(saysTheSame({ ...said, topic: 'map:1:seen' }, said)).toBe(false);
    expect(saysTheSame(said, { ...said, tone: 'warning' })).toBe(false);
  });
});
