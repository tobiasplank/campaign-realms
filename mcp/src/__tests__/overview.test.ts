import { describe, expect, it } from 'vitest';
import { calendarText, rosterLines } from '../tools/overview';
import type { CalendarPayload } from '../../../src/lib/calendar';

describe('campaign overview reads (plan MCP server, M2)', () => {
  it('lists members and characters with mention tokens', () => {
    const text = rosterLines([{ name: 'Mira', role: 'player' }], [{ id: 'c1', name: 'Elowen', level: 3, classLabel: 'Wizard 3', owner: 'Mira' }]);
    expect(text).toContain('- Mira (player)');
    expect(text).toContain('- @[character:c1] Elowen, Wizard 3 level 3, played by Mira');
    expect(rosterLines([], [])).toContain('- none');
  });

  it('formats the current date with months and weekdays', () => {
    const calendar: CalendarPayload = { v: 1, months: [{ name: 'Frost', days: 30 }, { name: 'Thaw', days: 30 }], weekdays: [], yearLabel: 'AR', firstWeekday: 0, current: { year: 12, month: 1, day: 4 } };
    const text = calendarText(calendar, { withWeekday: '{weekday}, {day} {month} {year}', withoutWeekday: '{day} {month} {year}' });
    expect(text).toContain('Current in-game date: 4 Thaw 12 AR');
    expect(text).toContain('1. Frost (30 days), 2. Thaw (30 days)');
    expect(text).toContain('Weekdays: none');
  });
});
