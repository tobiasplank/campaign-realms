/**
 * The panel of the figures (plan 20261227_plan_map_figures.md, section 3): DM
 * roles choose here whom they place; everyone finds the figures in sight by
 * name, also with a screen reader. Loaded when it is opened.
 */
import { useMemo, useState } from 'react';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import { usePartyData } from '../../campaign/workspace/usePartyData';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { membersOf } from '../../../lib/campaign/parties';
import type { FigureOf } from '../../../lib/maps/figures/figure';
import type { Standing } from '../../../lib/maps/figures/lineup';
import { calledIn } from '../../../lib/maps/figures/token';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import type { MapAccess } from '../OpenMapPage';
import type { Fighter } from '../../../lib/maps/figures/fight';
import FigureFace from './FigureFace';
import type { FigureToken } from './FigureLayer';
import type { Face, Faces } from './useFaces';

/** Somebody chosen to be placed with the next click on the map */
export interface Placing {
  who: readonly FigureOf[];
  /** Of one figure; empty for several */
  name: string;
  hidden: boolean;
  /** Of a fight (lineup.ts): size and whether it is kept back for each of `who` */
  each?: readonly Pick<Standing, 'size' | 'hidden'>[];
  /** What the bar asks for, where it isn't the usual sentence */
  say?: string;
}

interface FigurePanelProps {
  lang: Locale;
  access: MapAccess;
  isDm: boolean;
  faces: Faces;
  tokens: readonly FigureToken[];
  placing: Placing | null;
  onPlace: (placing: Placing | null) => void;
  /** Brings a figure into view and opens its window */
  onShow: (key: string) => void;
  choosing: boolean;
  onChoosing: (choosing: boolean) => void;
  onClose: () => void;
}

/** NPCs shown before somebody searches */
const NPCS_SHOWN = 8;
const MARKER_NAME_MAX = 60;

