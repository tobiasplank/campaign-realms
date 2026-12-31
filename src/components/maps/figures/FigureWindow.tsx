/** The window at a figure (plan 20261227_plan_map_figures.md, section 3): who it is and, for DM roles, what can be done with it */
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { SIZES, type Size } from '../../../lib/srd/vocabulary';
import { calledIn } from '../../../lib/maps/figures/token';
import type { Fighter } from '../../../lib/maps/figures/fight';
import { MapPanel, MapRow } from '../MapPage';
import FigureFace from './FigureFace';
import { healthText, stateTexts, turnText } from './fighterTexts';
import { mapIcon } from '../../../lib/icons/maps';
import Tag from '../../base/Tag';
import type { FigureToken } from './FigureLayer';

interface FigureWindowProps {
  lang: Locale;
  token: FigureToken;
  /** Missing for players */
  dm?: { onSize: (size: Size) => void; onKeep: (keep: boolean) => void; onDrop: () => void };
  onClose: () => void;
}

/** Turn, hit points and conditions, as far as the reader knows them in the fight */
function InFight({ lang, fighter }: { lang: Locale; fighter: Fighter }) {
  const { fight: t } = getTranslations(lang).mapFigures;
  const { ring, health, down, masked } = fighter;
  const [turn, value, states] = [turnText(lang, fighter), healthText(lang, fighter), stateTexts(lang, fighter)];
  const parts = ring && 'parts' in ring ? ring.parts : null;
  return (
    <div className="space-y-2 text-sm">
      {turn && <p className="font-semibold text-fg">{turn}</p>}
      {value && (
        <p className="flex justify-between gap-3">
          <span className="text-fg-secondary">{health && parts !== null ? t.state : t.hitPoints}</span>
          <strong className="text-fg">{value}</strong>
        </p>
      )}
      {ring && !down && (
        <div className="realm-figure-health" data-camp={fighter.camp} data-parts={parts === null ? undefined : ''} aria-hidden="true">
          {parts === null ? <span style={{ width: `${'hp' in ring ? Math.min(100, (100 * Math.max(0, ring.hp)) / Math.max(1, ring.hpMax)) : 0}%` }} /> : [0, 1, 2, 3].map((part) => <span key={part} data-lost={part >= parts || undefined} />)}
        </div>
      )}
      {states.length > 0 && (
        <p className="flex flex-wrap gap-1.5">
          {states.map((state) => (
            <Tag key={state} variant="warning">
              {state}
            </Tag>
          ))}
        </p>
      )}
      {masked && (
        <p className="flex items-center gap-2 text-fg-secondary">
          <Icon name={mapIcon('mask')} className="shrink-0" />
          {t.hidden}
        </p>
      )}
    </div>
  );
}

export default function FigureWindow({ lang, token, dm, onClose }: FigureWindowProps) {
  const t = getTranslations(lang).mapFigures;
  const { kind, card, fighter, own, kept, unseen } = token;
  const name = calledIn(t, token);
  const sheet = card?.href && (dm || own || kind === 'npc') ? card.href : null;
  return (
    <MapPanel title={name} closeLabel={t.close} onClose={onClose} id={token.key}>
      <div className="flex items-center gap-4">
        <span className="realm-figure-window__face">
          <FigureFace kind={kind} face={card} fighter={fighter} />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-fg">
            {own ? t.who.own : kind === 'fighter' && fighter ? (fighter.sideless ? t.unknown : t.fight.camps[fighter.camp]) : t.who[kind]}
            {card?.line ? ` · ${card.line}` : ''}
          </p>
          {fighter && <InFight lang={lang} fighter={fighter} />}
        </div>
      </div>
      {dm && unseen && !kept && (
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          <Icon name="fog" className="shrink-0" />
          {t.inFog}
        </p>
      )}
      {dm && <SelectField label={t.window.size} value={token.size} onChange={dm.onSize} options={SIZES.map((size) => ({ value: size, label: t.sizes[size] }))} />}
      {(dm || sheet) && (
        <div className="realm-surface realm-list-rule px-4">
          {dm && <MapRow icon={kept ? 'eye' : 'eye-off'} title={kept ? t.window.show : t.window.keep} line={kept ? t.window.showHint : t.window.keepHint} onClick={() => dm.onKeep(!kept)} />}
          {sheet && <MapRow icon="scroll-text" title={kind === 'npc' ? t.window.npc : t.window.sheet} href={sheet} />}
        </div>
      )}
      {dm && (
        <Button variant="danger" className="justify-self-start" onClick={dm.onDrop}>
          {t.window.drop}
        </Button>
      )}
    </MapPanel>
  );
}
