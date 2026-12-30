/**
 * Letting entries of an NPC's stat block rest and giving its attacks the
 * values of their weapons, right on its page (plan
 * 20261229_plan_npc_like_characters.md, section 4.1). A change shows at once
 * and is stored behind it.
 */
import { useEffect, useRef, useState } from 'react';
import type { SectionHandle } from '../../../lib/characters/client';
import { canonicalJson } from '../../../lib/catalog/model';
import { spacedSaves, type SectionStore, type SpacedSaves } from '../../../lib/npcs/spacedSaves';
import type { NpcBlock } from '../../../lib/srd/schema';

/** Stores the stat block over the state `handle` names and answers with the new one, and reads what is stored */
export type BlockStore = SectionStore<NpcBlock, SectionHandle>;

const same = (a: NpcBlock, b: NpcBlock) => canonicalJson(a) === canonicalJson(b);

export function useBlockUses(stored: NpcBlock, handle: SectionHandle, store: BlockStore | null, failed: (err: unknown) => void) {
  const [draft, setDraft] = useState<NpcBlock | null>(null);
  const failedRef = useRef(failed);
  failedRef.current = failed;
  const saves = useRef<SpacedSaves<NpcBlock, SectionHandle> | null>(null);
  // Once all is stored, the page holds it; after a failure it shows what stands there
  saves.current ??= spacedSaves(same, () => setDraft(null), (err) => failedRef.current(err));

  const unsaved = draft !== null;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    // Phones put a page away without asking, so what waits goes out as soon as it is hidden
    const put = () => saves.current?.leave(document.visibilityState === 'hidden');
    const leave = () => saves.current?.leave(true);
    window.addEventListener('beforeunload', ask);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', put);
    document.addEventListener('visibilitychange', put);
    return () => {
      window.removeEventListener('beforeunload', ask);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', put);
      document.removeEventListener('visibilitychange', put);
      saves.current?.leave(false);
    };
  }, [unsaved]);

  const change = (next: NpcBlock) => {
    if (!store) return;
    setDraft(next);
    saves.current?.put(next, handle, store);
  };
  return { data: draft ?? stored, change };
}