export default function FigurePanel({ lang, access, isDm, faces, tokens, placing, onPlace, onShow, choosing, onChoosing, onClose }: FigurePanelProps) {
  const t = getTranslations(lang).mapFigures;
  const nameOf = (token: FigureToken) => calledIn(t, token);
  const placed = useMemo(() => new Map(tokens.flatMap((token) => (token.kind === 'character' && token.card ? [[token.card.id, token] as const] : []))), [tokens]);
  const others = tokens.filter((token) => !isDm || !token.card || token.kind !== 'character').sort((one, other) => compareLabels(nameOf(one), nameOf(other), lang));
  return (
    <section className="realm-figure-panel realm-map-panel" aria-label={t.title} data-map-panel="">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-serif text-lg font-bold text-heading">{t.title}</h2>
        <Button variant="ghost" size="sm" icon="close" aria-label={t.close} title={t.close} onClick={onClose} />
      </div>
      {isDm && <Placer lang={lang} access={access} faces={faces} placed={placed} placing={placing} onPlace={onPlace} onShow={onShow} />}
      {(others.length > 0 || !isDm) && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-fg-secondary">{t.onMap}</h3>
          {others.length === 0 && <p className="text-sm text-fg-muted">{t.nobody}</p>}
          <ul>
            {others.map((token) => (
              <li key={token.key}>
                <Row kind={token.kind} face={token.card} fighter={token.fighter} name={nameOf(token)} line={token.kept ? t.kept : token.unseen ? t.inFog : token.own ? t.who.own : token.fighter && token.kind === 'fighter' ? (token.fighter.sideless ? t.unknown : t.fight.camps[token.fighter.camp]) : t.who[token.kind]} icon={token.kept ? 'eye-off' : undefined} label={formatMessage(t.panel.show, { name: nameOf(token) })} onClick={() => onShow(token.key)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {isDm && tokens.length > 1 && <Toggle label={t.panel.several} description={choosing ? t.panel.severalHint : undefined} checked={choosing} onChange={onChoosing} />}
    </section>
  );
}

interface RowProps {
  kind: FigureToken['kind'];
  face: Face | null;
  fighter?: Fighter | null;
  name: string;
  line: string;
  icon?: IconName;
  label: string;
  pressed?: boolean;
  onClick: () => void;
}

const Row = ({ kind, face, fighter, name, line, icon, label, pressed, onClick }: RowProps) => (
  <button type="button" className="realm-figure-row" aria-pressed={pressed} title={label} onClick={onClick}>
    <span className="realm-figure-row__face">
      <FigureFace kind={kind} face={face} image={fighter?.image} hidden={fighter?.hidden && !fighter.image} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold text-fg">{name}</span>
      <span className="block text-xs text-fg-secondary">{line}</span>
    </span>
    {icon && <Icon name={icon} className="shrink-0 text-fg-secondary" />}
  </button>
);

interface PlacerProps extends Pick<FigurePanelProps, 'lang' | 'access' | 'faces' | 'placing' | 'onPlace' | 'onShow'> {
  /** Characters on the map by their id */
  placed: ReadonlyMap<string, FigureToken>;
}

function Placer({ lang, access, faces, placed, placing, onPlace, onShow }: PlacerProps) {
  const t = getTranslations(lang).mapFigures;
  const { parties, memberships, nameOf } = usePartyData(access.campaignId, access.identity, lang);
  const [hidden, setHidden] = useState(false);
  const [more, setMore] = useState<'npc' | 'marker' | null>(null);
  const [query, setQuery] = useState('');
  const [marker, setMarker] = useState('');
  const groups = useMemo(() => {
    const all = [...(faces.characters?.values() ?? [])].sort((one, other) => compareLabels(one.name, other.name, lang));
    const shown = parties
      .filter(({ cast }) => cast === 'pc')
      .map((party) => ({ id: party.id, name: nameOf(party.name), members: all.filter(({ id }) => membersOf(party.id, memberships).has(id)) }))
      .filter(({ members }) => members.length > 0)
      .sort((one, other) => compareLabels(one.name, other.name, lang));
    const alone = all.filter(({ id }) => !shown.some(({ members }) => members.some((member) => member.id === id)));
    return [...shown, ...(alone.length > 0 ? [{ id: '', name: t.panel.noParty, members: alone }] : [])];
  }, [faces, parties, memberships, nameOf, lang, t]);
  const wanted = query.trim().toLocaleLowerCase(lang);
  const npcs = useMemo(() => [...(faces.npcs?.values() ?? [])].sort((one, other) => compareLabels(one.name, other.name, lang)), [faces, lang]);
  const found = npcs.filter(({ name }) => name.toLocaleLowerCase(lang).includes(wanted));

  const isChosen = (kind: 'character' | 'npc', id: string) => placing?.who.some((of) => of.kind === kind && of.id === id) ?? false;
  const choose = (who: FigureOf[], name: string) => onPlace({ who, name, hidden });
  return (
    <>
      {faces.failed && <p className="text-sm text-warning">{t.panel.namesFailed}</p>}
      {faces.characters && groups.length === 0 && <p className="text-sm text-fg-muted">{t.panel.noCharacters}</p>}
      {groups.map(({ id, name, members }) => (
        <div key={id} className="space-y-1">
          <h3 className="text-sm font-semibold text-fg-secondary">{name}</h3>
          <ul>
            {members.map((face) => {
              const token = placed.get(face.id);
              const chosen = isChosen('character', face.id);
              return (
                <li key={face.id}>
                  <Row
                    kind="character"
                    face={face}
                    name={face.name}
                    line={chosen ? t.panel.chosen : token ? t.panel.placed : face.line}
                    icon={chosen ? 'crosshair' : token?.kept ? 'eye-off' : token ? 'check' : undefined}
                    label={formatMessage(token ? t.panel.show : t.panel.place, { name: face.name })}
                    pressed={token ? undefined : chosen}
                    onClick={() => (token ? onShow(token.key) : chosen ? onPlace(null) : choose([{ kind: 'character', id: face.id }], face.name))}
                  />
                </li>
              );
            })}
          </ul>
          {members.filter((face) => !placed.has(face.id)).length > 1 && id !== '' && (
            <Button size="sm" icon="users" fullWidth onClick={() => choose(members.filter((face) => !placed.has(face.id)).map((face) => ({ kind: 'character', id: face.id })), '')}>
              {t.panel.wholeParty}
            </Button>
          )}
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" icon="user" aria-expanded={more === 'npc'} onClick={() => setMore(more === 'npc' ? null : 'npc')}>
          {t.panel.npc}
        </Button>
        <Button size="sm" icon="map-pin" aria-expanded={more === 'marker'} onClick={() => setMore(more === 'marker' ? null : 'marker')}>
          {t.panel.marker}
        </Button>
      </div>
      {more === 'npc' && (
        <div className="space-y-2">
          {npcs.length > NPCS_SHOWN && <SearchField label={t.panel.findNpc} placeholder={t.panel.findNpc} hideLabel clearLabel={t.panel.clearSearch} value={query} onChange={setQuery} />}
          {faces.npcs && found.length === 0 && <p className="text-sm text-fg-muted">{npcs.length === 0 ? t.panel.noNpcs : t.panel.noNpc}</p>}
          <ul>
            {found.slice(0, NPCS_SHOWN).map((face) => {
              const chosen = isChosen('npc', face.id);
              return (
                <li key={face.id}>
                  <Row kind="npc" face={face} name={face.name} line={chosen ? t.panel.chosen : face.line} icon={chosen ? 'crosshair' : undefined} label={formatMessage(t.panel.place, { name: face.name })} pressed={chosen} onClick={() => (chosen ? onPlace(null) : choose([{ kind: 'npc', id: face.id }], face.name))} />
                </li>
              );
            })}
          </ul>
          {found.length > NPCS_SHOWN && <p className="text-xs text-fg-secondary">{formatMessage(t.panel.moreNpcs, { count: found.length - NPCS_SHOWN })}</p>}
        </div>
      )}
      {more === 'marker' && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = marker.trim();
            if (name) choose([{ kind: 'marker', name }], name);
          }}
        >
          <TextField label={t.panel.markerName} hint={t.panel.markerHint} value={marker} maxLength={MARKER_NAME_MAX} onChange={setMarker} />
          <Button type="submit" size="sm" icon="crosshair" fullWidth disabled={marker.trim() === ''}>
            {t.panel.markerPlace}
          </Button>
        </form>
      )}
      <Toggle
        label={t.panel.hidden}
        description={t.panel.hiddenHint}
        checked={hidden}
        onChange={(next) => {
          setHidden(next);
          if (placing) onPlace({ ...placing, hidden: next });
        }}
      />
    </>
  );
}
