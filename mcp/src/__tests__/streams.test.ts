import { describe, expect, it } from 'vitest';
import { chatLine, rollStreamLine, sinceArg, streamText } from '../tools/streams';
import { InputError } from '../input';
import { en } from '../../../src/i18n/en';
import type { StreamRoll } from '../../../src/lib/campaign/rollStream';

const roll: StreamRoll = { v: 1, id: 'r1', senderId: 'u1', senderName: 'Anna', createdAt: '2026-12-16T18:05:00.000Z', characterName: 'Bram', occasion: { kind: 'sheet', roll: 'skill', label: 'Perception' }, formula: '1d20+3', groups: [[14]], modifier: 3, total: 17 };

describe('chat_read (plan MCP server, dice and chat, reading)', () => {
  it('describes chat and rolls as the cockpit does, oldest first', () => {
    const chat = chatLine({ id: 'c1', senderId: 'u2', senderName: 'Ben', createdAt: '2026-12-16T18:00:00.000Z', text: 'We open the door.' });
    const rolled = rollStreamLine(roll, en);
    expect(rolled.text).toMatch(/^Bram \(Anna\) rolls: Perception .*= 17$/);
    expect(streamText([rolled, chat], null, 10)).toBe(`[2026-12-16 18:00] Ben: We open the door.\n[2026-12-16 18:05] ${rolled.text}`);
  });

  it('keeps lines since a time and the newest ones up to the limit', () => {
    const lines = [1, 2, 3].map((minute) => ({ at: `2026-12-16T18:0${minute}:00.000Z`, text: `line ${minute}` }));
    expect(streamText(lines, '2026-12-16T18:02:00.000Z', 10)).toBe('[2026-12-16 18:02] line 2\n[2026-12-16 18:03] line 3');
    expect(streamText(lines, null, 1)).toBe('[2026-12-16 18:03] line 3');
    expect(streamText(lines, '2026-12-17T00:00:00.000Z', 10)).toBe('No messages or rolls in this time.');
  });

  it('reads dates and times, and rejects anything else', () => {
    expect(sinceArg({ since: '2026-12-16' })).toBe('2026-12-16T00:00:00.000Z');
    expect(sinceArg({ since: '2026-12-16T18:00:00Z' })).toBe('2026-12-16T18:00:00.000Z');
    expect(sinceArg({})).toBeNull();
    expect(() => sinceArg({ since: 'yesterday' })).toThrow(InputError);
    expect(() => sinceArg({ since: '2026-13-45' })).toThrow(InputError);
  });
});
