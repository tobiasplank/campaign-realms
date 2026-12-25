/**
 * Object URL of a decrypted character or NPC portrait (phase F8), shared by
 * the character wizard and the encounter pictures (plan
 * 20261215_plan_encounter_gui.md, G1). The URL is released on change; a new
 * crop does not reload it.
 */
import { useEffect, useState } from 'react';
import { loadPortraitUrl } from '../../lib/characters/portrait';
import type { PortraitRef } from '../../lib/rules/srd521/portrait';

export function usePortraitUrl(portrait: PortraitRef | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let created: string | null = null;
    setUrl(null);
    if (portrait) {
      void loadPortraitUrl(portrait).then((result) => {
        created = result;
        if (active) setUrl(result);
        else if (result) URL.revokeObjectURL(result);
      });
    }
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored portrait changes, not with every new object
  }, [portrait?.path, portrait?.key]);
  return url;
}
