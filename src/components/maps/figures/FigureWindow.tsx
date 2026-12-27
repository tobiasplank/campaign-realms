/** The window at a figure (plan 20261227_plan_map_figures.md, section 3): who it is and, for DM roles, what can be done with it */
import { useEffect, useRef } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { SIZES, type Size } from '../../../lib/srd/vocabulary';
import { calledIn } from '../../../lib/maps/figures/token';
import type { Fighter } from '../../../lib/maps/figures/fight';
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
      {turn && <p className="font-semibold text-accent">{turn}</p>}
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
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus({ preventScroll: true }), [token.key]);
  const { kind, card, fighter, own, kept, unseen } = token;
  const name = calledIn(t, token);
  return (
    <div ref={root} className="realm-map-window realm-figure-window" role="group" aria-label={name} tabIndex={-1} data-map-panel="">
      <div className="flex items-start gap-3">
        <span className="realm-figure-window__face">
          <FigureFace kind={kind} face={card} image={fighter?.image} hidden={fighter?.hidden && !fighter.image} />
        </span>
        <div className="min-w-0 flex-1 self-center">
          <h3 className="font-serif text-lg font-bold break-words text-heading">{name}</h3>
          <p className="text-sm text-fg-secondary">
            {own ? t.who.own : kind === 'fighter' && fighter ? (fighter.sideless ? t.unknown : t.fight.camps[fighter.camp]) : t.who[kind]}
            {card?.line ? ` · ${card.line}` : ''}
          </p>
        </div>
        <Button variant="ghost" size="sm" icon="close" aria-label={t.close} title={t.close} onClick={onClose} />
      </div>
      {fighter && <InFight lang={lang} fighter={fighter} />}
      {dm && (kept || unseen) && (
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          <Icon name={kept ? 'eye-off' : 'fog'} className="shrink-0" />
          {kept ? t.kept : t.inFog}
        </p>
      )}
      {dm && <SelectField label={t.window.size} value={token.size} onChange={dm.onSize} options={SIZES.map((size) => ({ value: size, label: t.sizes[size] }))} />}
      {(dm || card?.href) && (
        <div className="flex flex-wrap gap-2">
          {card?.href && (dm || own || kind === 'npc') && (
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={card.href}>
              <Icon name="scroll-text" />
              {kind === 'npc' ? t.window.npc : t.window.sheet}
            </a>
          )}
          {dm && (
            <>
              <Button size="sm" icon={kept ? 'eye' : 'eye-off'} onClick={() => dm.onKeep(!kept)}>
                {kept ? t.window.show : t.window.keep}
              </Button>
              <Button size="sm" icon="trash" tone="danger-hover" onClick={dm.onDrop}>
                {t.window.drop}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
