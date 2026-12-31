/** The map on the table is no longer what players may see (plan 07b). Nothing is drawn again by itself: the DM decides when everyone sees what changed. */
import Alert from '../base/Alert';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import type { MapPiece } from '../../lib/presentation/mapPiece';
import { newsOf } from '../../lib/presentation/mapSheet';
import { shownSheet } from '../../lib/presentation/shownSheets';
import type { PresentMap } from './loadMapRows';

interface Props {
  piece: MapPiece;
  /** Null: it is gone */
  map: PresentMap | null;
  busy: boolean;
  t: TranslationDictionary['presentation'];
  onRenew: (map: PresentMap, stageId: string) => void;
}

export default function MapNews({ piece, map, busy, t, onRenew }: Props) {
  const version = map?.versions.find(({ stageId }) => stageId === piece.id) ?? null;
  const news = newsOf(piece.state, shownSheet(piece.state), version);
  if (!news) return null;
  return (
    <Alert
      tone={news === 'changed' ? 'info' : 'warning'}
      action={
        map && version ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => onRenew(map, version.stageId)}>
            {t.map.renew}
          </Button>
        ) : undefined
      }
    >
      {t.map[news]}
    </Alert>
  );
}
