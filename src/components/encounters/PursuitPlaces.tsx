/**
 * DM roles change a running pursuit by hand (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): places on the track after a spell, who has escaped or is
 * caught, who changes sides, and who joins. Everything goes out at once.
 */
import { useState, type ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import type { OutgoingEvent } from '../../lib/encounters/client';
import type { PlaceEntry, RunnerEntry } from '../../lib/encounters/events';
import { runnerBody, sidesAfter } from '../../lib/encounters/pursuitSetup';
import { loadSheetExhaustion } from '../../lib/encounters/sheetExhaustion';
import type { Combatant } from '../../lib/encounters/state';
import { roleOn, type TrackRole } from '../../lib/encounters/trackView';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Alert from '../base/Alert';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import NumberStepper from '../base/NumberStepper';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import '../../styles/fight.css';

const ROWS = 'realm-surface realm-list-rule realm-picture-rows realm-count-rows';
/** Feet a press moves someone, and the room behind the last one */
const STEP = 5;
const ROOM = 60;
const FURTHEST = 1000;
/** How far ahead of the first quarry someone at the side of the way stands at first */
const AHEAD = 30;

type Change = Omit<PlaceEntry, 'pid'>;

export default function PursuitPlaces({ fight, onAdd, onClose }: { fight: Fight; onAdd: () => void; onClose: () => void }) {
  const { dictionary, lang, state, portraits, busy, send, pcChase, pursuitRules, campaignId, keys, nameOf } = fight;
  const t = dictionary.chase.places;
  const [changes, setChanges] = useState<ReadonlyMap<string, Change>>(new Map());
  /** Who comes onto the track, with its part (null: stands at the side of the way), and who takes one up from there */
  const [joining, setJoining] = useState<ReadonlyMap<string, { role: TrackRole | null; at: number }>>(new Map());
  const [saving, setSaving] = useState(false);
  const { track } = state;
  const [base] = useState(() => Math.min(0, ...(track?.runners ?? []).map((runner) => runner.position)) - ROOM);
  if (!track) return null;

  const feet = (value: number) => formatMeasure(value, 'foot', lang);
  const change = (pid: string, next: Change) => setChanges((all) => new Map(all).set(pid, { ...all.get(pid), ...next }));
  const roleNow = (pid: string): TrackRole | null => joining.get(pid)?.role ?? changes.get(pid)?.role ?? roleOn(state, pid);
  const placeNow = (pid: string) => changes.get(pid)?.at ?? track.runners.find((runner) => runner.pid === pid)?.position ?? joining.get(pid)?.at ?? 0;
  const fateNow = (pid: string) => {
    const chosen = changes.get(pid)?.fate;
    return chosen === 'running' ? null : (chosen ?? track.runners.find((runner) => runner.pid === pid)?.fate ?? null);
  };
  const active = track.runners.filter((runner) => fateNow(runner.pid) === null).map((runner) => runner.pid);
  const others = (pid: string) => {
    const role = roleNow(pid);
    return active
      .filter((other) => other !== pid && roleNow(other) !== role && (role === null ? roleNow(other) === 'quarry' : roleNow(other) !== null))
      .map((other) => ({ pid: other, feet: Math.abs(placeNow(other) - placeNow(pid)) }))
      .sort((a, b) => a.feet - b.feet);
  };
  const standing = (pid: string): string => {
    const fate = fateNow(pid);
    if (fate) return t.changed[fate];
    const role = roleNow(pid);
    const closest = others(pid)[0];
    if (role === null) return closest ? formatMessage(placeNow(pid) >= placeNow(closest.pid) ? t.waysideAhead : t.waysideBehind, { distance: feet(closest.feet), name: nameOf(closest.pid) }) : t.wayside;
    if (!closest) return role === 'quarry' ? t.flees : t.pursues;
    return formatMessage(role === 'quarry' ? t.fleesFrom : t.pursuesTo, { distance: feet(closest.feet), name: nameOf(closest.pid) });
  };
  const onTrack = track.runners
    .flatMap((runner) => state.combatants.find((item) => item.pid === runner.pid) ?? [])
    .sort((a, b) => placeNow(b.pid) - placeNow(a.pid) || a.joined - b.joined);
  const off = state.combatants.filter((item) => !track.runners.some((runner) => runner.pid === item.pid));

  const menu = (item: Combatant): ActionMenuItem[] => {
    const role = roleNow(item.pid);
    const fate = fateNow(item.pid);
    return [
      ...(fate !== null ? [{ id: 'running', label: t.running, icon: 'footprints' as const, onSelect: () => change(item.pid, { fate: 'running' }) }] : []),
      ...(fate === null && role === 'quarry'
        ? [
            { id: 'escaped', label: t.escaped, icon: 'check-circle' as const, onSelect: () => change(item.pid, { fate: 'escaped' }) },
            { id: 'caught', label: t.caught, icon: 'lock' as const, onSelect: () => change(item.pid, { fate: 'caught' }) },
          ]
        : []),
      // From the side of the way it joins like someone new, where it stands
      ...(fate === null && roleOn(state, item.pid) === null
        ? (['quarry', 'pursuer'] as const).map((part) => ({ id: part, label: part === 'quarry' ? t.toQuarry : t.toPursuer, icon: 'footprints' as const, selected: role === part, onSelect: () => join(item.pid, part) }))
        : []),
      ...(fate === null && roleOn(state, item.pid) !== null ? [{ id: 'role', label: role === 'quarry' ? t.toPursuer : t.toQuarry, icon: 'footprints' as const, onSelect: () => change(item.pid, { role: role === 'quarry' ? 'pursuer' : 'quarry' }) }] : []),
      ...(fate !== 'gone' ? [{ id: 'gone', label: t.remove, icon: 'close' as const, tone: 'danger' as const, separated: true, onSelect: () => change(item.pid, { fate: 'gone' }) }] : []),
    ];
  };
  const join = (pid: string, role: TrackRole | null) => {
    if (role === null) {
      // Where the quarry comes past next
      const quarries = active.filter((other) => roleNow(other) === 'quarry').map(placeNow);
      setJoining((all) => new Map(all).set(pid, { role, at: Math.max(0, ...quarries) + AHEAD }));
      return;
    }
    // Beside the last of its side, or at the end of the track
    const side = active.filter((other) => roleNow(other) === role).map(placeNow);
    setJoining((all) => new Map(all).set(pid, { role, at: side.length > 0 ? Math.min(...side) : Math.min(0, ...active.map(placeNow)) }));
  };

  // Whoever joins needs both sides on the track: the pursuit as it stands after the changes above
  const [pursuit] = track.pursuits;
  const sides = sidesAfter(state, changes, joining);
  const missing = joining.size === 0 ? null : sides.quarry.length === 0 ? t.needQuarry : sides.pursuers.length === 0 ? t.needPursuer : null;

  const apply = async () => {
    setSaving(true);
    try {
      const events: OutgoingEvent[] = [];
      if (changes.size > 0) events.push({ scope: 'all', event: { t: 'place', places: [...changes].map(([pid, entry]) => ({ pid, ...entry })) } });
      if (joining.size > 0 && pursuit) {
        const items = state.combatants.filter((item) => joining.has(item.pid));
        const levels = await loadSheetExhaustion(campaignId, keys, items.flatMap((item) => item.characterId ?? [])).catch((err: unknown) => {
          console.error('[encounters] Reading the Exhaustion failed:', err instanceof Error ? err.name : 'unknown');
          return new Map<string, number>();
        });
        const runners = items.map((item): RunnerEntry => {
          const body = item.characterId ? runnerBody(item, pcChase.get(item.characterId), pursuitRules, levels.get(item.characterId) ?? 0) : runnerBody(item, item.chase, pursuitRules);
          return { pid: item.pid, at: joining.get(item.pid)!.at, speed: body.speed, breath: body.breath, ...(body.exhaustion ? { exhaustion: body.exhaustion } : {}) };
        });
        events.push({
          scope: 'all',
          event: { t: 'pursuit', id: pursuit.id, ...sides, runners, rules: track.rules, ...(track.surroundings ? { surroundings: track.surroundings } : {}) },
        });
      }
      if (await send('places', events)) onClose();
    } finally {
      setSaving(false);
    }
  };

  const stepper = (item: Combatant, at: number, set: (value: number) => void) => (
    <NumberStepper
      value={at - base}
      min={0}
      max={Math.max(FURTHEST, at - base)}
      step={STEP}
      onChange={(value) => set(value + base)}
      label={formatMessage(t.place, { name: item.name })}
      decreaseLabel={formatMessage(t.back, { name: item.name })}
      increaseLabel={formatMessage(t.forward, { name: item.name })}
      format={feet}
    />
  );
  const row = (item: Combatant, text: string | null, controls: ReactNode) => (
    <li key={item.pid}>
      <span className="realm-picture-rows__link">
        <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
        <span className="min-w-0 flex-1">
          <span className="realm-picture-rows__name">{item.name}</span>
          {text && <span className="realm-picture-rows__detail">{text}</span>}
        </span>
      </span>
      <span className="ms-auto flex items-center gap-2">{controls}</span>
    </li>
  );

  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      unsaved={changes.size > 0 || joining.size > 0}
      description={t.hint}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button variant="primary" busy={saving} disabled={busy !== null || missing !== null || (changes.size === 0 && joining.size === 0)} onClick={() => void apply()}>
            {t.apply}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ul className={ROWS}>
          {onTrack.map((item) =>
            row(
              item,
              standing(item.pid),
              <>
                {fateNow(item.pid) === null && stepper(item, placeNow(item.pid), (at) => change(item.pid, { at }))}
                <ActionMenu label={formatMessage(t.actions, { name: item.name })} items={menu(item)} />
              </>,
            ),
          )}
        </ul>
        {off.length > 0 && (
          <section className="space-y-2" aria-labelledby="pursuit-off">
            <h3 id="pursuit-off" className="realm-fight-heading">
              {t.notOn}
            </h3>
            <ul className={ROWS}>
              {off.map((item) => {
                const entry = joining.get(item.pid);
                return row(
                  item,
                  entry ? (entry.role === null ? standing(item.pid) : entry.role === 'quarry' ? t.toQuarry : t.toPursuer) : null,
                  <>
                    {entry && stepper(item, entry.at, (at) => setJoining((all) => new Map(all).set(item.pid, { ...entry, at })))}
                    <ActionMenu
                      label={formatMessage(t.actions, { name: item.name })}
                      trigger={entry ? undefined : { icon: 'plus', text: t.join, className: 'realm-btn' }}
                      items={[
                        { id: 'quarry', label: t.toQuarry, icon: 'footprints', selected: entry?.role === 'quarry', onSelect: () => join(item.pid, 'quarry') },
                        { id: 'pursuer', label: t.toPursuer, icon: 'footprints', selected: entry?.role === 'pursuer', onSelect: () => join(item.pid, 'pursuer') },
                        { id: 'wayside', label: t.toWayside, icon: 'map-pin', selected: entry?.role === null, onSelect: () => join(item.pid, null) },
                      ]}
                    />
                  </>,
                );
              })}
            </ul>
          </section>
        )}
        <Button icon="plus" onClick={onAdd}>
          {t.someoneNew}
        </Button>
        {missing && <Alert tone="warning">{missing}</Alert>}
      </div>
    </Dialog>
  );
}
