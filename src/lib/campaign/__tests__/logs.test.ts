import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import {
  buildChanges,
  clampLogDetails,
  contentIdsOf,
  DEFAULT_LOG_FILTER,
  LOG_CATEGORIES,
  LOG_GROUPS,
  logFilterParams,
  logGroupOf,
  logOrder,
  logReader,
  logText,
  notifies,
  parseLogDetails,
  parseLogFilter,
  unnamedCharacterIds,
  type LogFilter,
} from '../logs';
import type { CharacterBuild } from '../../rules/srd521/types';

const player = '00000000-0000-7000-8000-000000000002';

const build = (overrides: Partial<CharacterBuild> = {}): CharacterBuild =>
  ({
    version: 1,
    level: 1,
    class: 'srd:class:wizard',
    background: 'srd:background:sage',
    species: 'srd:species:elf',
    abilities: null,
    backgroundBonus: {},
    choices: {},
    purchases: [],
    ...overrides,
  }) as CharacterBuild;

describe('severity', () => {
  it('notifies from the chosen level on, never with none', () => {
    expect(notifies('error', 'error')).toBe(true);
    expect(notifies('warning', 'error')).toBe(false);
    expect(notifies('warning', 'warning')).toBe(true);
    expect(notifies('info', 'warning')).toBe(false);
    expect(notifies('info', 'info')).toBe(true);
    expect(notifies('error', 'none')).toBe(false);
  });
});

describe('filter', () => {
  it('drops unknown values and duplicates', () => {
    const filter = parseLogFilter(new URLSearchParams(`severity=error,bogus,error&category=party,nope&player=${player.toUpperCase()}&sort=sideways`));
    expect(filter).toEqual({ severities: ['error'], categories: ['party'], player, sort: 'newest' });
    expect(parseLogFilter(new URLSearchParams('player=not-a-uuid')).player).toBeNull();
  });

  it('round-trips through query parameters and leaves defaults out', () => {
    const filter: LogFilter = { severities: ['error', 'warning'], categories: ['character'], player, sort: 'severity' };
    const params = logFilterParams(filter, 50);
    expect(params.get('offset')).toBe('50');
    expect(parseLogFilter(params)).toEqual(filter);
    expect(logFilterParams(DEFAULT_LOG_FILTER).toString()).toBe('');
  });

  it('orders by the sort key and then by time', () => {
    expect(logOrder('newest')).toEqual([{ column: 'created_at', ascending: false }]);
    expect(logOrder('oldest')).toEqual([{ column: 'created_at', ascending: true }]);
    expect(logOrder('severity').map((order) => order.column)).toEqual(['severity_rank', 'created_at']);
    expect(logOrder('severity')[0].ascending).toBe(false);
    expect(logOrder('category')[0]).toEqual({ column: 'category_rank', ascending: true });
  });
});

describe('details', () => {
  it('accepts well-formed details and rejects others', () => {
    const details = { v: 1, character: 'Elowen', level: { from: 4, to: 5 }, changes: [{ slot: 'Spells', added: ['Fireball'], removed: [] }], issues: ['Too many spells'] };
    expect(parseLogDetails(details)).toEqual(details);
    expect(parseLogDetails({ v: 2 })).toBeNull();
    expect(parseLogDetails({ v: 1, level: { from: 4, to: 25 } })).toBeNull();
    expect(parseLogDetails({ v: 1, character: '' })).toBeNull();
    expect(parseLogDetails({ v: 1, changes: [{ slot: 'Spells', added: 'Fireball', removed: [] }] })).toBeNull();
    expect(parseLogDetails({ v: 1, issues: Array.from({ length: 21 }, () => 'x') })).toBeNull();
  });

  it('clamps texts and lists so the parser accepts them', () => {
    const clamped = clampLogDetails({
      v: 1,
      character: 'x'.repeat(500),
      changes: [
        { slot: 'Spells', added: Array.from({ length: 30 }, (_, i) => `Spell ${i}`), removed: [''] },
        { slot: 'Feats', added: [], removed: [] },
      ],
      issues: [],
    });
    expect(clamped.character).toHaveLength(200);
    expect(clamped.changes).toHaveLength(1);
    expect(clamped.changes?.[0].added).toHaveLength(20);
    expect(clamped.changes?.[0].removed).toEqual([]);
    expect(clamped.issues).toBeUndefined();
    expect(parseLogDetails(clamped)).toEqual(clamped);
  });
});

