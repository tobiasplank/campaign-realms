/**
 * A line of the encounter stream (plan 20261219_plan_ui_feedback_round.md,
 * 3.3; redesign, stage 5) in the column "At the table": a new round is a
 * divider; actions show the actor's picture or the action's symbol before the
 * text, and the number that matters (damage, healing, a roll) large beside it.
 */
import Icon, { type IconName } from '../../base/Icon';
import OrnamentRule from '../../base/OrnamentRule';
import CombatantAvatar from '../../encounters/CombatantAvatar';
import { LOG_ICONS } from '../../encounters/logSymbols';
import type { EventLine, LineSymbol } from '../../../lib/encounters/describe';
import type { Combatant } from '../../../lib/encounters/state';
import PortraitImage from '../../character/PortraitImage';
import type { OverviewFace } from '../../../lib/campaign/overviewPeople';
import type { CharacterPicture } from '../../encounters/useCharacterPortraits';
import { formatMessage } from '../../../lib/ui/format';
import '../../../styles/campaign.css';

const NO_PORTRAITS: ReadonlyMap<string, CharacterPicture> = new Map();

const LINE_ICONS: Record<Exclude<LineSymbol, keyof typeof LOG_ICONS>, IconName> = {
  start: 'flag',
  end: 'flag',
  join: 'user-plus',
  leave: 'log-out',
  initiative: 'list-ordered',
  turn: 'hourglass',
  damage: 'swords',
  concentration: 'brain',
  death: 'skull',
  info: 'info',
  resume: 'circle-play',
};

const iconOf = (symbol: LineSymbol): IconName => (symbol in LOG_ICONS ? LOG_ICONS[symbol as keyof typeof LOG_ICONS] : LINE_ICONS[symbol as keyof typeof LINE_ICONS]);

interface EncounterLineItemProps {
  line: EventLine;
  combatants: ReadonlyMap<string, Combatant>;
  time: Intl.DateTimeFormat;
  roundLabel: string;
  faces: readonly OverviewFace[];
}

export default function EncounterLineItem({ line, combatants, time, roundLabel, faces }: EncounterLineItemProps) {
  const stamp = <time dateTime={line.createdAt}>{time.format(new Date(line.createdAt))}</time>;
  const actor = line.actor ? combatants.get(line.actor) : undefined;
  const face = actor?.characterId ? faces.find(({ id }) => id === actor.characterId) : undefined;

  if (line.kind === 'round') {
    return (
      <div>
        <OrnamentRule label={formatMessage(roundLabel, { round: line.round ?? 0 })} />
        <p className="realm-line__turn">{line.text}</p>
      </div>
    );
  }

  return (
    <div className="realm-line" data-kind={line.kind}>
      {face ? (
        <PortraitImage portrait={face.portrait} art={face.art} alt="" className="realm-line__face" />
      ) : (
        <span className="realm-line__symbol">{actor ? <CombatantAvatar combatant={actor} portraits={NO_PORTRAITS} size="sm" /> : <Icon name={iconOf(line.symbol)} size="1.375rem" />}</span>
      )}
      <p className="realm-line__text">
        {line.text} {stamp}
      </p>
      {line.badge && (
        <span className="realm-line__result" data-tone={line.badge.tone}>
          {line.badge.value}
        </span>
      )}
    </div>
  );
}
