/**
 * A DM role changed the character while its owner has the sheet open: nothing
 * changes under their hands, a toast offers to take it over now.
 */
import { useRef } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characterEdits';
import { fetchEdit } from '../../lib/characters/editStore';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { dismissToast, showLastingToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';

const TABLES = ['character_edits'] as const;

export default function EditArrived({ characterId, campaignId, lang }: { characterId: string; campaignId: string; lang: Locale }) {
  const t = getTranslations(lang).characterEdits;
  const told = useRef(0);
  const topic = `character-edit:${characterId}`;
  useRealtime(
    campaignId,
    TABLES,
    () => {
      fetchEdit(campaignId, characterId)
        .then(({ edit }) => {
          if (!edit) dismissToast(topic);
          else if (edit.revision !== told.current) showLastingToast(formatMessage(t.title, { name: edit.author.name || t.someone }), { label: t.takeNow, run: reloadPage }, 'info', topic);
          told.current = edit?.revision ?? 0;
        })
        .catch((err) => console.error('[characters] Looking for an edit of a DM role failed:', err));
    },
    { throttleMs: 1500 },
  );
  return null;
}
