/**
 * Pursuits in a running encounter (phase E6, house rule): DM roles start
 * one with who flees, the opening lead and the first strain round; every
 * round each combatant rolls a move (players their own characters, DM roles
 * the rest), DM roles close the round and the lead track moves. The round
 * is decided in the DM's browser, which knows the monsters' values.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import Tag from '../base/Tag';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import type { EncounterResult, MoveEvent } from '../../lib/encounters/events';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { DEFAULT_PURSUIT, exhaustedSpeed, exhaustionPenalty, HIDE_FROM_LEAD, LEAD_MAX, PURSUIT_QUARRIES, strainDc, type ChaseValues, type PursuitMove, type PursuitQuarry, type PursuitSettings } from '../../lib/encounters/pursuit';
import { closePursuitRound, pursuitSpeedBonus } from '../../lib/encounters/pursuitRound';
import { pursuitSide, type Combatant, type EncounterState, type PursuitMoveRecord } from '../../lib/encounters/state';
import { rollD20 } from '../../lib/play/dice';
import { formatMessage } from '../../lib/ui/format';

/** DM form: who flees, the lead and the first strain round */
export function PursuitStart({ dictionary, initial, busy, onStart, onCancel }: { dictionary: TranslationDictionary; initial: PursuitQuarry; busy: boolean; onStart: (settings: PursuitSettings) => void; onCancel: () => void }) {
  const t = dictionary.encounters.pursuit;
  const [settings, setSettings] = useState<PursuitSettings>({ ...DEFAULT_PURSUIT, quarry: initial });
  return (
    <section className="space-y-3 rounded-lg border border-line-gold bg-surface-sunken p-3" aria-label={t.startTitle}>
      <PursuitFields dictionary={dictionary} value={settings} onChange={setSettings} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" icon="footprints" busy={busy} onClick={() => onStart(settings)}>
          {t.start}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {dictionary.ui.cancel}
        </Button>
      </div>
    </section>
  );
}

/** The pursuit settings, shared by the start form and the encounter wizard */
export function PursuitFields({ dictionary, value, onChange }: { dictionary: TranslationDictionary; value: PursuitSettings; onChange: (value: PursuitSettings) => void }) {
  const t = dictionary.encounters.pursuit;
  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-muted">{t.houseRule}</p>
      <div className="space-y-1">
        <p className="text-xs font-semibold text-fg">{t.quarry}</p>
        <SegmentedControl label={t.quarry} value={value.quarry} options={PURSUIT_QUARRIES.map((quarry) => ({ value: quarry, label: t.quarries[quarry] }))} onChange={(quarry) => onChange({ ...value, quarry })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-fg">{t.lead}</p>
          <NumberStepper label={t.lead} decreaseLabel={t.less} increaseLabel={t.more} value={value.lead} min={1} max={LEAD_MAX - 1} onChange={(lead) => onChange({ ...value, lead })} />
          <p className="text-2xs text-fg-muted">{t.leadHint}</p>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-fg">{t.strainFrom}</p>
          <NumberStepper label={t.strainFrom} decreaseLabel={t.less} increaseLabel={t.more} value={value.strainFrom} min={2} max={10} onChange={(strainFrom) => onChange({ ...value, strainFrom })} />
          <p className="text-2xs text-fg-muted">{t.strainHint}</p>
        </div>
      </div>
    </div>
  );
}

interface PursuitPanelProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  mine: (item: Combatant) => boolean;
  /** Pursuit values of the reader's own characters, by character id */
  pcChase: ReadonlyMap<string, ChaseValues>;
  /** Exhaustion level a combatant rolls with: before the encounter plus the pursuit's */
  exhaustionOf: (item: Combatant) => number;
  busy: string | null;
  onSend: (label: string, events: OutgoingEvent[]) => Promise<boolean>;
  /** DM roles: ends the encounter, optionally with the distribution */
  onEnd?: (withLoot: boolean, result?: EncounterResult) => void;
  canDistribute: boolean;
}

