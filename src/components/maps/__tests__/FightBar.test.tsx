import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { LoadedEncounter } from '../../../lib/encounters/client';
import type { EncounterEvent, PublicEvent } from '../../../lib/encounters/events';
import { deriveState } from '../../../lib/encounters/state';
import { fightOnMap, type FightOnMap } from '../../../lib/maps/figures/fight';
import { copyTokens } from '../../../lib/maps/figures/token';
import type { SeenFigure } from '../../../lib/maps/figures/figure';
import type { MapAccess } from '../OpenMapPage';
import FightBar from '../figures/FightBar';
import type { Face, Faces } from '../figures/useFaces';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set(['dm']), owners: new Map([[BRAM, 'player']]) };
const list: PublicEvent[] = [
  { t: 'start', title: 'Zollfeste' },
  { t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'g1', name: 'Goblin 1', side: 'enemies', kind: 'monster' }, { pid: 'x', name: '', side: 'enemies', kind: 'monster', hidden: true }] },
  { t: 'inits', rolls: [{ pid: 'bram', value: 18, dice: [17], mod: 1 }, { pid: 'x', value: 14, dice: [13], mod: 1 }, { pid: 'g1', value: 9, dice: [7], mod: 2 }] },
  { t: 'turn', pid: 'g1', round: 2 },
];
const events = list.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-27T10:00:00Z', event }));
const fight = fightOnMap('fight', deriveState(events, authority), { userId: 'player', authority, whole: true, unknown: () => 'Unbekannt' });
const faces: Faces = { characters: new Map<string, Face>([[BRAM, { id: BRAM, name: 'Bram', portrait: null, line: 'Schurke', href: '', own: true }]]), npcs: null, failed: false };

/** The bar of a player whose group sees these figures */
function bar(...figures: SeenFigure[]) {
  return shown(fight, false, ...figures);
}
function shown(fight: FightOnMap, isDm: boolean, ...figures: SeenFigure[]) {
  const tokens = copyTokens(figures, { x: 0, y: 0 }, () => true, faces, { running: fight, known: new Map([['fight', fight]]) });
  return renderToStaticMarkup(<FightBar lang="de" access={{ campaignId: 'c', identity: { userId: isDm ? 'dm' : 'player' } } as MapAccess} isDm={isDm} fight={fight} stale={false} onChanged={() => undefined} loaded={{ events, authority, encounter: { id: 'fight' }, unreadable: 0 } as unknown as LoadedEncounter} faces={faces} tokens={tokens} href="/fight" onShow={() => undefined} />);
}
const at = (of: SeenFigure['of'], x = 0): SeenFigure => ({ of, x, y: 0, size: 'medium' });
const [bram, goblin, hidden] = [at({ kind: 'character', id: BRAM }), at({ kind: 'fighter', encounter: 'fight', pid: 'g1' }, 50), at({ kind: 'fighter', encounter: 'fight', pid: 'x' }, 90)];

describe('the bar of the fight on a map', () => {
  it('names everyone the page of the fight names, also whom the group does not see on the map', () => {
    const markup = bar(bram);
    expect([...markup.matchAll(/<li/g)]).toHaveLength(3);
    for (const text of ['Runde 2', 'Goblin 1 ist am Zug', 'Unbekannt']) expect(markup).toContain(text);
  });

  it('leads only to figures the group sees, and says nothing about the others', () => {
    // Only who stands in sight is a button, so the bar tells no more than the map itself
    expect([...bar(bram).matchAll(/<button/g)]).toHaveLength(1);
    expect([...bar(bram, goblin, hidden).matchAll(/<button/g)]).toHaveLength(3);
    const plain = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(plain(bar(bram))).not.toMatch(/Nebel|verborgen|Karte/i);
  });

  it('ends a turn for DM roles and for whoever has it', () => {
    const ends = (list: PublicEvent[], userId: string) => {
      const stored = list.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-27T10:00:00Z', event }));
      return shown(fightOnMap('fight', deriveState(stored, authority), { userId, authority, whole: true, unknown: () => 'Unbekannt' }), userId === 'dm', bram).includes('Zug beenden');
    };
    const own: PublicEvent[] = [...list, { t: 'turn', pid: 'bram', round: 3 }];
    expect([ends(list, 'dm'), ends(list, 'player')]).toEqual([true, false]);
    expect([ends(own, 'dm'), ends(own, 'player')]).toEqual([true, true]);
    expect(ends([...own, { t: 'end' }], 'player')).toBe(false);
  });
});
