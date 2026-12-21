/**
 * Combatant pictures (plan 20261215_plan_encounter_gui.md, G1): the strict
 * parser of `image` and `look`, the state that follows them (DM roles only)
 * and the pictures the DM's browser puts into the join events.
 */
import { describe, expect, it } from 'vitest';
import { parseCombatantImage, parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { deriveState } from '../state';
import { buildLaunch } from '../launch';
import { loadCombatantImages, srdCombatantImage } from '../images';
import type { PortraitRef } from '../../rules/srd521/parse';

const SRD_PATH = 'monster/wolf/0193c1a2-7b4e-7000-8000-00000000abcd.webp';
const KEY = 'A'.repeat(43) + '=';
const PORTRAIT: PortraitRef = { path: 'user-1/portrait-1.bin', key: KEY, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } };
const NPC = '01a24f67-bae7-77a8-bb61-c224b3b18500';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';

const DM = 'dm-user';
const PLAYER = 'player-user';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-15T10:00:00Z', event });

describe('combatant pictures in events', () => {
  it('accepts SRD pictures and portraits and rejects anything else', () => {
    expect(parseCombatantImage({ srd: SRD_PATH })).toEqual({ srd: SRD_PATH });
    expect(parseCombatantImage({ srd: SRD_PATH, crop: { x: 0, y: 0, width: 1, height: 1 } })).not.toBeNull();
    expect(parseCombatantImage({ portrait: PORTRAIT })).toEqual({ portrait: PORTRAIT });
    expect(parseCombatantImage({ art: 'monster-undead' })).toEqual({ art: 'monster-undead' });
    expect(parseCombatantImage({ art: 'species-elf' })).toBeNull();
    expect(parseCombatantImage({ art: 'monster-undead', crop: { x: 0, y: 0, width: 1, height: 1 } })).toBeNull();
    // Paths outside the SRD image layout, unknown keys, broken keys and crops
    expect(parseCombatantImage({ srd: '../secret/file.webp' })).toBeNull();
    expect(parseCombatantImage({ srd: SRD_PATH, url: 'https://example.test/x.png' })).toBeNull();
    expect(parseCombatantImage({ portrait: { ...PORTRAIT, key: 'short' } })).toBeNull();
    expect(parseCombatantImage({ srd: SRD_PATH, crop: { x: 0, y: 0, width: 5, height: 1 } })).toBeNull();
    expect(parseCombatantImage({ srd: SRD_PATH, portrait: PORTRAIT })).toBeNull();
    expect(parseCombatantImage('wolf.webp')).toBeNull();
  });

  it('keeps old joins parsing and refuses pictures on player characters', () => {
    const wolf = { pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster' };
    expect(parsePublicEvent({ t: 'join', combatants: [wolf] })).not.toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...wolf, image: { srd: SRD_PATH } }] })).not.toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...wolf, image: { srd: 'nope' } }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'b', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM, image: { srd: SRD_PATH } }] })).toBeNull();
  });

  it('parses look events that set or hide a picture', () => {
    expect(parsePublicEvent({ t: 'look', pid: 'w1', image: null })).toEqual({ t: 'look', pid: 'w1', image: null });
    expect(parsePublicEvent({ t: 'look', pid: 'w1', image: { portrait: PORTRAIT } })).not.toBeNull();
    expect(parsePublicEvent({ t: 'look', pid: 'w1' })).toBeNull();
    expect(parsePublicEvent({ t: 'look', pid: 'w1', image: null, extra: 1 })).toBeNull();
  });

  it('applies pictures from joins and looks by DM roles only', () => {
    const events = [
      ev({ t: 'start', title: 'Wolves' }),
      ev({
        t: 'join',
        combatants: [
          { pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster', image: { srd: SRD_PATH } },
          { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
        ],
      }),
    ];
    const wolf = (list: EncounterEvent[]) => deriveState(list, authority).combatants.find((item) => item.pid === 'w1');
    expect(wolf(events)?.image).toEqual({ srd: SRD_PATH });
    // A player can't hide or swap the picture
    expect(wolf([...events, ev({ t: 'look', pid: 'w1', image: null }, PLAYER)])?.image).toEqual({ srd: SRD_PATH });
    expect(wolf([...events, ev({ t: 'look', pid: 'w1', image: null })])?.image).toBeNull();
    expect(wolf([...events, ev({ t: 'look', pid: 'w1', image: null }), ev({ t: 'look', pid: 'w1', image: { portrait: PORTRAIT } })])?.image).toEqual({ portrait: PORTRAIT });
    // Player characters keep showing their card
    const bram = deriveState([...events, ev({ t: 'look', pid: 'bram', image: { srd: SRD_PATH } })], authority).combatants.find((item) => item.pid === 'bram');
    expect(bram?.image).toBeNull();
  });
});

