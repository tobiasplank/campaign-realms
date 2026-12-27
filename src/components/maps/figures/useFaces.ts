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
  characters: ReadonlyMap<string, Face>;
  npcs: ReadonlyMap<string, Face>;
}

const LIVE_TABLES = ['characters', 'campaign_npcs'] as const;

async function loadFaces({ campaignId, keys, identity }: MapAccess, userId: string, publicId: string): Promise<Faces> {
  const [records, list] = await Promise.all([fetchCampaignRecords(campaignId), fetchNpcs(campaignId)]);
  const [cards, hrefs] = [await openCharacterCards(campaignId, records, identity), sheetHrefs(records, userId, publicId)];
  const characters = new Map<string, Face>();
  for (const { id, owner } of records) {
    const card = cards.get(id);
    if (card) characters.set(id, { id, name: card.name, portrait: card.portrait, ...(card.art ? { art: card.art } : {}), line: card.classLabel, href: hrefs.get(id) ?? '', own: owner.id === userId });
  }
  const npcs = new Map<string, Face>();
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (!card?.ok) return;
      const { name, portrait, art, classLabel } = card.value;
      npcs.set(record.id, { id: record.id, name, portrait: portrait ?? null, ...(art ? { art } : {}), line: classLabel, href: npcPath(publicId, record.publicId), own: false });
    }),
  );
  return { characters, npcs };
}

/** Null until they are there */
export function useFaces(access: MapAccess, userId: string, publicId: string, enabled: boolean): Faces | null {
  const [faces, setFaces] = useState<Faces | null>(null);
  const [run, setRun] = useState(0);
  const { campaignId, keys, identity } = access;
  // Every save of a sheet signals the same as another name or picture
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled, throttleMs: 10_000 });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadFaces({ campaignId, keys, identity }, userId, publicId)
      .then((loaded) => active && setFaces(loaded))
      .catch((err: unknown) => console.error('[maps] Loading names and pictures of figures failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, userId, publicId, enabled, run]);
  return faces;
}
