/**
 * While the owner edits the character here (wizard, level-up, new rules),
 * changes of DM roles wait in every tab of the browser, so nothing changes
 * under what is typed; one quiet line says so. The character's page takes
 * them over afterwards (EditGate.tsx).
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characterEdits';
import { fetchEdit, holdEditing } from '../../lib/characters/editStore';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';

const TABLES = ['character_edits'] as const;

export default function EditHold({ characterId, campaignId, lang, waits }: { characterId: string; campaignId: string; lang: Locale; /** One waited already when the page was loaded */ waits: boolean }) {
  const t = getTranslations(lang).characterEdits;
  /** Who made the edit that waits; null: none does */
  const [author, setAuthor] = useState<string | null>(null);
  useEffect(() => holdEditing(characterId), [characterId]);
  const look = useCallback(() => {
    fetchEdit(campaignId, characterId)
      .then(({ edit }) => setAuthor(edit ? edit.author.name : null))
      .catch((err) => console.error('[characters] Looking for an edit of a DM role failed:', err));
  }, [campaignId, characterId]);
  useEffect(() => {
    if (waits) look();
  }, [waits, look]);
  useRealtime(campaignId, TABLES, look, { throttleMs: 1500 });
  return author === null ? null : <Alert className="mb-4">{formatMessage(t.waitsHere, { name: author || t.someone })}</Alert>;
}
