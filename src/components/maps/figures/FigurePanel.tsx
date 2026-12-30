/**
 * The panel of the figures (plan 20261227_plan_map_figures.md, section 3): DM
 * roles choose here whom they place; everyone finds the figures in sight by
 * name, also with a screen reader. Loaded when it is opened.
 */
import { useId, useMemo, useState } from 'react';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import SearchField from '../../base/SearchField';
import Tabs, { tabPanelProps } from '../../base/Tabs';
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
import { MapPanel } from '../MapPage';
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
  /** Starts choosing several with clicks on the map */
  onChoosing: () => void;
  onClose: () => void;
}

/** NPCs shown before somebody searches */
const NPCS_SHOWN = 8;
const MARKER_NAME_MAX = 60;

type Side = 'party' | 'npcs' | 'markers';

export default function FigurePanel({ lang, access, isDm, faces, tokens, placing, onPlace, onShow, onChoosing, onClose }: FigurePanelProps) {
  const t = getTranslations(lang).mapFigures;
  const [side, setSide] = useState<Side>('party');
  const [hidden, setHidden] = useState(false);
  const tabs = useId();
  const nameOf = (token: FigureToken) => calledIn(t, token);
  const placed = useMemo(() => new Map(tokens.flatMap((token) => (token.kind === 'character' && token.card ? [[token.card.id, token] as const] : []))), [tokens]);
  // The party of a DM role lists its characters itself; everyone else on the map stands with their kind
  const standing = tokens
    .filter((token) => !isDm || (side === 'markers' ? token.kind === 'marker' : side === 'party' ? token.kind === 'character' && !token.card : token.kind !== 'marker' && token.kind !== 'character'))
    .sort((one, other) => compareLabels(nameOf(one), nameOf(other), lang));
  const list = standing.length > 0 && (
    <ul className="realm-surface realm-list-rule px-4">
      {standing.map((token) => (
        <li key={token.key}>
          <Row kind={token.kind} face={token.card} fighter={token.fighter} name={nameOf(token)} line={token.kept ? t.kept : token.unseen ? t.inFog : token.own ? t.who.own : token.fighter && token.kind === 'fighter' ? (token.fighter.sideless ? t.unknown : t.fight.camps[token.fighter.camp]) : t.who[token.kind]} icon={token.kept ? 'eye-off' : undefined} word={t.panel.showWord} label={formatMessage(t.panel.show, { name: nameOf(token) })} onClick={() => onShow(token.key)} />
        </li>
      ))}
    </ul>
  );
  const choose = (who: FigureOf[], name: string) => onPlace({ who, name, hidden });
  const shared = { lang, faces, placing, onPlace, choose };
  return (
    <MapPanel title={t.title} closeLabel={t.close} onClose={onClose} id="figures">
      {isDm ? (
        <>
          <Tabs<Side> label={t.panel.sidesLabel} variant="pill" idPrefix={tabs} value={side} onChange={setSide} tabs={[{ id: 'party', label: t.panel.sides.party }, { id: 'npcs', label: t.panel.sides.npcs }, { id: 'markers', label: t.panel.sides.markers }]} />
          {faces.failed && <p className="text-sm text-warning">{t.panel.namesFailed}</p>}
          <div {...tabPanelProps(tabs, side, true)} className="grid gap-4">
            {list && (
              <div className="space-y-2">
                {side !== 'party' && <h3 className="font-serif text-xl font-medium text-heading">{t.onMap}</h3>}
                {list}
              </div>
            )}
            {side === 'party' ? <Characters {...shared} access={access} placed={placed} onShow={onShow} /> : side === 'npcs' ? <Npcs {...shared} /> : <Marker lang={lang} choose={choose} />}
          </div>
          <div className="realm-surface px-4 py-3">
            <Toggle
              label={t.panel.hidden}
              description={t.panel.hiddenHint}
              checked={hidden}
              onChange={(next) => {
                setHidden(next);
                if (placing) onPlace({ ...placing, hidden: next });
              }}
            />
          </div>
          {tokens.length > 1 && (
            <Button variant="ghost" icon="check-check" className="self-start justify-self-start" onClick={onChoosing}>
              {t.panel.several}
            </Button>
          )}
        </>
      ) : (
        list || <p className="text-fg-secondary">{t.nobody}</p>
      )}
    </MapPanel>
  );
}

interface RowProps {
  kind: FigureToken['kind'];
  face: Face | null;
  fighter?: Fighter | null;
  name: string;
  line: string;
  icon?: IconName;
  /** What a press does, in one word */
  word: string;
  label: string;
  pressed?: boolean;
  onClick: () => void;
}

const Row = ({ kind, face, fighter, name, line, icon, word, label, pressed, onClick }: RowProps) => (
  <button type="button" className="realm-map-row" aria-pressed={pressed} title={label} onClick={onClick}>
    <span className="realm-figure-row__face">
      <FigureFace kind={kind} face={face} fighter={fighter} />
    </span>
    <span className="min-w-0 flex-1">
      <strong>{name}</strong>
      {line && (
        <small>
          {icon && <Icon name={icon} className="mr-1 inline-block align-[-0.2em]" />}
          {line}
        </small>
      )}
    </span>
    <span className="realm-map-row__word">{word}</span>
  </button>
);