describe('pictures at launch', () => {
  it('uses the SRD avatar crop and leaves entries without a picture alone', () => {
    const crop = { x: 0.2, y: 0.1, width: 0.6, height: 0.6 };
    expect(srdCombatantImage({ path: SRD_PATH, width: 800, height: 800, crops: { avatar: crop, card: crop } })).toEqual({ srd: SRD_PATH, crop });
    expect(srdCombatantImage({ path: SRD_PATH, width: 800, height: 800 })).toEqual({ srd: SRD_PATH });
    expect(srdCombatantImage(null)).toBeNull();
  });

  it('loads each SRD picture once and NPC portraits only when NPCs take part', async () => {
    const asked: string[] = [];
    let npcCalls = 0;
    const loaders = {
      srdImage: async (slug: string) => {
        asked.push(slug);
        return slug === 'wolf' ? { path: SRD_PATH, width: 800, height: 800 } : null;
      },
      npcPortraits: async () => {
        npcCalls++;
        return new Map([[NPC, PORTRAIT]]);
      },
      creatureType: async () => null,
    };
    const monsters = [
      { key: 'a', source: 'srd' as const, ref: 'wolf', count: 3, side: 'enemies' as const },
      { key: 'b', source: 'srd' as const, ref: 'wolf', count: 1, side: 'enemies' as const },
      { key: 'c', source: 'srd' as const, ref: 'goblin-warrior', count: 2, side: 'enemies' as const },
    ];
    const images = await loadCombatantImages(monsters, loaders);
    expect(asked.sort()).toEqual(['goblin-warrior', 'wolf']);
    expect(npcCalls).toBe(0);
    expect(images.get('srd:wolf')).toEqual({ srd: SRD_PATH });
    expect(images.has('srd:goblin-warrior')).toBe(false);

    const withNpc = await loadCombatantImages([...monsters, { key: 'n', source: 'npc', ref: NPC, count: 1, side: 'neutral' }], loaders);
    expect(withNpc.get(`npc:${NPC}`)).toEqual({ portrait: PORTRAIT });
  });

  it('survives failing lookups', async () => {
    const images = await loadCombatantImages([{ key: 'a', source: 'srd', ref: 'wolf', count: 1, side: 'enemies' }, { key: 'n', source: 'npc', ref: NPC, count: 1, side: 'neutral' }], {
      srdImage: () => Promise.reject(new Error('offline')),
      npcPortraits: () => Promise.reject(new Error('offline')),
      creatureType: () => Promise.reject(new Error('offline')),
    });
    expect(images.size).toBe(0);
  });

  it('gives creatures without a picture the fog picture of their type', async () => {
    const asked: string[] = [];
    const images = await loadCombatantImages(
      [
        { key: 'a', source: 'srd', ref: 'wolf', count: 1, side: 'enemies' },
        { key: 'b', source: 'srd', ref: 'zombie', count: 2, side: 'enemies' },
        { key: 'c', source: 'srd', ref: 'zombie', count: 1, side: 'enemies' },
        { key: 'd', source: 'creature', ref: NPC, count: 1, side: 'enemies' },
        { key: 'e', source: 'srd', ref: 'odd', count: 1, side: 'enemies' },
      ],
      {
        srdImage: async (slug) => (slug === 'wolf' ? { path: SRD_PATH, width: 800, height: 800 } : null),
        npcPortraits: async () => new Map(),
        creatureType: async (source, ref) => {
          asked.push(`${source}:${ref}`);
          return source === 'creature' ? 'undead' : ref === 'odd' ? 'unknown' : 'undead';
        },
      },
    );
    // Own pictures win and each creature is asked once
    expect(images.get('srd:wolf')).toEqual({ srd: SRD_PATH });
    expect(asked.sort()).toEqual([`creature:${NPC}`, 'srd:odd', 'srd:zombie']);
    expect(images.get('srd:zombie')).toEqual({ art: 'monster-undead' });
    expect(images.get(`creature:${NPC}`)).toEqual({ art: 'monster-undead' });
    // Types without a painted picture show nothing
    expect(images.has('srd:odd')).toBe(false);
  });

  it('puts the picture on every numbered monster and none on player characters', async () => {
    const launch = await buildLaunch(
      [
        { key: 'a', source: 'srd', ref: 'wolf', count: 2, side: 'enemies' },
        { key: 'b', source: 'pc', ref: BRAM, count: 1, side: 'players' },
      ],
      {
        names: new Map([['srd:wolf', 'Wolf'], [`pc:${BRAM}`, 'Bram']]),
        creatureStats: new Map(),
        partyMembers: new Map(),
        characters: new Set([BRAM]),
        surprised: new Set(),
        unknownName: 'Unknown',
        srdStats: async () => ({ ac: 12, hpMax: 11, initMod: 2 }),
        images: new Map([['srd:wolf', { srd: SRD_PATH }]]),
      },
    );
    expect(launch.combatants.map((item) => [item.name, item.image ?? null])).toEqual([
      ['Wolf 1', { srd: SRD_PATH }],
      ['Wolf 2', { srd: SRD_PATH }],
      ['Bram', null],
    ]);
    expect(parsePublicEvent({ t: 'join', combatants: launch.combatants })).not.toBeNull();
  });
});
