/**
 * The end of a pursuit's round (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): DM roles say who is out of sight and suggest how to roll,
 * see each roll against the best passive Perception, and open the next
 * round. Players see who tries to escape. Rolls as suggested are compared by
 * themselves (useFightAutomation.ts).
 */
import { useState, type ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { drawnFor, secretRoll } from '../../lib/encounters/complications';
import { comparisons, slipDeviates, slipMod, slipResult, slipRolls, slipSettles, suggestSight, watchersOf } from '../../lib/encounters/escape';
import { SIGHT_REASONS, type AttackMode, type SightEntry, type SightReason } from '../../lib/encounters/events';
import { escapeCandidates } from '../../lib/encounters/pursuitState';
import type { SlipTry } from '../../lib/encounters/state';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { trackFigures, type TrackFigure } from '../../lib/encounters/trackView';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import PursuitComplication from './PursuitComplication';
import '../../styles/fight.css';

const MODES: readonly AttackMode[] = ['normal', 'advantage', 'disadvantage'];
/** Distances named, the closest first */
const NAMED = 2;
/** Milliseconds after which the DM role may do a comparison by hand that should have come by itself */
const BY_HAND_MS = 4000;

interface Choice {
  hidden: boolean;
  mode: AttackMode;
  reason?: SightReason;
}

interface PursuitClosingProps {
  fight: Fight;
  /** Room to show who is out of sight and what comes next beside each other */
  wide: boolean;
  aside: ReactNode;
}

export default function PursuitClosing({ fight, wide, aside }: PursuitClosingProps) {
  const { dictionary, lang, state, isDm, busy, bodyOf, portraits, nameOf, say, send, advance, hasDmKey } = fight;
  const t = dictionary.chase.closing;
  const [chosen, setChosen] = useState<ReadonlyMap<string, Choice>>(new Map());
  const comparing = isDm && comparisons(state, bodyOf).length > 0;
  const byHand = useDelayedFlag(comparing, BY_HAND_MS);
  /** Who escapes is settled, what gets in the way comes next */
  const [settled, setSettled] = useState(false);
  const closing = state.track?.closing;
  const rollByHand = useDelayedFlag(isDm && hasDmKey && closing?.hidden === true && closing.die === undefined, BY_HAND_MS);
  if (!closing) return null;
  const { round, tries, die } = closing;
  /** Something could get in the way of the next round: the last question of the closing step */
  const draws = die !== undefined && (closing.hidden === true || drawnFor(state, die) !== null);
  /** The die is being rolled in secret */
  const rolling = closing.hidden === true && die === undefined;
  const noSight = tries.length === 0 && escapeCandidates(state).length === 0;

  const columns = (main: ReactNode, beside?: ReactNode) => (
    <div className="realm-chase-columns" data-three={beside ? true : undefined}>
      {beside}
      {main}
      <div>{aside}</div>
    </div>
  );
  if (!isDm)
    return columns(
      <section aria-labelledby="pursuit-closing">
        <h3 id="pursuit-closing" className="realm-fight-heading">
          {noSight ? dictionary.chase.scene.step : t.step}
        </h3>
        <div className="space-y-1 text-sm text-fg-secondary" role="status">
          {tries.length === 0 ? <p>{noSight ? dictionary.chase.scene.waits : t.dmDecides}</p> : tries.map((entry) => <p key={entry.pid}>{say(t.players[entry.outcome], { name: entry.pid }, { total: entry.slip?.total ?? 0 })}</p>)}
        </div>
      </section>,
    );

  if (rolling && (settled || noSight))
    return columns(
      <section aria-labelledby="pursuit-closing">
        <h3 id="pursuit-closing" className="realm-fight-heading">
          {dictionary.chase.scene.step}
        </h3>
        <p className="text-sm text-fg-secondary" role="status">
          {!hasDmKey ? dictionary.chase.scene.rollsElsewhere : rollByHand ? dictionary.chase.scene.rollStuck : dictionary.chase.scene.rolling}
        </p>
        <div className="realm-chase-actions">
          {rollByHand && (
            <Button variant="primary" icon="dices" disabled={busy !== null} onClick={() => void send('tabledie', [{ scope: 'gm', event: secretRoll(round) }])}>
              {dictionary.chase.scene.rollSecret}
            </Button>
          )}
          <Button disabled={busy !== null} onClick={advance}>
            {dictionary.chase.scene.none}
          </Button>
        </div>
      </section>,
    );
  if (draws && (settled || noSight)) return columns(<PursuitComplication fight={fight} die={die} />);
  /** What comes next already stands beside it and opens the round itself */
  const beside = wide && draws ? <PursuitComplication fight={fight} die={die} waits={comparing} /> : null;

  const names = (list: readonly string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(list);
  const tryOf = (pid: string) => tries.find((entry) => entry.pid === pid);
  const candidates = new Set(escapeCandidates(state));
  /** Equal creatures decide and roll as one */
  const open = trackFigures(state).filter((figure) => figure.role === 'quarry' && figure.members.every((item) => candidates.has(item.pid) && !tryOf(item.pid)));
  /** What stood in the way of this round took the sight */
  const veiled = state.track?.complication?.round === round && state.track.complication.entry?.veil === true;
  const keyOf = (figure: TrackFigure) => figure.members[0].pid;
  const choiceOf = (figure: TrackFigure): Choice => chosen.get(keyOf(figure)) ?? { hidden: veiled, ...suggestSight(figure.members) };
  const change = (figure: TrackFigure, next: Partial<Choice>) => setChosen((all) => new Map(all).set(keyOf(figure), { ...choiceOf(figure), ...next }));
  const trying = open.filter((figure) => choiceOf(figure).hidden);
  const waits = tries.some((entry) => entry.outcome === 'open' || entry.outcome === 'rolled');

  /** Rolls of a group for the DM role's own creatures, or for a player who is away */
  const slip = (pids: readonly string[], mode: AttackMode): OutgoingEvent => {
    const members = state.combatants.filter((item) => pids.includes(item.pid)).map((item) => ({ pid: item.pid, mod: slipMod(state, item, bodyOf) }));
    return { scope: 'all', event: { t: 'slip', round, rolls: slipRolls(members, mode) } };
  };
  const ask = () => {
    const quarry = trying.flatMap((figure): SightEntry[] => {
      const { mode, reason } = choiceOf(figure);
      return figure.members.map((item) => ({ pid: item.pid, mode, ...(reason ? { reason } : {}) }));
    });
    const own = trying.filter((figure) => figure.members[0].kind !== 'pc');
    void send('sight', [{ scope: 'all', event: { t: 'sight', round, quarry } }, ...own.map((figure) => slip(figure.members.map((item) => item.pid), choiceOf(figure).mode))]);
  };
  const askAgain = (entry: SlipTry) => {
    const item = state.combatants.find((other) => other.pid === entry.pid);
    const again: SightEntry = { pid: entry.pid, mode: entry.mode, ...(entry.reason ? { reason: entry.reason } : {}) };
    void send(`sight:${entry.pid}`, [{ scope: 'all', event: { t: 'sight', round, quarry: [again] } }, ...(item?.kind === 'pc' ? [] : [slip([entry.pid], entry.mode)])]);
  };

  const against = (pid: string) => {
    const watchers = watchersOf(state, pid, bodyOf);
    const value = watchers[0]?.perception ?? 0;
    return { value, text: formatMessage(t.against, { value, names: names(watchers.filter((watcher) => watcher.perception === value).map((watcher) => watcher.item.name)) }) };
  };
  /** The closest pursuers, those side by side together */
  const ahead = (pid: string) => {
    const byFeet = new Map<number, string[]>();
    for (const { feet, item } of watchersOf(state, pid, bodyOf)) byFeet.set(feet, [...(byFeet.get(feet) ?? []), item.name]);
    return [...byFeet]
      .sort(([a], [b]) => a - b)
      .slice(0, NAMED)
      .map(([feet, beside]) => formatMessage(t.ahead, { distance: formatMeasure(feet, 'foot', lang), name: names(beside) }))
      .join(', ');
  };

  const result = (entry: SlipTry) => {
    const { value, text } = against(entry.pid);
    const name = nameOf(entry.pid);
    const total = entry.slip?.total ?? 0;
    const again = (
      <Button icon="rotate-ccw" disabled={busy !== null} onClick={() => askAgain(entry)}>
        {t.again}
      </Button>
    );
    switch (entry.outcome) {
      case 'open':
        return (
          <>
            <p>{formatMessage(t.waits, { name })}</p>
            <p className="text-fg-secondary">{text}</p>
            <Button icon="dices" disabled={busy !== null} onClick={() => void send(`slip:${entry.pid}`, [slip([entry.pid], entry.mode)])}>
              {formatMessage(t.rollFor, { name })}
            </Button>
          </>
        );
      case 'rolled':
        // As suggested and every value known: the comparison is on its way
        if (slipSettles(state, entry, bodyOf) && !byHand) return <p>{say(t.players.rolled, { name: entry.pid }, { total })}</p>;
        return (
          <>
            <p className="text-warning">{slipDeviates(entry) && entry.slip ? formatMessage(t.deviates[entry.slip.mode], { total, mode: t.modes[entry.mode] }) : formatMessage(slipSettles(state, entry, bodyOf) ? t.stuck : t.check, { total })}</p>
            <p className="text-fg-secondary">{text}</p>
            <div className="flex flex-wrap gap-x-5">
              <Button icon="check" disabled={busy !== null} onClick={() => entry.slip && void send(`slipped:${entry.pid}`, [{ scope: 'all', event: { t: 'slipped', round, results: [{ pid: entry.pid, roll: entry.slip.seq, escaped: slipResult(state, entry, bodyOf) === true }] } }])}>
                {t.accept}
              </Button>
              {again}
            </div>
          </>
        );
      case 'escaped':
      case 'seen':
        return (
          <>
            <p className={entry.outcome === 'escaped' ? 'text-gold' : undefined}>{formatMessage(entry.outcome === 'escaped' ? t.escaped : t.spotted, { total, value })}</p>
            {again}
          </>
        );
    }
  };

  const soleName = trying.length === 1 ? trying[0].members[0].name : null;
  const next = (primary: boolean) => (
    <Button variant={primary ? 'primary' : undefined} busy={busy === 'turn'} disabled={busy !== null || comparing} onClick={draws || rolling ? () => setSettled(true) : advance}>
      {tries.length === 0 && !primary ? t.noTry : draws || rolling ? dictionary.chase.scene.next : t.nextRound}
    </Button>
  );
  return columns(
    <section aria-labelledby="pursuit-closing">
      <h3 id="pursuit-closing" className="realm-fight-heading">
        {open.length > 0 ? t.title : dictionary.chase.slip.open}
      </h3>
      <ul className="realm-surface realm-list-rule">
        {open.map((figure) => {
          const [item] = figure.members;
          const { hidden, mode, reason } = choiceOf(figure);
          const name = figure.members.length > 1 ? names(figure.members.map((member) => member.name)) : item.name;
          return (
            <li key={item.pid} className="flex items-start gap-3 px-3 py-3">
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
              <div className="min-w-0 flex-1 space-y-2.5">
                <p>
                  <span className="realm-picture-rows__name">{name}</span>
                  <span className="realm-picture-rows__detail">{ahead(item.pid)}</span>
                </p>
                <SegmentedControl
                  label={formatMessage(t.sight, { name })}
                  value={hidden ? 'hidden' : 'seen'}
                  options={[
                    { value: 'seen', label: t.seen },
                    { value: 'hidden', label: t.hidden },
                  ]}
                  onChange={(value) => change(figure, { hidden: value === 'hidden' })}
                />
                {hidden && (
                  <>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <SegmentedControl label={formatMessage(t.mode, { name })} value={mode} options={MODES.map((value) => ({ value, label: t.modes[value] }))} onChange={(value) => change(figure, { mode: value, reason: undefined })} />
                      {item.kind === 'pc' && <span className="text-2xs text-fg-secondary">{formatMessage(t.suggest, { name })}</span>}
                    </div>
                    {mode !== 'normal' && (
                      <SelectField
                        className="max-w-64"
                        label={t.reason}
                        value={reason ?? ''}
                        options={[{ value: '', label: t.noReason }, ...SIGHT_REASONS[mode].map((value) => ({ value, label: t.reasons[value] }))]}
                        onChange={(value) => change(figure, { reason: value === '' ? undefined : value })}
                      />
                    )}
                    <p className="text-2xs text-fg-secondary">{against(item.pid).text}</p>
                  </>
                )}
              </div>
            </li>
          );
        })}
        {tries.map((entry) => {
          const item = state.combatants.find((other) => other.pid === entry.pid);
          if (!item) return null;
          return (
            <li key={entry.pid} className="flex items-start gap-3 px-3 py-3">
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
              <div className="min-w-0 flex-1 space-y-2 text-sm text-fg-secondary" aria-live="polite">
                <p className="realm-picture-rows__name">{item.name}</p>
                {result(entry)}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="realm-chase-actions">
        {trying.length > 0 && (
          <Button variant={beside ? undefined : 'primary'} icon="dices" busy={busy === 'sight'} disabled={busy !== null} onClick={ask}>
            {soleName === null ? t.letRollAll : formatMessage(trying[0].members[0].kind === 'pc' ? t.letRoll : t.rollFor, { name: trying[0].members.length > 1 ? names(trying[0].members.map((item) => item.name)) : soleName })}
          </Button>
        )}
        {!beside && next(trying.length === 0 && !waits)}
      </div>
    </section>,
    beside,
  );
}
