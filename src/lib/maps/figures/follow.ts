/**
 * Keeps the figures of all maps in line in the background (plan
 * 20261227_plan_map_figures.md, sections 5.2 and 5.6): takes players' moves
 * over, and stores copies anew after an NPC was shown or hidden, a character
 * came or left, or a map or view got another key. Most runs ask only whether
 * there are figures at all. What this tab has seen in line is remembered in
 * it: ids, numbers and dates only, nothing from inside the content.
 */
import { fetchUnlockRecipients } from '../../campaignContent/unlocks';
import { fetchNpcs } from '../../npcs/client';
import { objectWith } from '../../validate';
import type { FogAccess } from '../fog/store';
import type { OpenMap } from '../marksStore';
import { fetchBoardList } from './client';
import { saveFigures } from './store';

const keyOf = (campaignId: string) => `realm-map-figures:${campaignId}`;

type InLine = Map<string, string>;

function remembered(campaignId: string): InLine {
  try {
    const raw: unknown = JSON.parse(window.sessionStorage.getItem(keyOf(campaignId)) ?? 'null');
    const maps = Array.isArray(raw) ? raw : [];
    return new Map(maps.flatMap((entry: unknown): [string, string][] => {
      const one = objectWith(entry, ['map', 'state']);
      return one && typeof one.map === 'string' && typeof one.state === 'string' ? [[one.map, one.state]] : [];
    }));
  } catch {
    // Without storage every page looks once
    return new Map();
  }
}

function remember(campaignId: string, inLine: InLine): void {
  try {
    window.sessionStorage.setItem(keyOf(campaignId), JSON.stringify([...inLine].map(([map, state]) => ({ map, state }))));
  } catch {
    // The next page looks again
  }
}

/** Short stand-in for a long text, the same for the same one (FNV-1a) */
function digest(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${text.length}.${(hash >>> 0).toString(36)}`;
}

/** What copies depend on besides figures and fog: who plays in which party, and which NPCs players know by which card */
async function peopleNow(campaignId: string): Promise<string> {
  const [{ characters, memberships }, { records }] = await Promise.all([fetchUnlockRecipients(campaignId), fetchNpcs(campaignId)]);
  return digest(
    [
      ...characters.map(({ characterId }) => characterId),
      ...memberships.map(({ characterId, partyId, status }) => `${characterId} ${partyId} ${status}`),
      ...records.map(({ id, settings, sections }) => `${id} ${settings.revealed ? (sections.card?.envelope.revision ?? 0) : '-'}`),
    ]
      .sort()
      .join('|'),
  );
}

/** By campaign, for runs that follow a change of figures or fog alone */
const lastPeople = new Map<string, string>();

/** `anew` asks who plays where and which NPCs players know; without it the answer from before will do. `maps` loads the open maps; asked only when one has to be looked at. Rejects with everything that failed, after all others were done. */
export async function followFigures(access: FogAccess, maps: () => Promise<readonly OpenMap[]>, anew = true): Promise<void> {
  const { campaignId } = access;
  const boards = await fetchBoardList(campaignId);
  if (boards.length === 0) return;
  const before = remembered(campaignId);
  const people = (anew ? undefined : lastPeople.get(campaignId)) ?? (await peopleNow(campaignId));
  lastPeople.set(campaignId, people);
  const inLine: InLine = new Map();
  const failures: unknown[] = [];
  let opened: readonly OpenMap[] | null = null;
  for (const { map, waiting, state } of boards) {
    const now = `${people} ${state}`;
    if (waiting || before.get(map) !== now) {
      opened ??= await maps();
      const open = opened.find(({ id }) => id === map);
      // One that can't be opened here is left to another browser
      if (!open) continue;
      try {
        await saveFigures(access, open, []);
      } catch (err) {
        failures.push(err);
        continue;
      }
    }
    inLine.set(map, now);
  }
  remember(campaignId, inLine);
  if (failures.length > 0) throw new AggregateError(failures, 'figures of maps');
}
