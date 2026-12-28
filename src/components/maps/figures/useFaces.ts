/**
 * Names and pictures for the figures on a map (plan
 * 20261227_plan_map_figures.md, section 2): characters and NPCs from their
 * cards, as far as the reader can open them. Loads once figures are shown.
 */
import { useEffect, useState } from 'react';
import { openCharacterCards } from '../../../lib/campaign/characterCards';
import { fetchCampaignRecords } from '../../../lib/characters/client';
import { sheetHrefs } from '../../../lib/characters/paths';
import { npcPath } from '../../../lib/campaign/paths';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { MapAccess } from '../OpenMapPage';

export interface Face {
  id: string;
  name: string;
  portrait: PortraitRef | null;
  /** Painted species portrait shown without an own portrait */
  art?: string;
  /** Class of a character, role of an NPC */
  line: string;
  /** Where its sheet opens */
  href: string;
  /** The reader's own character */
  own: boolean;
}

export interface Faces {
  /** Null until they are loaded */
  characters: ReadonlyMap<string, Face> | null;
  npcs: ReadonlyMap<string, Face> | null;
  /** One of them couldn't be loaded the last time; names from before stay */
  failed: boolean;
}

const NOBODY: Faces = { characters: null, npcs: null, failed: false };

const LIVE_TABLES = ['characters', 'campaign_npcs'] as const;

async function loadCharacters({ campaignId, identity }: MapAccess, userId: string, publicId: string): Promise<ReadonlyMap<string, Face>> {
  const records = await fetchCampaignRecords(campaignId);
  const [cards, hrefs] = [await openCharacterCards(campaignId, records, identity), sheetHrefs(records, userId, publicId)];
  const characters = new Map<string, Face>();
  for (const { id, owner } of records) {
    const card = cards.get(id);
    if (card) characters.set(id, { id, name: card.name, portrait: card.portrait, ...(card.art ? { art: card.art } : {}), line: card.classLabel, href: hrefs.get(id) ?? '', own: owner.id === userId });
  }
  return characters;
}

async function loadNpcs({ campaignId, keys, identity }: MapAccess, publicId: string): Promise<ReadonlyMap<string, Face>> {
  const list = await fetchNpcs(campaignId);
  const npcs = new Map<string, Face>();
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (!card?.ok) return;
      const { name, portrait, art, classLabel } = card.value;
      npcs.set(record.id, { id: record.id, name, portrait: portrait ?? null, ...(art ? { art } : {}), line: classLabel, href: npcPath(publicId, record.publicId), own: false });
    }),
  );
  return npcs;
}

/** Waits while the keys are not there yet */
export function useFaces(access: Omit<MapAccess, 'keys'> & { keys: MapAccess['keys'] | null }, userId: string, publicId: string, enabled: boolean): Faces {
  const [faces, setFaces] = useState(NOBODY);
  const [run, setRun] = useState(0);
  const { campaignId, keys, identity } = access;
  // Every save of a sheet signals the same as another name or picture
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled, throttleMs: 10_000 });
  useEffect(() => {
    if (!enabled || !keys) return;
    let active = true;
    const here: MapAccess = { campaignId, keys, identity };
    // Each for itself: without the list of NPCs characters still have their names
    void Promise.allSettled([loadCharacters(here, userId, publicId), loadNpcs(here, publicId)]).then((both) => {
      for (const one of both) if (one.status === 'rejected') console.error('[maps] Loading names and pictures of figures failed:', one.reason instanceof Error ? one.reason.name : 'unknown');
      const [characters, npcs] = both.map((one) => (one.status === 'fulfilled' ? one.value : null));
      if (active) setFaces((before) => ({ characters: characters ?? before.characters, npcs: npcs ?? before.npcs, failed: !characters || !npcs }));
    });
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, userId, publicId, enabled, run]);
  return faces;
}