describe('buildChanges', () => {
  it('lists added and removed picks per slot and the level', () => {
    const before = build({ level: 4, choices: { 'class.spells': ['a', 'b'], 'class.cantrips': ['c'] } });
    const after = build({ level: 5, choices: { 'class.spells': ['a', 'd'], 'class.cantrips': ['c'], 'class.feat': ['e'] } });
    expect(buildChanges(before, after)).toEqual({
      level: { from: 4, to: 5 },
      slots: [
        { id: 'class.spells', added: ['d'], removed: ['b'] },
        { id: 'class.feat', added: ['e'], removed: [] },
      ],
    });
  });

  it('reports changed fields and further classes', () => {
    const before = build();
    const after = build({ species: 'srd:species:dwarf', multiclass: [{ class: 'srd:class:fighter', level: 1 }] } as Partial<CharacterBuild>);
    expect(buildChanges(before, after).slots).toEqual([
      { id: 'species', added: ['srd:species:dwarf'], removed: ['srd:species:elf'] },
      { id: 'multiclass', added: ['srd:class:fighter'], removed: [] },
    ]);
  });

  it('treats a missing earlier build as all new and reports nothing for equal builds', () => {
    expect(buildChanges(null, build()).level).toBeNull();
    expect(buildChanges(null, build()).slots.map((slot) => slot.id)).toEqual(['class', 'species', 'background']);
    expect(buildChanges(build(), build())).toEqual({ level: null, slots: [] });
  });
});

describe('the sentence of an entry', () => {
  const names = { people: { ann: 'Ann', dm: 'Dana' }, characters: new Map([['mira', 'Mira'], ['grim', 'Grim']]) };
  const entry = (event: 'approval.granted' | 'member.joined' | 'character.handed_over' | 'character.sheet_changed', actorId: string, subjectUserId: string | null, characterId: string | null) => ({ event, actorId, subjectUserId, characterId, contentId: null, encounterId: null, details: null });
  const mine = [{ id: 'mira', owner: { id: 'ann' } }, { id: 'other', owner: { id: 'ben' } }];
  const read = (item: ReturnType<typeof entry>, reader: ReturnType<typeof logReader>) => logText(item, en.campaignLogs, names, reader);

  it('says "you" to the member it is about', () => {
    const ann = logReader('ann', false, mine);
    expect(read(entry('approval.granted', 'dm', null, 'mira'), ann)).toBe('Dana approved your character.');
    expect(read(entry('character.sheet_changed', 'ann', null, 'mira'), ann)).toBe('You changed the sheet of your character.');
    expect(read(entry('member.joined', 'ann', 'ann', null), ann)).toBe('You joined the campaign.');
    expect(read(entry('character.handed_over', 'dm', 'ann', 'mira'), ann)).toBe('Dana handed Mira over to you.');
  });
  it('names the character with several own ones, and everyone for DM roles and the assistant', () => {
    const two = logReader('ann', false, [...mine, { id: 'grim', owner: { id: 'ann' } }]);
    expect(read(entry('approval.granted', 'dm', null, 'mira'), two)).toBe('Dana approved Mira.');
    expect(read(entry('character.sheet_changed', 'ann', null, 'mira'), two)).toBe('You changed the sheet of Mira.');
    expect(logReader('dm', true, mine)).toBeNull();
    expect(read(entry('character.sheet_changed', 'ann', null, 'mira'), null)).toBe('Ann changed the sheet of Mira.');
  });
});

describe('names of quests and shops in entries', () => {
  const entry = (category: 'quest' | 'shop' | 'wiki', contentId: string | null) => ({ category, contentId });
  const offered = { event: 'quest.offered', actorId: 'dm', subjectUserId: null, characterId: null, contentId: 'q1', encounterId: null, details: null } as const;
  const names = { people: { dm: 'Dana' }, characters: new Map<string, string>() };

  it('asks only for what entries of the category name, once each and in a steady order', () => {
    expect(contentIdsOf([entry('quest', 'b'), entry('shop', 'c'), entry('quest', 'a'), entry('quest', 'b'), entry('quest', null)], 'quest')).toBe('a b');
    expect(contentIdsOf([entry('wiki', 'a')], 'quest')).toBe('');
  });
  it('asks for NPCs only when a character is not one of the members', () => {
    const characters = (...ids: (string | null)[]) => ids.map((characterId) => ({ characterId }));
    expect(unnamedCharacterIds(characters('mira', 'npc', null, 'npc'), new Map([['mira', 'ann']]))).toBe('npc');
    expect(unnamedCharacterIds(characters('mira', null), new Map([['mira', 'ann']]))).toBe('');
  });
  it('names a quest the reader can open and keeps every other one unnamed', () => {
    const read = (questTitles?: ReadonlyMap<string, string>) => logText(offered, en.campaignLogs, { ...names, questTitles }, null);
    expect(read(new Map([['q1', 'The lost bell']]))).toContain('The lost bell');
    expect(read(new Map([['q2', 'The lost bell']]))).not.toContain('The lost bell');
    expect(read(new Map([['q2', 'The lost bell']]))).toBe(read());
  });
});

describe('groups of the log', () => {
  it('hold every category exactly once', () => {
    expect(Object.values(LOG_GROUPS).flat().sort()).toEqual([...LOG_CATEGORIES].sort());
  });

  it('are found for a filter that stays within one', () => {
    expect(logGroupOf([])).toBeNull();
    expect(logGroupOf(['quest'])).toBe('play');
    expect(logGroupOf([...LOG_GROUPS.goods])).toBe('goods');
    expect(logGroupOf(['quest', 'wiki'])).toBe('mixed');
  });
});
