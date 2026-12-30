/** DM roles see on a player's character that an edit still waits for its owner, and can take it back */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import ConfirmButton from '../base/ConfirmButton';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterEdits';
import { fetchEdit, withdrawEdit } from '../../lib/characters/editStore';
import type { StoredEdit } from '../../lib/characters/editWire';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

const TABLES = ['character_edits'] as const;

interface EditWaitingProps {
  campaignId: string;
  characterId: string;
  ownerName: string;
  userId: string;
  dictionary: TranslationDictionary;
}

export default function EditWaiting({ campaignId, characterId, ownerName, userId, dictionary }: EditWaitingProps) {
  const t = dictionary.characterEdits;
  const [edit, setEdit] = useState<StoredEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      fetchEdit(campaignId, characterId)
        .then((response) => setEdit(response.edit))
        .catch((err) => console.error('[characters] Looking for a waiting edit failed:', err)),
    [campaignId, characterId],
  );
  useEffect(() => void load(), [load]);
  useRealtime(campaignId, TABLES, () => void load(), { throttleMs: 1500 });

  if (!edit) return null;
  const withdraw = async () => {
    setBusy(true);
    try {
      await withdrawEdit(campaignId, characterId, edit);
      showToast(t.withdrawn);
    } catch (err) {
      console.error('[characters] Taking back the edit failed:', err);
      showToast(t.withdrawFailed, 'danger');
    }
    await load();
    setBusy(false);
  };
  return (
    <Alert tone="info">
      <div className="-my-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span>{edit.author.id === userId ? formatMessage(t.waits, { owner: ownerName }) : formatMessage(t.waitsFrom, { author: edit.author.name || t.someone, owner: ownerName })}</span>
        <ConfirmButton variant="secondary" icon="undo" confirmLabel={t.withdrawConfirm} busy={busy} onConfirm={withdraw}>
          {t.withdraw}
        </ConfirmButton>
      </div>
    </Alert>
  );
}
