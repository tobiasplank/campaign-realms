/** Choosing the place that is put on a map next (plan 09, building plan 4) */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import WorldPicker from '../world/WorldPicker';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/maps';
import '../../i18n/parts/world';
import type { WorldGraph } from '../../lib/world';
import type { MapAccess } from './OpenMapPage';

interface PutPlaceDialogProps {
  lang: Locale;
  access: MapAccess;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  onClose: () => void;
  onChosen: (nodeId: string) => void;
}

export default function PutPlaceDialog({ lang, access, graph, reloadGraph, onClose, onChosen }: PutPlaceDialogProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.maps.placing;
  const [nodeId, setNodeId] = useState<string | null>(null);
  return (
    <Dialog
      open
      title={t.title}
      description={t.text}
      closeLabel={t.cancel}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon="crosshair" disabled={nodeId === null} onClick={() => nodeId !== null && onChosen(nodeId)}>
            {t.next}
          </Button>
        </>
      }
    >
      <WorldPicker label={t.place} graph={graph} value={nodeId} onChange={setNodeId} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={{ ...access, onCreated: reloadGraph }} />
    </Dialog>
  );
}
