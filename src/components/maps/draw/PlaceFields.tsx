/** Choosing a place of the world to put on a drawing, and one that stands there (plan 20261224_plan_map_drawing.md, step 7). */
import type { ReactNode } from 'react';
import Button from '../../base/Button';
import WorldPicker from '../../world/WorldPicker';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/codex';
import '../../../i18n/parts/mapDrawing';
import '../../../i18n/parts/world';
import type { WorldGraph } from '../../../lib/world';
import type { MapAccess } from '../OpenMapPage';
import Switches from './Switches';

export interface PlaceWorld {
  access: MapAccess;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
}

/** Who sees it is decided in the world, so it is only said here. `held`: a hidden room keeps it off the map */
function SeenBy({ lang, graph, nodeId, held = false }: { lang: Locale; graph: WorldGraph | null; nodeId: string; held?: boolean }) {
  const t = getTranslations(lang).mapDrawing.panel;
  const node = graph?.byId.get(nodeId);
  return node && <p className="text-sm text-fg-secondary">{held ? t.placeHeld : node.visibility === 'party' ? t.placeShown : t.placeHidden}</p>;
}

interface PlaceToolProps extends PlaceWorld {
  lang: Locale;
  value: string | null;
  onChange: (nodeId: string | null) => void;
  children: ReactNode;
}

export function PlaceTool({ lang, access, graph, reloadGraph, value, onChange, children }: PlaceToolProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.mapDrawing.panel;
  return (
    <>
      <WorldPicker label={t.place} graph={graph} value={value} onChange={onChange} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={{ ...access, onCreated: reloadGraph }} />
      {value === null ? <p className="text-sm text-fg-secondary">{t.placeHint}</p> : <p className="text-sm font-semibold text-fg">{t.placeClick}</p>}
      {value !== null && <SeenBy lang={lang} graph={graph} nodeId={value} />}
      <Switches>{children}</Switches>
    </>
  );
}

export function PlacePicked({ lang, graph, nodeId, held, onRemove, children }: { lang: Locale; graph: WorldGraph | null; nodeId: string; held: boolean; onRemove: () => void; children: ReactNode }) {
  const t = getTranslations(lang).mapDrawing.panel;
  return (
    <>
      <p className="font-semibold text-fg">{graph?.byId.get(nodeId)?.payload.title}</p>
      <SeenBy lang={lang} graph={graph} nodeId={nodeId} held={held} />
      <Switches>{children}</Switches>
      <div>
        <Button variant="danger" icon="trash" onClick={onRemove}>
          {t.placeRemove}
        </Button>
      </div>
    </>
  );
}
