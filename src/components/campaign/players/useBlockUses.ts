/**
 * Letting entries of an NPC's stat block rest and giving its attacks the
 * values of their weapons, right on its page (plan
 * 20261229_plan_npc_like_characters.md, section 4.1). A change shows at once
 * and is stored behind it.
 */
import { useEffect, useRef, useState } from 'react';
import type { SectionHandle } from '../../../lib/characters/client';
import { spacedSaves, type SpacedSaves } from '../../../lib/npcs/spacedSaves';
import type { NpcBlock } from '../../../lib/srd/schema';

/** Stores the stat block over the state `handle` names; the handle of what is stored then */
export type BlockWriter = (data: NpcBlock, handle: SectionHandle) => Promise<SectionHandle>;

export function useBlockUses(stored: NpcBlock, handle: SectionHandle, write: BlockWriter | null, failed: (err: unknown) => void) {
  const [draft, setDraft] = useState<NpcBlock | null>(null);
  const failedRef = useRef(failed);
  failedRef.current = failed;
  const saves = useRef<SpacedSaves<NpcBlock, SectionHandle> | null>(null);
  // Once all is stored, the page holds it; after a failure it shows what stands there
  saves.current ??= spacedSaves(() => setDraft(null), (err) => failedRef.current(err));

  const unsaved = draft !== null;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  const change = (next: NpcBlock) => {
    if (!write) return;
    setDraft(next);
    saves.current?.put(next, handle, write);
  };
  return { data: draft ?? stored, change };
}
