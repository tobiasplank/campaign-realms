import { describe, expect, it } from 'vitest';
import { calendarText, movedDate, rosterLines, shopText } from '../tools/overview';
import { createRulesContent } from '../../../src/lib/rules/srd521/content';
import { emptyShop } from '../../../src/lib/shops/shop';
import { InputError } from '../input';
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

describe('calendar_advance (plan MCP server, calendar)', () => {
  const calendar: CalendarPayload = { v: 1, months: [{ name: 'Frost', days: 30 }, { name: 'Thaw', days: 28 }], weekdays: [], yearLabel: '', firstWeekday: 0, current: { year: 3, month: 0, day: 29 } };

  it('moves by days or months, or to a date with the month counted from 1', () => {
    expect(movedDate(calendar, { days: 3 })).toEqual({ year: 3, month: 1, day: 2 });
    expect(movedDate(calendar, { days: -29 })).toEqual({ year: 2, month: 1, day: 28 });
    expect(movedDate(calendar, { months: 1 })).toEqual({ year: 3, month: 1, day: 28 });
    expect(movedDate(calendar, { date: { year: 4, month: 2, day: 28 } })).toEqual({ year: 4, month: 1, day: 28 });
  });

  it('rejects two steps at once, bad numbers and days the month lacks', () => {
    expect(() => movedDate(calendar, {})).toThrow(InputError);
    expect(() => movedDate(calendar, { days: 1, months: 1 })).toThrow(InputError);
    expect(() => movedDate(calendar, { days: 1.5 })).toThrow(InputError);
    expect(() => movedDate(calendar, { date: { year: 4, month: 2, day: 29 } })).toThrow(InputError);
    expect(() => movedDate(calendar, { date: { year: 4, month: 3, day: 1 } })).toThrow(InputError);
    expect(() => movedDate(calendar, { date: { year: 4, month: 1, day: 1, hour: 2 } })).toThrow(InputError);
  });
});

describe('shop_list goods', () => {
  it('says whom an item fits, whatever revision the shop holds', () => {
    const id = '01890000-0000-7000-8000-000000000001';
    const shop = { id: 'shop', visibility: 'party', payload: { ...emptyShop(), name: 'Forge', stock: [{ ref: `campaign:${id}@2`, name: 'Goblin Mail', quantity: 1 }] } } as unknown as Parameters<typeof shopText>[0];
    const text = shopText(shop, [], createRulesContent([]), 'en', true, new Map([[id, 'Goblin']]));
    expect(text).toContain('Goblin Mail x1 (only for: Goblin)');
    expect(shopText(shop, [], createRulesContent([]), 'en', true)).not.toContain('only for');
  });
});
