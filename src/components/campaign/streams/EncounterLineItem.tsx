/**
 * A line of the encounter stream (plan 20261219_plan_ui_feedback_round.md,
 * 3.3), shared by the cockpit chat and the dashboard board: a new round is a
 * divider; actions show the actor's picture, the action's symbol and the
 * target's picture before the text, and the number that matters (damage,
 * healing, a roll) as a coloured badge.
 */
import Icon, { type IconName } from '../../base/Icon';
import OrnamentRule from '../../base/OrnamentRule';
import CombatantAvatar from '../../encounters/CombatantAvatar';
import { LOG_ICONS } from '../../encounters/logSymbols';
import type { EventLine, LineSymbol } from '../../../lib/encounters/describe';
import type { Combatant } from '../../../lib/encounters/state';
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
  chase: 'footprints',
  info: 'info',
  resume: 'circle-play',
};

const iconOf = (symbol: LineSymbol): IconName => (symbol in LOG_ICONS ? LOG_ICONS[symbol as keyof typeof LOG_ICONS] : LINE_ICONS[symbol as keyof typeof LINE_ICONS]);

interface EncounterLineItemProps {
  line: EventLine;
  combatants: ReadonlyMap<string, Combatant>;
  time: Intl.DateTimeFormat;
  roundLabel: string;
}

export default function EncounterLineItem({ line, combatants, time, roundLabel }: EncounterLineItemProps) {
  const stamp = (
    <time className="shrink-0 text-2xs text-fg-faint" dateTime={line.createdAt}>
      {time.format(new Date(line.createdAt))}
    </time>
  );
  const avatar = (pid: string | undefined) => {
    const item = pid ? combatants.get(pid) : undefined;
    return item ? <CombatantAvatar combatant={item} portraits={NO_PORTRAITS} size="xs" className="shrink-0" /> : null;
  };

  if (line.kind === 'round') {
    return (
      <div className="space-y-1">
        <OrnamentRule label={formatMessage(roundLabel, { round: line.round ?? 0 })} />
        <p className="flex items-center justify-center gap-1.5 text-2xs text-fg-muted">
          {avatar(line.actor)}
          <span className="min-w-0 break-words">{line.text}</span>
        </p>
      </div>
    );
  }

  if (line.kind === 'milestone') {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-line-gold/60 bg-surface-sunken px-2.5 py-1.5 text-xs font-semibold text-gold">
        <Icon name={iconOf(line.symbol)} className="shrink-0" />
        <span className="min-w-0 flex-1 break-words">{line.text}</span>
        {stamp}
      </p>
    );
  }

  const actor = avatar(line.actor);
  const target = line.target !== line.actor ? avatar(line.target) : null;
  return (
    <div className="flex items-start gap-2 text-xs">
      <span className="flex shrink-0 items-center gap-1 pt-0.5">
        {actor}
        <span className="realm-stream-symbol" data-symbol={line.symbol}>
          <Icon name={iconOf(line.symbol)} />
        </span>
        {target}
      </span>
      <span className="min-w-0 flex-1 break-words pt-0.5 text-fg-secondary">{line.text}</span>
      {line.badge && (
        <span className="realm-stream-badge" data-tone={line.badge.tone}>
          {line.badge.value}
        </span>
      )}
      <span className="pt-1">{stamp}</span>
    </div>
  );
}