interface PlacerProps extends Pick<FigurePanelProps, 'lang' | 'faces' | 'placing' | 'onPlace'> {
  choose: (who: FigureOf[], name: string) => void;
}

const isChosen = (placing: Placing | null, kind: 'character' | 'npc', id: string) => placing?.who.some((of) => of.kind === kind && of.id === id) ?? false;

function Characters({ lang, access, faces, placed, placing, onPlace, choose, onShow }: PlacerProps & Pick<FigurePanelProps, 'access' | 'onShow'> & { /** Characters on the map by their id */ placed: ReadonlyMap<string, FigureToken> }) {
  const t = getTranslations(lang).mapFigures;
  const { parties, memberships, nameOf } = usePartyData(access.campaignId, access.identity, lang);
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
  if (faces.characters && groups.length === 0) return <p className="text-fg-secondary">{t.panel.noCharacters}</p>;
  return groups.map(({ id, name, members }) => {
    const missing = members.filter((face) => !placed.has(face.id));
    return (
      <div key={id} className="space-y-2">
        {groups.length > 1 && <h3 className="font-serif text-xl font-medium text-heading">{name}</h3>}
        <ul className="realm-surface realm-list-rule px-4">
          {members.map((face) => {
            const token = placed.get(face.id);
            const chosen = isChosen(placing, 'character', face.id);
            return (
              <li key={face.id}>
                <Row
                  kind="character"
                  face={face}
                  name={face.name}
                  line={chosen ? t.panel.chosen : token ? (token.kept ? t.kept : t.panel.placed) : face.line}
                  icon={chosen ? 'crosshair' : token?.kept ? 'eye-off' : undefined}
                  word={token ? t.panel.showWord : chosen ? t.panel.cancelWord : t.panel.placeWord}
                  label={formatMessage(token ? t.panel.show : t.panel.place, { name: face.name })}
                  pressed={token ? undefined : chosen}
                  onClick={() => (token ? onShow(token.key) : chosen ? onPlace(null) : choose([{ kind: 'character', id: face.id }], face.name))}
                />
              </li>
            );
          })}
        </ul>
        {missing.length > 1 && id !== '' && (
          <Button variant="ghost" icon="users" onClick={() => choose(missing.map((face) => ({ kind: 'character', id: face.id })), '')}>
            {t.panel.wholeParty}
          </Button>
        )}
      </div>
    );
  });
}

function Npcs({ lang, faces, placing, onPlace, choose }: PlacerProps) {
  const t = getTranslations(lang).mapFigures;
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase(lang);
  const npcs = useMemo(() => [...(faces.npcs?.values() ?? [])].sort((one, other) => compareLabels(one.name, other.name, lang)), [faces, lang]);
  const found = npcs.filter(({ name }) => name.toLocaleLowerCase(lang).includes(wanted));
  return (
    <div className="space-y-3">
      {npcs.length > NPCS_SHOWN && <SearchField label={t.panel.findNpc} placeholder={t.panel.findNpc} hideLabel clearLabel={t.panel.clearSearch} value={query} onChange={setQuery} />}
      {faces.npcs && found.length === 0 && <p className="text-fg-secondary">{npcs.length === 0 ? t.panel.noNpcs : t.panel.noNpc}</p>}
      {found.length > 0 && (
        <ul className="realm-surface realm-list-rule px-4">
          {found.slice(0, NPCS_SHOWN).map((face) => {
            const chosen = isChosen(placing, 'npc', face.id);
            return (
              <li key={face.id}>
                <Row kind="npc" face={face} name={face.name} line={chosen ? t.panel.chosen : face.line} icon={chosen ? 'crosshair' : undefined} word={chosen ? t.panel.cancelWord : t.panel.placeWord} label={formatMessage(t.panel.place, { name: face.name })} pressed={chosen} onClick={() => (chosen ? onPlace(null) : choose([{ kind: 'npc', id: face.id }], face.name))} />
              </li>
            );
          })}
        </ul>
      )}
      {found.length > NPCS_SHOWN && <p className="text-xs text-fg-secondary">{formatMessage(t.panel.moreNpcs, { count: found.length - NPCS_SHOWN })}</p>}
    </div>
  );
}

function Marker({ lang, choose }: Pick<PlacerProps, 'lang' | 'choose'>) {
  const t = getTranslations(lang).mapFigures;
  const [marker, setMarker] = useState('');
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const name = marker.trim();
        if (name) choose([{ kind: 'marker', name }], name);
      }}
    >
      <TextField label={t.panel.markerName} hint={t.panel.markerHint} value={marker} maxLength={MARKER_NAME_MAX} onChange={setMarker} />
      <Button type="submit" variant="ghost" icon="map-pin" disabled={marker.trim() === ''}>
        {t.panel.markerPlace}
      </Button>
    </form>
  );
}
