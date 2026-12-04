import { describe, expect, it } from 'vitest';
import { parseToastQueue } from '../toast';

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
