/**
 * What a DM role changes on an own character is taken over while the owner's
 * browser is open, unasked and without loading the page again
 * (src/lib/characters/editStore.ts); a short toast names what changed. Where
 * the owner has to decide, a toast offers to look, so no dialog opens under
 * their hands. While the character is edited in another tab the change waits.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characterEdits';
import { askAgain } from '../../lib/characters/editLater';
import type { EditPart } from '../../lib/characters/edits';
import { takeOverWhenFree } from '../../lib/characters/editStore';
import type { Identity } from '../../lib/crypto/identity';
import { untilCalm } from '../../lib/ui/calm';
import { formatMessage } from '../../lib/ui/format';
import { dismissToast, showLastingToast, showToast } from '../../lib/ui/toast';

const EditTakeover = later(() => import('./EditTakeover'), { failed: ({ onDone }) => onDone(false) });

/** The tab the owner looks at goes first, so the toast stands there */
const HIDDEN_WAIT_MS = 2_000;
/** After a failure, such as two edits within the second the server allows one save, or while there is no network; the last one repeats */
const AGAIN_MS = [2_000, 5_000, 20_000, 60_000, 300_000];
/** The toast stays long enough to be read in the middle of a fight */
const TOLD_MS = 8_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface LiveEditProps {
  characterId: string;
  campaignId: string;
  identity: Identity;
  lang: Locale;
  /** Looks for an edit whenever it goes up */
  look: number;
  /** The page shows the character: it changes only while no dialog is open, and one put off stands there from the start */
  sheet?: boolean;
  /** The character may read differently now, also when another tab took the edit over; asked again when it fails */
  onChanged?: () => Promise<void>;
}

export default function LiveEdit({ characterId, campaignId, identity, lang, look, sheet = false, onChanged }: LiveEditProps) {
  const t = getTranslations(lang).characterEdits;
  const [asking, setAsking] = useState(false);
  const topic = `character-edit:${characterId}`;
  const changed = useRef(onChanged);
  changed.current = onChanged;
  /** The edit the owner was told about already */
  const told = useRef('');

  const attempt = useCallback(async () => {
    if (sheet) await untilCalm();
    const outcome = await takeOverWhenFree(characterId, campaignId, identity);
    if (outcome.kind === 'ask' || (outcome.kind === 'later' && sheet)) {
      const key = outcome.kind === 'ask' ? `${outcome.edit.id}:${outcome.edit.revision}` : 'later';
      if (told.current === key) return;
      told.current = key;
      const open = () => {
        askAgain(characterId);
        setAsking(true);
      };
      const name = outcome.author || t.someone;
      if (outcome.kind === 'ask') showLastingToast(formatMessage(t.decide, { name }), { label: t.look, run: open }, 'info', topic);
      else showLastingToast(formatMessage(t.title, { name }), { label: t.takeNow, run: open }, 'info', topic);
      return;
    }
    if (outcome.kind !== 'taken' && outcome.kind !== 'gone') return;
    if (told.current) dismissToast(topic);
    told.current = '';
    if (outcome.kind === 'taken' && outcome.parts.length > 0) showToast(formatMessage(t.live, { name: outcome.author || t.someone, parts: partList(outcome.parts, t.parts, lang) }), 'info', TOLD_MS);
    await changed.current?.();
  }, [characterId, campaignId, identity, lang, sheet, t, topic]);

  /** One after the other; what arrives meanwhile is looked for once more */
  const running = useRef(false);
  const again = useRef(false);
  const here = useRef(true);
  /** Ends the wait after a failure: something arrived, so there is a network again */
  const wake = useRef<() => void>(() => undefined);
  const run = useCallback(async () => {
    again.current = true;
    if (running.current) return wake.current();
    running.current = true;
    if (document.hidden) await wait(HIDDEN_WAIT_MS);
    let failures = 0;
    while (again.current && here.current) {
      again.current = false;
      try {
        await attempt();
        failures = 0;
      } catch (err) {
        // Nobody asked for it, so nothing is said: the edit waits on the server and the page keeps what it shows
        console.error('[characters] Taking over the edit of a DM role failed:', err);
        await Promise.race([wait(AGAIN_MS[Math.min(failures++, AGAIN_MS.length - 1)]), new Promise<void>((resolve) => (wake.current = resolve))]);
        again.current = true;
      }
    }
    running.current = false;
  }, [attempt]);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  useEffect(() => {
    if (!asking) void run();
  }, [look, asking, run]);

  if (!asking) return null;
  return (
    <EditTakeover
      characterId={characterId}
      campaignId={campaignId}
      identity={identity}
      lang={lang}
      tell={showToast}
      // Looks again then, which also loads the character
      onDone={() => setAsking(false)}
    />
  );
}

const partList = (parts: readonly EditPart[], names: Record<EditPart, string>, lang: Locale): string => new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts.map((part) => names[part]));
