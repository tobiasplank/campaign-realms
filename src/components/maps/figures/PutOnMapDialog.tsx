/**
 * Chooses the map for the running fight (plan 20261227_plan_map_figures.md,
 * section 4.1): the one most of its people already stand on comes first. The
 * map then asks where the others stand (`useLineup`).
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import Toggle from '../../base/Toggle';
import { useCampaignKeys } from '../../campaign/workspace/useCampaignKeys';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { mapsPath } from '../../../lib/campaign/paths';
import { stateOf } from '../../../lib/encounters/openedFights';
import type { Combatant } from '../../../lib/encounters/state';
import { useRunningFight } from '../../../lib/encounters/useRunningFight';
import { loadFightMaps, type FightMap } from '../../../lib/maps/figures/fightMaps';
import { handFight, lineupOn, type Lineup } from '../../../lib/maps/figures/lineup';
import { sceneOfMap } from '../../../lib/maps/view/scene';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import styles from '../../../styles/maps.late.css?url';
import MapPreview from '../MapPreview';
import FigureFace from './FigureFace';
import type { PutOnMapProps } from './PutOnMap';
import { useFaces } from './useFaces';
import { useFightsOver } from './useFightsOver';

/** By address: the page of the fight has no map on it */
export { styles };

/** Names of who already stands there, more are only counted */
const NAMES_MAX = 4;
const FACES_MAX = 10;

interface Choice extends FightMap {
  title: string;
  scene: ReturnType<typeof sceneOfMap>;
}

export default function PutOnMapDialog({ lang, campaignId, publicId, userId, identity, onClose }: PutOnMapProps & { onClose: () => void }) {
  const t = getTranslations(lang).mapFigures.lineup;
  const close = getTranslations(lang).mapFigures.close;
  const { keys, failed: keysFailed } = useCampaignKeys(campaignId, identity);
  const { loaded } = useRunningFight(campaignId, identity);
  const [maps, setMaps] = useState<readonly Choice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    if (!keys) return;
    let active = true;
    loadFightMaps({ campaignId, keys, identity })
      .then((found) => {
        if (!active) return;
        setMaps(found.map((map) => ({ ...map, title: map.open.map.payload.title, scene: sceneOfMap(map.open.map.payload.picture) })));
        setFailed(false);
      })
      .catch((err: unknown) => {
        console.error('[maps] Loading the maps for a fight failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity]);

  const encounter = loaded?.encounter?.id ?? null;
  const state = loaded && stateOf(loaded);
  const standingFigures = useMemo(() => maps?.flatMap(({ figures }) => figures ?? []) ?? null, [maps]);
  const over = useFightsOver(campaignId, identity, encounter, standingFigures);
  const choices = useMemo(() => {
    if (!maps || !encounter || !state || !over) return null;
    return maps
      .map((map) => ({ ...map, lineup: lineupOn(encounter, state, map.figures ?? [], over) }))
      .sort((one, other) => standing(other.lineup).length - standing(one.lineup).length || compareLabels(one.title, other.title, lang));
  }, [maps, encounter, state, over, lang]);
  const usable = choices?.filter(({ figures }) => figures !== null) ?? [];
  const chosen = usable.find(({ open }) => open.id === picked) ?? usable[0] ?? null;
  const waiting = useDelayedFlag(!choices && !failed && !keysFailed);
  const joining = chosen ? [...chosen.lineup.foes, ...chosen.lineup.party] : [];
  const { characters } = useFaces({ campaignId, keys, identity }, userId, publicId, true);
  const nameOf = ({ characterId, name }: Combatant) => (characterId ? characters?.get(characterId)?.name : undefined) ?? name;

  const lineOf = ({ figures, lineup }: Pick<FightMap, 'figures'> & { lineup: Lineup }): string => {
    if (!figures) return t.unreadable;
    const there = standing(lineup);
    if (there.length === 0) return figures.length === 0 ? t.empty : t.hereNone;
    if (there.length > NAMES_MAX) return formatMessage(t.hereMany, { count: there.length });
    return formatMessage(there.length === 1 ? t.hereOne : t.hereSome, { names: new Intl.ListFormat(lang).format(there.map(nameOf)) });
  };
  const onlyFoes = joining.every(({ camp }) => camp === 'foe');
  const joins = joining.length === 0 ? t.nobody : `${onlyFoes ? (joining.length === 1 ? t.foesOne : formatMessage(t.foesMany, { count: joining.length })) : formatMessage(t.count, { count: joining.length })} ${t.stay}`;
  const go = () => {
    if (!chosen || !encounter) return;
    handFight(chosen.open.id, { encounter, hidden });
    window.location.assign(mapsPath(publicId, chosen.open.id));
  };
  return (
    <Dialog
      open
      title={t.title}
      description={t.hint}
      closeLabel={close}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t.cancel}</Button>
          <Button variant="primary" disabled={!chosen} onClick={go}>
            {t.next}
          </Button>
        </>
      }
    >
      {failed || keysFailed ? (
        <Alert tone="danger">{t.loadFailed}</Alert>
      ) : !choices ? (
        <p className="flex min-h-6 items-center gap-2 text-sm text-fg-secondary" role="status">
          {waiting && (
            <>
              <Icon name="loader" className="animate-spin text-accent" />
              {t.loadingMaps}
            </>
          )}
        </p>
      ) : choices.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.noMaps}</p>
      ) : (
        <div className="space-y-5">
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-semibold text-fg">{t.map}</legend>
            <div className="realm-map-choices realm-surface realm-list-rule">
              {choices.map((map) => (
                <label key={map.open.id} className="realm-map-choice" data-disabled={map.figures ? undefined : ''}>
                  <input type="radio" name="fight-map" className="sr-only" checked={chosen?.open.id === map.open.id} disabled={!map.figures} onChange={() => setPicked(map.open.id)} />
                  <MapPreview scene={map.scene} rim={2} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-lg font-semibold text-heading wrap-anywhere">{map.title}</span>
                    <span className="block text-xs text-fg-secondary">{lineOf(map)}</span>
                  </span>
                  <span className="realm-map-choice__circle" aria-hidden="true" />
                </label>
              ))}
            </div>
          </fieldset>
          {chosen && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-fg">{t.who}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {joining.length > 0 && (
                  <ul className="realm-fight-faces">
                    {joining.slice(0, FACES_MAX).map((who) => (
                      <li key={who.pid} data-camp={who.camp} title={nameOf(who)}>
                        <FigureFace kind={who.characterId ? 'character' : 'fighter'} face={(who.characterId && characters?.get(who.characterId)) || null} fighter={who.characterId ? null : who} />
                        <span className="sr-only">{nameOf(who)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="min-w-48 flex-1 text-xs text-fg-secondary">{joins}</p>
              </div>
            </div>
          )}
          {chosen?.lineup.foes.some((who) => !who.hidden) && <Toggle className="realm-surface px-4 py-3" label={t.hidden} description={t.hiddenHint} checked={hidden} onChange={setHidden} />}
        </div>
      )}
    </Dialog>
  );
}

/** Those with a spot on the map, also as an NPC */
const standing = ({ here, asNpc }: Lineup): Combatant[] => [...here, ...asNpc.map(({ who }) => who)];
