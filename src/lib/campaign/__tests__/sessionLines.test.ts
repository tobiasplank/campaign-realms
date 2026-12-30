import { describe, expect, it } from 'vitest';
import { sessionLines } from '../sessionLines';

const texts = { idle: 'Gerade läuft keine Session.', since: 'Seit {time}', left: 'Noch {left}, bis {time}', over: 'Seit {time} vorbei' };
const at = (hour: number, minute: number) => new Date(2026, 11, 30, hour, minute);
const lines = (plannedEndAt: string | null, now: Date) => sessionLines({ startedAt: at(19, 2).toISOString(), plannedEndAt }, texts, 'de', now.getTime());

describe('sessionLines', () => {
  it('says that nothing runs, or since when and how long it goes on', () => {
    expect(sessionLines(null, texts, 'de', 0)).toEqual({ state: texts.idle, left: '' });
    expect(lines(null, at(20, 0))).toEqual({ state: 'Seit 19:02', left: '' });
    const end = at(22, 30).toISOString();
    expect(lines(end, at(19, 47)).left).toBe('Noch 2 Stunden 43 Minuten, bis 22:30');
    expect(lines(end, at(20, 30)).left).toBe('Noch 2 Stunden, bis 22:30');
    expect(lines(end, at(22, 29)).left).toBe('Noch 1 Minute, bis 22:30');
    expect(lines(end, at(22, 40)).left).toBe('Seit 22:30 vorbei');
  });
});
