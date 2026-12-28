/**
 * "Take opponents off the map" for the window after a fight (plan
 * 20261227_plan_map_figures.md, section 4.1), for DM roles: nothing goes by
 * itself, and the toast brings them back. NPCs who stood there before the
 * fight are plain NPCs again. Both work on the figures as they are at that
 * moment, not as this page read them. Stands only while the fight has such
 * figures on a map. Load it with `later`: it brings everything of figures.
 */
import { useCallback, useEffect, useState } from 'react';
import Button from '../../base/Button';
import { useCampaignKeys } from '../../campaign/workspace/useCampaignKeys';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/mapFigures';
import type { Identity } from '../../../lib/crypto/identity';
import type { EncounterState } from '../../../lib/encounters/state';
import { loadUsedMaps, type FightMap } from '../../../lib/maps/figures/fightMaps';
import { loadKnownNpcs } from '../../../lib/maps/figures/knownNpcs';
import { clearedBy, clearing, nowHidden, uncleared, type Cleared } from '../../../lib/maps/figures/lineup';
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

/** One map with something to clear */
interface Standing extends Cleared {
  open: FightMap['open'];
}
const NOTHING: Cleared = { off: [], back: [] };
const isNothing = ({ off, back }: Cleared) => off.length + back.length === 0;

export default function TakeFoesOff({ lang, campaignId, identity, encounter, state }: TakeFoesOffProps) {
  const { encounters, mapFigures: { takeOff: t } } = getTranslations(lang);
  const { keys } = useCampaignKeys(campaignId, identity);
  const [maps, setMaps] = useState<readonly Standing[]>([]);
  const [busy, setBusy] = useState(false);
  const look = useCallback(async (): Promise<Standing[]> => {
    if (!keys) return [];
    const found = await loadUsedMaps({ campaignId, keys, identity });
    return found.map(({ open, figures }) => ({ open, ...(figures ? clearing(encounter, state, figures, newMark) : NOTHING) })).filter((map) => !isNothing(map));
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
  /** The button follows what stands there now; when that can't be read it stays as it is */
  const lookAgain = () =>
    look()
      .then(setMaps)
      .catch((err: unknown) => console.error('[maps] Looking for opponents on maps failed:', err instanceof Error ? err.name : 'unknown'));
  const takeOff = async () => {
    setBusy(true);
    const done: Standing[] = [];
    let failed = false;
    try {
      // One after the other, so that what is done can be taken back when a later one fails
      const there = await look();
      const stood = new Set(there.flatMap(({ back }) => back.flatMap(({ npc: { of } }) => (of.kind === 'npc' ? [of.id] : []))));
      const { known } = stood.size > 0 ? await loadKnownNpcs(access, stood) : { known: undefined };
      for (const { open } of there) {
        let cleared = NOTHING;
        await saveFigures(access, open, (figures) => clearedBy((cleared = clearing(encounter, state, figures, newMark, known))));
        if (!isNothing(cleared)) done.push({ open, ...cleared });
      }
    } catch (err) {
      failed = true;
      console.error('[maps] Taking opponents off a map failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.failed, 'danger');
    }
    const count = done.reduce((sum, { off }) => sum + off.length, 0);
    if (done.length > 0) {
      const hidden = [...new Set(done.flatMap(nowHidden).map(({ of }) => (of.kind === 'fighter' && state.combatants.find(({ pid }) => pid === of.pid)?.name) || encounters.run.unknownCreature))];
      const says = [
        count === 0 ? t.doneNpcs : count === 1 ? t.doneOne : formatMessage(t.doneMany, { count }),
        hidden.length > 0 ? formatMessage(t.hidden, { names: new Intl.ListFormat(lang).format(hidden) }) : '',
      ];
      showUndoToast(says.filter(Boolean).join(' '), async () => {
        for (const { open, ...cleared } of done) await saveFigures(access, open, (figures) => uncleared(cleared, figures, newMark));
        await lookAgain();
      });
    } else if (!failed) showToast(t.none, 'info');
    await lookAgain();
    setBusy(false);
  };
  const onlyNpcs = maps.every(({ off }) => off.length === 0);
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-4">
      <p className="min-w-0 grow basis-60 text-xs text-fg-muted">{onlyNpcs ? t.npcsHint : t.hint}</p>
      <Button variant="secondary" icon="map" busy={busy} onClick={() => void takeOff()}>
        {onlyNpcs ? t.npcs : maps.length === 1 ? t.one : t.several}
      </Button>
    </div>
  );
}
