/**
 * A DM role changed the character while its owner has the sheet open: nothing
 * changes under their hands, a toast offers to take it over now. An edit
 * put off in this tab stands there from the start.
 */
import { useCallback, useEffect, useRef } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characterEdits';
import { askAgain } from '../../lib/characters/editLater';
import { fetchEdit } from '../../lib/characters/editStore';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { dismissToast, showLastingToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';

const TABLES = ['character_edits'] as const;

interface EditArrivedProps {
  characterId: string;
  campaignId: string;
  lang: Locale;
  /** One waited already when the page was loaded */
  waits: boolean;
}

export default function EditArrived({ characterId, campaignId, lang, waits }: EditArrivedProps) {
  const t = getTranslations(lang).characterEdits;
  const told = useRef('');
  const topic = `character-edit:${characterId}`;
  const look = useCallback(() => {
    const take = () => {
      askAgain(characterId);
      reloadPage();
    };
    fetchEdit(campaignId, characterId)
      .then(({ edit }) => {
        const key = edit ? `${edit.id}:${edit.revision}` : '';
        if (!edit) dismissToast(topic);
        else if (key !== told.current) showLastingToast(formatMessage(t.title, { name: edit.author.name || t.someone }), { label: t.takeNow, run: take }, 'info', topic);
        told.current = key;
      })
      .catch((err) => console.error('[characters] Looking for an edit of a DM role failed:', err));
  }, [characterId, campaignId, t, topic]);
  useEffect(() => {
    if (waits) look();
  }, [waits, look]);
  useRealtime(campaignId, TABLES, look, { throttleMs: 1500 });
  return null;
}
