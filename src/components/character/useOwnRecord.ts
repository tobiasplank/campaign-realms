/**
 * The own character on its open page as it is now: what another device of the
 * owner stored in card, sheet and story comes in by itself, and a character
 * that was handed over, taken out of its campaign or encrypted anew leaves
 * the page or loads it again. With typed text or an open dialog a toast
 * offers that instead, so nothing typed is lost. The play state follows by
 * itself (usePlayState.ts).
 */
import { useCallback, useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { fetchOwnCharacter } from '../../lib/characters/client';
import { fresher } from '../../lib/characters/freshRecords';
import type { CharacterRecord } from '../../lib/characters/wire';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { untilCalm } from '../../lib/ui/calm';
import { queueToast, showLastingToast } from '../../lib/ui/toast';
import { hasTypedText, reloadPage } from '../../lib/ui/unsavedText';
import { isRekeying } from './RekeyNotice';

/** Both reach the owner's own topic; the grants of a character handed over go to its former owner */
const TABLES = ['characters', 'character_key_grants'] as const;

export function useOwnRecord(first: CharacterRecord, dictionary: TranslationDictionary): [CharacterRecord, () => Promise<void>] {
  const [record, setRecord] = useState(first);
  const latest = useRef(record);
  latest.current = record;
  const reload = useCallback(async () => {
    const loaded = await fetchOwnCharacter(first.id);
    setRecord((held) => fresher(held, loaded));
  }, [first.id]);
  const leave = useCallback(
    async (change: 'moved' | 'gone' | 'npc') => {
      // This page is encrypting it itself and loads again when that is done
      await untilCalm(() => isRekeying(first.id));
      const t = dictionary.characters.live;
      const gone = change !== 'moved';
      const text = change === 'npc' ? t.npc : t.gone;
      const go = () => (gone ? window.location.assign('/dashboard') : reloadPage());
      if (hasTypedText() || document.querySelector('dialog[open]')) {
        showLastingToast(gone ? text : t.moved, { label: gone ? t.toDashboard : dictionary.ui.reload, run: go }, 'warning', 'character-moved');
        return;
      }
      queueToast(gone ? text : t.movedLoaded, 'info', 12_000);
      go();
    },
    [first.id, dictionary],
  );
  const watch = useRef<Promise<() => Promise<void>> | null>(null);
  useRealtime(
    null,
    TABLES,
    () => {
      watch.current ??= import('../../lib/characters/ownWatch').then(({ ownWatch }) =>
        ownWatch({
          held: () => latest.current,
          onLost: (change) => void leave(change),
          onNewer: async () => {
            await untilCalm();
            await reload();
          },
        }),
      );
      watch.current
        .then((look) => look())
        .catch((err: unknown) => {
          console.error('[characters] Loading what follows the character failed:', err);
          watch.current = null;
        });
    },
    { throttleMs: 1500, catchUp: true },
  );
  return [record, reload];
}