export function PursuitPanel({ dictionary, state, isDm, mine, pcChase, exhaustionOf, busy, onSend, onEnd, canDistribute }: PursuitPanelProps) {
  const t = dictionary.encounters.pursuit;
  const pursuit = state.pursuit!;
  const [moves, setMoves] = useState<Record<string, PursuitMove>>({});
  const dc = strainDc(pursuit.round, pursuit.strainFrom);
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  const sideOf = (item: Combatant) => pursuitSide(state, item);
  const moving = state.combatants.filter((item) => sideOf(item) !== null);
  const moved = new Set(pursuit.moves.map((move) => move.pid));
  /** Who the reader rolls for: players their own characters, DM roles everyone else */
  const rollsFor = (item: Combatant) => (item.kind === 'pc' ? mine(item) : isDm);
  const waiting = moving.filter((item) => !moved.has(item.pid) && rollsFor(item));
  const monstersWaiting = isDm ? waiting.filter((item) => item.kind !== 'pc') : [];

  const chaseOf = (item: Combatant): ChaseValues | null => (item.characterId ? (pcChase.get(item.characterId) ?? null) : item.chase);
  const allowed = (item: Combatant): PursuitMove[] => (sideOf(item) === 'quarry' ? (pursuit.lead >= HIDE_FROM_LEAD ? ['run', 'hide', 'obstacle'] : ['run', 'obstacle']) : ['run']);
  const moveEvent = (item: Combatant, move: PursuitMove): OutgoingEvent => {
    const chase = chaseOf(item);
    // Exhaustion lowers every d20 Test by 2 per level and Speed by 5 feet
    const level = exhaustionOf(item);
    const penalty = exhaustionPenalty(level);
    const mod = (move === 'hide' ? (chase?.stealth ?? 0) : (chase?.run ?? 0)) - penalty;
    const roll = rollD20(mod);
    const event: MoveEvent = {
      t: 'move',
      pid: item.pid,
      round: pursuit.round,
      move,
      mode: 'normal',
      dice: roll.rolls,
      mod,
      ...(item.kind === 'pc' && sideOf(item) === 'pursuer' && chase ? { perception: chase.perception } : {}),
      ...(item.kind === 'pc' && chase ? { speed: exhaustedSpeed(chase.speed, level) } : {}),
      ...(dc !== null ? { con: { dice: rollD20(0).rolls, mod: (chase?.conSave ?? 0) - penalty } } : {}),
    };
    return { scope: 'all', event };
  };
  const chosen = (item: Combatant): PursuitMove => {
    const pick = moves[item.pid];
    return pick && allowed(item).includes(pick) ? pick : 'run';
  };

  const close = () => {
    const result = closePursuitRound(state);
    if (!result) return;
    void onSend('chaseround', [{ scope: 'all', event: { t: 'chaseround', round: pursuit.round, lead: result.lead, ...(result.hidden ? { hidden: true as const } : {}) } }]);
  };

  const moveLine = (move: PursuitMoveRecord) => {
    const parts = [formatMessage(t.moveLine, { name: nameOf(move.pid), move: t.moves[move.move], total: move.total })];
    // DM roles know every Speed: the bonus of a run
    const bonus = isDm && move.move === 'run' ? pursuitSpeedBonus(state, move.pid) : 0;
    if (bonus > 0) parts.push(formatMessage(t.speedBonus, { bonus }));
    if (move.strain) parts.push(formatMessage(move.strain.failed ? t.strainFailed : t.strainMade, { total: move.strain.total, dc: move.strain.dc }));
    return parts.join(' · ');
  };

  /** How the encounter ends after the pursuit: players who escaped lost the fight */
  const resultAfter: EncounterResult | undefined = pursuit.outcome === 'escaped' && pursuit.quarry === 'players' ? 'defeat' : undefined;

  return (
    <section className="space-y-3 rounded-lg border border-line-gold bg-surface-sunken p-3" aria-labelledby="pursuit-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="pursuit-title" className="flex items-center gap-2 font-serif text-lg font-semibold text-heading">
          <Icon name="footprints" className="text-gold" />
          {t.title}
          <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
        </h3>
        <p className="text-2xs text-fg-muted">
          {t.quarries[pursuit.quarry]} · {formatMessage(t.round, { round: pursuit.round })} · {dc !== null ? formatMessage(t.strainNow, { dc }) : formatMessage(t.strainLater, { round: pursuit.strainFrom })}
        </p>
      </div>

      {/* The lead track: 0 caught, 6 escaped */}
      <div className="space-y-1">
        <ol className="grid grid-cols-7 gap-1" aria-label={formatMessage(t.leadValue, { lead: pursuit.lead, max: LEAD_MAX })}>
          {Array.from({ length: LEAD_MAX + 1 }, (_, step) => (
            <li
              key={step}
              aria-current={step === pursuit.lead ? 'step' : undefined}
              className={`rounded border py-1 text-center font-mono text-sm ${step === pursuit.lead ? 'border-line-accent bg-surface-hover font-bold text-accent' : 'border-line-subtle bg-surface text-fg-muted'}`}
            >
              {step}
            </li>
          ))}
        </ol>
        <p className="flex justify-between text-2xs text-fg-muted">
          <span>{t.caughtEnd}</span>
          <span>{t.escapedEnd}</span>
        </p>
      </div>

      {pursuit.obstacle !== null && !pursuit.outcome && <p className="text-xs text-fg-secondary">{formatMessage(t.obstacleActive, { dc: pursuit.obstacle })}</p>}

      {pursuit.outcome ? (
        <Alert tone={(pursuit.outcome === 'escaped') === (pursuit.quarry === 'players') ? 'success' : 'warning'}>
          <span className="block font-semibold">{t.outcomes[pursuit.quarry][pursuit.outcome]}</span>
          {isDm && (
            <span className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon="swords" disabled={busy !== null} onClick={() => void onSend('chaseoff', [{ scope: 'all', event: { t: 'chaseoff' } }])}>
                {t.backToFight}
              </Button>
              {onEnd && canDistribute && (
                <Button size="sm" variant="secondary" icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => onEnd(true, resultAfter)}>
                  {resultAfter === 'defeat' ? dictionary.encounters.run.decided.endDefeatDistribute : dictionary.encounters.run.endLoot}
                </Button>
              )}
              {onEnd && (
                <Button size="sm" variant="ghost" icon="flag" busy={busy === 'end'} disabled={busy !== null} onClick={() => onEnd(false, resultAfter)}>
                  {dictionary.encounters.run.end}
                </Button>
              )}
            </span>
          )}
        </Alert>
      ) : (
        <>
          {waiting.length > 0 && (
            <ul className="space-y-2" aria-label={t.yourMoves}>
              {waiting.map((item) => (
                <li key={item.pid} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-32 flex-1 text-sm font-semibold text-fg">
                    {item.name}
                    <span className="ml-2 text-2xs font-normal text-fg-muted">
                      {t.sides[sideOf(item)!]}
                      {exhaustionOf(item) > 0 && ` · ${formatMessage(t.exhausted, { level: exhaustionOf(item), penalty: exhaustionPenalty(exhaustionOf(item)) })}`}
                    </span>
                  </span>
                  {allowed(item).length > 1 && (
                    <SegmentedControl label={formatMessage(t.moveFor, { name: item.name })} value={chosen(item)} options={allowed(item).map((move) => ({ value: move, label: t.moves[move] }))} onChange={(move) => setMoves((current) => ({ ...current, [item.pid]: move }))} />
                  )}
                  <Button size="sm" variant={item.kind === 'pc' && !isDm ? 'primary' : 'secondary'} icon="dices" busy={busy === `move:${item.pid}`} disabled={busy !== null} onClick={() => void onSend(`move:${item.pid}`, [moveEvent(item, chosen(item))])}>
                    {t.roll}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {waiting.length > 0 && <p className="text-2xs text-fg-muted">{t.movesHint}</p>}

          {pursuit.moves.length > 0 && (
            <ul className="space-y-0.5 text-xs text-fg-secondary" aria-label={t.thisRound}>
              {pursuit.moves.map((move) => (
                <li key={move.seq}>{moveLine(move)}</li>
              ))}
            </ul>
          )}

          {isDm && (
            <div className="flex flex-wrap items-center gap-2">
              {monstersWaiting.length > 1 && (
                <Button size="sm" variant="secondary" icon="dices" busy={busy === 'moves'} disabled={busy !== null} onClick={() => void onSend('moves', monstersWaiting.map((item) => moveEvent(item, chosen(item))))}>
                  {formatMessage(t.rollAll, { count: monstersWaiting.length })}
                </Button>
              )}
              <Button size="sm" variant="primary" icon="chevron-right" busy={busy === 'chaseround'} disabled={busy !== null || pursuit.moves.length === 0} onClick={close}>
                {t.closeRound}
              </Button>
              <span className="text-2xs text-fg-muted">{formatMessage(t.movedCount, { moved: pursuit.moves.length, total: moving.length })}</span>
            </div>
          )}
        </>
      )}

      {pursuit.last.length > 0 && (
        <details className="text-xs text-fg-muted">
          <summary className="cursor-pointer">{formatMessage(t.lastRound, { from: pursuit.history[pursuit.history.length - 2] ?? pursuit.lead, to: pursuit.history[pursuit.history.length - 1] ?? pursuit.lead })}</summary>
          <ul className="mt-1 space-y-0.5">
            {pursuit.last.map((move) => (
              <li key={move.seq}>{moveLine(move)}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
