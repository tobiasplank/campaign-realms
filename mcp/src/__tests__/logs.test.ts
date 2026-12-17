import { describe, expect, it } from 'vitest';
import { logLines, wordList } from '../tools/logs';
import { InputError } from '../input';
import { en } from '../../../src/i18n/en';
import { logText, type LogEntry } from '../../../src/lib/campaign/logs';

const CHAR = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
const entry: LogEntry = { id: 'l1', actorId: 'u1', subjectUserId: null, characterId: CHAR, contentId: null, encounterId: null, category: 'character', severity: 'info', event: 'character.submitted', createdAt: '2026-12-16T18:05:00.000Z', details: { v: 1, level: { from: 2, to: 3 } } };

describe('log_read (plan MCP server, logs)', () => {
  it('phrases entries as the log page does, with names and details', () => {
    const names = { people: { u1: 'Anna' }, characters: new Map([[CHAR, 'Bram']]) };
    const sentence = logText(entry, en.campaignLogs, names);
    expect(sentence).toContain('Bram');
    expect(logLines([entry], en.campaignLogs, names)).toBe(`- [2026-12-16 18:05] info character: ${sentence} (Level 2 to 3)`);
  });

  it('falls back to the unknown names', () => {
    const sentence = logText({ ...entry, details: null }, en.campaignLogs, { people: {}, characters: new Map() });
    expect(sentence).toContain(en.campaignLogs.unknownCharacter);
  });

  it('reads filter lists and rejects unknown words', () => {
    expect(wordList({ s: ['info', 'error', 'info'] }, 's', ['error', 'warning', 'info'] as const)).toEqual(['info', 'error']);
    expect(wordList({}, 's', ['info'] as const)).toEqual([]);
    expect(() => wordList({ s: ['loud'] }, 's', ['info'] as const)).toThrow(InputError);
    expect(() => wordList({ s: 'info' }, 's', ['info'] as const)).toThrow(InputError);
  });
});
