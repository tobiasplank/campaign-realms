/**
 * Before an own character opens: what a DM role changed on it is taken over
 * (EditTakeover.tsx), then the page loads again with the new sheet. Whatever
 * goes wrong, the character opens as it is ([DOM-PLAYER-CHARACTERS]).
 */
import { useState, type ReactNode } from 'react';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characterEdits';
import EditHold from './EditHold';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import { queueToast } from '../../lib/ui/toast';

const EditTakeover = later(() => import('./EditTakeover'), { failed: ({ onDone }) => onDone(false) });

export default function EditGate({ record, identity, lang, edits = false, children }: { record: CharacterRecord | null; identity: Identity; lang: Locale; /** The page edits the character: later changes of DM roles wait for it */ edits?: boolean; children: ReactNode }) {
  const [waits, setWaits] = useState(Boolean(record?.editWaits && record.campaignId && !record.rekeyRequired));
  if (!waits || !record?.campaignId)
    return edits && record?.campaignId ? (
      <>
        <EditHold characterId={record.id} campaignId={record.campaignId} lang={lang} waits={record.editWaits === true} />
        {children}
      </>
    ) : (
      children
    );
  return (
    <>
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {getTranslations(lang).characterEdits.working}
      </p>
      <EditTakeover
        characterId={record.id}
        campaignId={record.campaignId}
        identity={identity}
        lang={lang}
        tell={queueToast}
        onDone={(changed) => (changed ? window.location.reload() : setWaits(false))}
      />
    </>
  );
}
