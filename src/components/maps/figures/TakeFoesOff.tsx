/**
 * "Take opponents off the map" for the window after a fight (plan
 * 20261227_plan_map_figures.md, section 4.1), for DM roles: nothing goes by
 * itself, and the toast brings them back. Stands only while opponents of this
 * fight are on a map. Load it with `later`: it brings everything of figures.
 */
import { useCallback, useEffect, useState } from 'react';
import Button from '../../base/Button';
import { useCampaignKeys } from '../../campaign/workspace/useCampaignKeys';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import type { Identity } from '../../../lib/crypto/identity';
import type { EncounterState } from '../../../lib/encounters/state';
import { undoing, type FigureChange } from '../../../lib/maps/figures/changes';
import { loadUsedMaps, type FightMap } from '../../../lib/maps/figures/fightMaps';
import { foesOn } from '../../../lib/maps/figures/lineup';
import { newMark } from '../../../lib/maps/figures/seal';
import { saveFigures } from '../../../lib/maps/figures/store';
import { formatMessage } from '../../../lib/ui/format';
import { showToast, showUndoToast } from '../../../lib/ui/toast';

interface TakeFoesOffProps {
  lang: Locale;
  campaignId: string;
  identity: Identity;
  /** Id of the fight that ended */
  encounter: string;
  state: EncounterState;
}

/** One map with the opponents on it */
interface Standing {
  open: FightMap['open'];
  figures: NonNullable<FightMap['figures']>;
  ids: string[];
}

export default function TakeFoesOff({ lang, campaignId, identity, encounter, state }: TakeFoesOffProps) {
  const t = getTranslations(lang).mapFigures.takeOff;
  const { keys } = useCampaignKeys(campaignId, identity);
  const [maps, setMaps] = useState<readonly Standing[]>([]);
  const [busy, setBusy] = useState(false);
  const look = useCallback(async (): Promise<Standing[]> => {
    if (!keys) return [];
    const found = await loadUsedMaps({ campaignId, keys, identity });
    return found.flatMap(({ open, figures }) => {
      const ids = figures ? foesOn(encounter, state, figures) : [];
      return figures && ids.length > 0 ? [{ open, figures, ids }] : [];
    });
  }, [campaignId, keys, identity, encounter, state]);
  useEffect(() => {
    let active = true;
    look()
      .then((found) => active && setMaps(found))
      .catch((err: unknown) => console.error('[maps] Looking for opponents on maps failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [look]);
  if (!keys || maps.length === 0) return null;

  const access = { campaignId, keys, identity };
  const takeOff = async () => {
    setBusy(true);
    const backs: { open: FightMap['open']; changes: FigureChange[] }[] = [];
    let count = 0;
    try {
      // One after the other, so that what is done can be taken back when a later one fails
      for (const { open, figures, ids } of maps) {
        const change: FigureChange = { do: 'drop', ids };
        await saveFigures(access, open, [change]);
        backs.push({ open, changes: undoing(figures, change, newMark) });
        count += ids.length;
      }
    } catch (err) {
      console.error('[maps] Taking opponents off a map failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.failed, 'danger');
    }
    if (count > 0) {
      showUndoToast(count === 1 ? t.doneOne : formatMessage(t.doneMany, { count }), async () => {
        for (const { open, changes } of backs) await saveFigures(access, open, changes);
        setMaps(await look());
      });
    }
    setMaps(maps.slice(backs.length));
    setBusy(false);
  };
  return (
    <Button variant="secondary" icon="map" busy={busy} onClick={() => void takeOff()}>
      {maps.length === 1 ? t.one : t.several}
    </Button>
  );
}
