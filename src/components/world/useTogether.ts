/**
 * DM roles: brings articles of the wiki and entries of the world together once
 * the page has settled (together.ts), and keeps what is left for a DM to
 * decide. Used by both pages; everything it needs loads when it runs.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { whenIdle } from '../../lib/ui/whenIdle';
import { ownWrite, ownWritesDone } from '../../lib/world/ownWrites';
import type { TogetherLook } from '../../lib/world/together';

const LIVE_TABLES = ['campaign_content'] as const;

export interface TogetherData {
  look: TogetherLook | null;
  /** After an own change: does what is due now and shows what is left */
  settle: () => Promise<void>;
}

/** `onChanged`: something was stored, so what the page shows is old */
export function useTogether(campaignId: string, keys: CampaignKeys | null, identity: Identity, lang: Locale, enabled: boolean, onChanged: () => Promise<void>): TogetherData {
  const [look, setLook] = useState<TogetherLook | null>(null);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });
  /** One run after the other: two at once would refuse each other's entries */
  const line = useRef<Promise<void>>(Promise.resolve());
  const run = useCallback(
    (write: boolean): Promise<void> => {
      if (!keys || !enabled) return Promise.resolve();
      line.current = line.current.then(async () => {
        try {
          const { bringTogether, lookTogether } = await import('../../lib/world/together');
          // What is just being saved goes first, and the automat of the page waits for this
          await ownWritesDone();
          const next = write ? await ownWrite(() => bringTogether(campaignId, keys, identity, lang, getTranslations(lang).codex.entry)) : await lookTogether(campaignId, keys, identity, lang);
          setLook(next);
          if (next && 'changed' in next && next.changed) await changed.current();
        } catch (err) {
          // The next page tries again; nobody waits for it
          console.error('[world] Bringing articles and entries together failed:', err instanceof Error ? err.name : 'unknown');
        }
      });
      return line.current;
    },
    [campaignId, keys, identity, lang, enabled],
  );
  useEffect(() => (keys && enabled ? whenIdle(() => void run(true)) : undefined), [run, keys, enabled]);
  useRealtime(campaignId, LIVE_TABLES, () => void run(false), { enabled: keys !== null && enabled, throttleMs: 2000 });
  const settle = useCallback(() => run(true), [run]);
  return { look, settle };
}
