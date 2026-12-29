/**
 * What happened to an own character since its open page was made: another
 * device of the owner stored a newer card, sheet or story, or the character
 * was handed over, taken out of its campaign or encrypted anew. Asks for
 * revisions only, so a hit point stored somewhere costs one small answer.
 * Loaded with the first change signal (src/components/character/useOwnRecord.ts).
 */
import { fetchCharacterHead } from './client';
import type { CharacterHead, CharacterRecord } from './wire';

type Held = Pick<CharacterRecord, 'id' | 'keyVersion' | 'campaignId' | 'rekeyRequired' | 'sections'>;

/** `moved`: other keys or another campaign, so only loading the page helps; `npc`: turned into an NPC, which has a page of its own */
export type OwnChange = 'none' | 'newer' | 'moved' | 'gone' | 'npc';

/** `now`: null when the character is not the reader's any more */
export function ownChange(held: Held, now: CharacterHead | null): OwnChange {
  if (!now) return 'gone';
  if (now.npc) return 'npc';
  // An answer from before the page's own state tells nothing
  if (now.keyVersion < held.keyVersion) return 'none';
  if (now.keyVersion > held.keyVersion || now.campaignId !== held.campaignId || now.rekeyRequired !== (held.rekeyRequired === true)) return 'moved';
  return (['card', 'sheet', 'story'] as const).some((section) => now[section] > (held.sections[section]?.envelope.revision ?? 0)) ? 'newer' : 'none';
}

interface OwnWatch {
  held: () => Held;
  /** Tells once that the page does not fit any more; nothing is asked for after that */
  onLost: (change: 'moved' | 'gone' | 'npc') => void;
  /** Loads the character; asked again with the next signal when it fails */
  onNewer: () => Promise<void>;
}

/** Looks what changed; called for every change signal. One look at a time: what changes meanwhile is looked for afterwards */
export function ownWatch({ held, onLost, onNewer }: OwnWatch): () => Promise<void> {
  let looking = false;
  let again = false;
  let lost = false;
  return async () => {
    again = true;
    if (looking || lost) return;
    looking = true;
    while (again && !lost) {
      again = false;
      try {
        const change = ownChange(held(), await fetchCharacterHead(held().id));
        if (change === 'newer') await onNewer();
        else if (change !== 'none') {
          lost = true;
          onLost(change);
        }
      } catch (err) {
        console.error('[characters] Looking for changes of the character failed:', err);
      }
    }
    looking = false;
  };
}
