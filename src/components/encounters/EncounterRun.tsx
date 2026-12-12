/**
 * A running encounter (phase P5d), for DM roles and players. The state is
 * derived from the events (src/lib/encounters/state.ts); every action
 * appends an event. DM roles run turns, roll the missing initiatives, set
 * values, reorder, describe monster health, reveal values and add or remove
 * participants. Players roll the initiative of their own characters and end
 * their own turn. Players never see monster values unless revealed.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { appendEvents, endEncounter, type LoadedEncounter, type OutgoingEvent } from '../../lib/encounters/client';
import { applyHpChange, attackOutcome, healthOf, HEALTH_STATES, manualInitiative, outcomeAmount, rollD6, rollInitiative, type AttackOption, type AttackOutcome, type HealthState, type HpChange } from '../../lib/encounters/events';
import { AttackLog, AttackPanel } from './EncounterAttacks';
import CombatantStatus from './CombatantStatus';
import CombatantResources, { resourceName } from './CombatantResources';
import { rollD20 } from '../../lib/play/dice';
import HpControl from './HpControl';
import { deriveState, nextTurn, type AttackRecord, type Combatant, type EncounterState } from '../../lib/encounters/state';

interface EncounterRunProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  userId: string;
  isDm: boolean;
  keys: CampaignKeys;
  loaded: LoadedEncounter & { encounter: NonNullable<LoadedEncounter['encounter']> };
  onChanged: () => void;
  /** DM roles: after ending, opens the distribution with the loot of the defeated opponents (phase L4) */
  onLoot?: (state: EncounterState) => Promise<void>;
  /** Initiative modifiers from the character sheets, by character id */
  initiativeMods: ReadonlyMap<string, number>;
  /** Attacks of player characters from their sheets, by character id (phase P6c) */
  pcAttacks: ReadonlyMap<string, AttackOption[]>;
  /** DM roles: armor class of player characters from their sheets */
  pcArmor: ReadonlyMap<string, number>;
  /** Constitution save bonus of player characters from their sheets (phase P6d) */
  pcConSaves: ReadonlyMap<string, number>;
  /** DM roles: the panel that adds participants */
  addPanel?: ReactNode;
}

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

/** Fallback when the sheet can't be read: the last modifier the player entered */
const MOD_KEY = (characterId: string) => `realm-initiative-mod:${characterId}`;

function storedMod(characterId: string): number {
  try {
    const value = Number(localStorage.getItem(MOD_KEY(characterId)));
    return Number.isInteger(value) && value >= -5 && value <= 15 ? value : 0;
  } catch {
    return 0;
  }
}

export default function EncounterRun({ dictionary, campaignId, userId, isDm, keys, initiativeMods, pcAttacks, pcArmor, pcConSaves, loaded, onChanged, addPanel, onLoot }: EncounterRunProps) {
  const t = dictionary.encounters.run;
  const sides = dictionary.encounters.sides;
  const state = useMemo(() => deriveState(loaded.events, loaded.authority), [loaded]);
  const next = nextTurn(state);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [manual, setManual] = useState(10);
  const [mods, setMods] = useState<Record<string, number>>({});

  const mine = (item: Combatant) => !!item.characterId && loaded.authority.owners.get(item.characterId) === userId;
  const current = state.turn ? state.combatants.find((item) => item.pid === state.turn) : undefined;
  const missing = state.combatants.filter((item) => item.initiative === null);
  /** The sheet's modifier wins over the one in the events (sheets change during play) */
  const sheetMod = (item: Combatant) => (item.characterId ? initiativeMods.get(item.characterId) : undefined);

  useEffect(() => {
    const initial: Record<string, number> = {};
    for (const item of state.combatants) if (item.characterId && mine(item)) initial[item.pid] = storedMod(item.characterId);
    setMods((previous) => ({ ...initial, ...previous }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.combatants.length]);

  /** Appends events; resolves to whether they were stored */
  const send = async (label: string, events: OutgoingEvent[]): Promise<boolean> => {
    setBusy(label);
    try {
      await appendEvents(campaignId, loaded.encounter.id, keys, events);
      onChanged();
      return true;
    } catch (err) {
      console.error('[encounters] Sending failed:', err);
      showToast(t.sendFailed, 'danger');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const advance = () => next && void send('turn', [{ scope: 'all', event: { t: 'turn', pid: next.pid, round: next.round } }]);
  const rollMissing = () =>
    missing.length > 0 &&
    void send('missing', [{ scope: 'all', event: { t: 'inits', rolls: missing.map((item) => ({ pid: item.pid, ...rollInitiative(sheetMod(item) ?? item.initMod, item.surprised) })) } }]);
  const rollOwn = (item: Combatant) => {
    const fromSheet = sheetMod(item);
    const mod = fromSheet ?? mods[item.pid] ?? 0;
    if (fromSheet === undefined) try {
      if (item.characterId) localStorage.setItem(MOD_KEY(item.characterId), String(mod));
    } catch {
      // Private mode: the modifier is not remembered
    }
    void send(`roll:${item.pid}`, [{ scope: 'all', event: { t: 'init', pid: item.pid, ...rollInitiative(mod, item.surprised) } }]);
  };
  const setValue = (item: Combatant) => {
    setEditing(null);
    void send(`set:${item.pid}`, [{ scope: 'all', event: { t: 'init', pid: item.pid, ...manualInitiative(manual) } }]);
  };
  /** Secret hit points change; the description players see and revealed values follow */
  const changeHp = (item: Combatant, change: HpChange, amount: number) => {
    const next = applyHpChange(item.hp, change, amount);
    if (!next) return;
    void send(`hp:${item.pid}`, [{ scope: 'gm', event: { t: 'hp', pid: item.pid, change, amount } }, ...followHp(item, next)]);
  };
  /** Follow-up events when a monster's hit points change: the description and revealed values */
  const followHp = (item: Combatant, hp: { hp: number; hpMax: number } | null): OutgoingEvent[] => {
    if (!hp || item.kind === 'pc') return [];
    const events: OutgoingEvent[] = [];
    const health = healthOf(hp.hp, hp.hpMax);
    if (health !== item.health) events.push({ scope: 'all', event: { t: 'health', pid: item.pid, state: health } });
    if (item.revealed) events.push({ scope: 'all', event: { t: 'reveal', pid: item.pid, ac: item.revealed.ac, hp: hp.hp, hpMax: hp.hpMax } });
    return events;
  };
  /** DM roles: sets or replaces the outcome of an attack */
  const resolve = (record: AttackRecord, outcome: AttackOutcome) => {
    const amount = outcomeAmount(outcome, record.damage);
    const target = state.combatants.find((item) => item.pid === record.target);
    const delta = amount - record.applied;
    const nextHp = target?.hp && delta !== 0 ? applyHpChange(target.hp, delta > 0 ? 'damage' : 'heal', Math.abs(delta)) : null;
    return send(`resolve:${record.seq}`, [
      { scope: 'all', event: { t: 'resolve', attack: record.seq, outcome, amount, ...(record.outcome !== 'pending' ? { override: true as const } : {}) } },
      ...(target && nextHp ? followHp(target, nextHp) : []),
    ]);
  };
  // DM roles resolve attacks against a known armor class right away
  const resolving = useRef(new Set<number>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const record = state.attacks.find((item) => item.outcome === 'pending' && !resolving.current.has(item.seq));
    if (!record) return;
    const target = state.combatants.find((item) => item.pid === record.target);
    const ac = target ? (target.characterId ? pcArmor.get(target.characterId) : target.stats?.ac) : undefined;
    if (ac === undefined || ac === null) return;
    resolving.current.add(record.seq);
    const roll = { mode: 'normal' as const, dice: [record.natural], mod: record.total - record.natural };
    void resolve(record, attackOutcome(roll, ac));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDm, busy, state.attacks, pcArmor]);

  /** Constitution save to keep concentration */
  const concentrationSave = (item: Combatant, dc: number) => {
    const mod = item.characterId ? (pcConSaves.get(item.characterId) ?? 0) : (item.conSave ?? 0);
    const roll = rollD20(mod);
    return send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'concsave', pid: item.pid, dc, mode: 'normal', dice: roll.rolls, mod } }]);
  };
  // DM roles roll Recharge abilities due at the start of a creature's turn right away
  const recharging = useRef(new Set<string>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const item = state.combatants.find((other) => other.resources.some((resource) => resource.due));
    if (!item) return;
    const key = `${item.pid}:${loaded.events.length}`;
    if (recharging.current.has(key)) return;
    recharging.current.add(key);
    const due = item.resources.filter((resource) => resource.due);
    const rolls = due.map((resource) => ({ resource, die: rollD6() }));
    void send(`recharge:${item.pid}`, rolls.map(({ resource, die }) => ({ scope: 'gm' as const, event: { t: 'recharge' as const, pid: item.pid, key: resource.key, die } }))).then((stored) => {
      if (!stored) return;
      for (const { resource, die } of rolls) {
        const success = die >= (resource.min ?? 6);
        showToast(formatMessage(success ? dictionary.encounters.resources.recharged : dictionary.encounters.resources.notRecharged, { name: resourceName(resource, dictionary), roll: die }), success ? 'success' : 'info');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDm, busy, state.combatants]);

  // DM roles roll owed saves of monsters with known values right away
  const saving = useRef(new Set<string>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const item = state.combatants.find((other) => other.kind !== 'pc' && other.conSave !== null && other.concChecks.length > 0);
    if (!item) return;
    const key = `${item.pid}:${loaded.events.length}`;
    if (saving.current.has(key)) return;
    saving.current.add(key);
    void concentrationSave(item, item.concChecks[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDm, busy, state.combatants]);

  /** Player characters: the owner's browser books the change into the sheet (P6b) */
  const changePcHp = (item: Combatant, change: HpChange, amount: number) => {
    if (change === 'max') return;
    void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pchp', pid: item.pid, change, amount } }]);
  };
  const move = (item: Combatant, by: -1 | 1) => {
    const ranked = state.combatants.filter((other) => other.initiative !== null).map((other) => other.pid);
    const index = ranked.indexOf(item.pid);
    const target = index + by;
    if (index === -1 || target < 0 || target >= ranked.length) return;
    [ranked[index], ranked[target]] = [ranked[target], ranked[index]];
    void send(`move:${item.pid}`, [{ scope: 'all', event: { t: 'order', pids: ranked } }]);
  };
  const end = async (withLoot = false) => {
    setBusy(withLoot ? 'loot' : 'end');
    try {
      await appendEvents(campaignId, loaded.encounter.id, keys, [{ scope: 'all', event: { t: 'end' } }]);
      await endEncounter(campaignId, loaded.encounter.id);
      showToast(t.ended);
      if (withLoot && onLoot) {
        await onLoot(state);
        return;
      }
      onChanged();
    } catch (err) {
      console.error('[encounters] Ending failed:', err);
      showToast(t.sendFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  const healthOptions = HEALTH_STATES.map((value) => ({ value, label: t.health[value] }));
  const ranked = state.combatants.filter((item) => item.initiative !== null);

  return (
    <section className="space-y-4 rounded-xl border border-line-accent bg-surface p-5" aria-labelledby="running-encounter">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="running-encounter" className="flex items-center gap-2 font-serif text-xl font-semibold text-heading">
            <Icon name="swords" className="text-accent" />
            {state.title || t.untitled}
          </h2>
          <p className="text-sm text-fg-secondary">
            {state.round > 0 ? formatMessage(t.round, { round: state.round }) : t.notStarted}
            {current && ` · ${formatMessage(t.turnOf, { name: current.name })}`}
          </p>
          {loaded.unreadable > 0 && <p className="text-2xs text-warning">{formatMessage(t.unreadable, { count: loaded.unreadable })}</p>}
        </div>
        {isDm ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={!next || busy !== null} onClick={advance}>
              {state.turn ? t.nextTurn : t.firstTurn}
            </Button>
            {missing.length > 0 && (
              <Button icon="dices" busy={busy === 'missing'} disabled={busy !== null} onClick={rollMissing}>
                {formatMessage(t.rollMissing, { count: missing.length })}
              </Button>
            )}
            <Button variant="ghost" icon="plus" onClick={() => setAdding((open) => !open)}>
              {t.addParticipants}
            </Button>
            {onLoot && (
              <ConfirmButton variant="secondary" icon="package" confirmLabel={t.confirmEndLoot} busy={busy === 'loot'} onConfirm={() => end(true)}>
                {t.endLoot}
              </ConfirmButton>
            )}
            <ConfirmButton variant="danger" icon="flag" confirmLabel={t.confirmEnd} busy={busy === 'end'} onConfirm={() => end()}>
              {t.end}
            </ConfirmButton>
          </div>
        ) : (
          current &&
          mine(current) &&
          next && (
            <Button variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={busy !== null} onClick={advance}>
              {t.endMyTurn}
            </Button>
          )
        )}
      </div>

      {isDm && adding && addPanel}

      {isDm && state.notes && (
        <p className="whitespace-pre-wrap rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2 text-xs text-fg-secondary">
          <span className="font-semibold text-fg">{t.notes}: </span>
          {state.notes}
        </p>
      )}

      {!state.ended && state.combatants.length > 1 && (
        <AttackPanel
          dictionary={dictionary}
          state={state}
          isDm={isDm}
          canAttackWith={(item) => isDm || mine(item)}
          pcAttacks={pcAttacks}
          busy={busy !== null}
          onAttack={(event) => void send('attack', [{ scope: 'all', event }])}
        />
      )}
      <AttackLog dictionary={dictionary} state={state} isDm={isDm} busy={busy !== null} onResolve={(record, outcome) => void resolve(record, outcome)} />

      {state.combatants.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ol className="space-y-1.5">
          {state.combatants.map((item) => {
            const active = item.pid === state.turn;
            const own = mine(item);
            const rankIndex = ranked.findIndex((other) => other.pid === item.pid);
            const isMonster = item.kind !== 'pc';
            return (
              <li
                key={item.pid}
                aria-current={active ? 'true' : undefined}
                className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 ${active ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface'}`}
              >
                <span className="w-10 shrink-0 text-center font-mono text-lg font-bold text-gold" title={item.dice.length > 0 ? formatMessage(t.diceTitle, { dice: item.dice.join(', '), mod: item.initMod }) : undefined}>
                  {item.initiative ?? '–'}
                </span>
                <div className="min-w-32 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                    {active && <Icon name="chevron-right" className="text-accent" />}
                    {item.name}
                    {item.surprised && item.initiative === null && <Tag variant="warning">{t.surprised}</Tag>}
                  </p>
                  <p className="text-2xs text-fg-muted">
                    {sides[item.side]}
                    {isMonster && !isDm && ` · ${t.health[item.health]}`}
                    {!isMonster && !isDm && item.pc && ` · ${formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax })}${item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : ''}${item.pc.dead ? ` · ${t.dead}` : item.pc.dying ? ` · ${t.dying}` : ''}`}
                    {item.revealed && ` · ${formatMessage(t.values, { ac: item.revealed.ac, hp: item.revealed.hp, hpMax: item.revealed.hpMax })}`}
                    {isDm && item.stats?.ac != null && !item.revealed && ` · ${formatMessage(t.secretAc, { ac: item.stats.ac })}`}
                  </p>
                </div>

                {/* Players roll their own initiative */}
                {!isDm && own && item.initiative === null && (
                  <div className="flex flex-wrap items-center gap-2">
                    {sheetMod(item) !== undefined ? (
                      <span className="text-xs text-fg-secondary">{formatMessage(t.fromSheet, { mod: signed(sheetMod(item) ?? 0) })}</span>
                    ) : (
                    <NumberStepper
                      value={mods[item.pid] ?? 0}
                      min={-5}
                      max={15}
                      onChange={(value) => setMods((previous) => ({ ...previous, [item.pid]: value }))}
                      label={t.modifier}
                      decreaseLabel={t.modLess}
                      increaseLabel={t.modMore}
                      format={signed}
                    />
                    )}
                    <Button size="sm" variant="primary" icon="dices" busy={busy === `roll:${item.pid}`} disabled={busy !== null} onClick={() => rollOwn(item)}>
                      {item.surprised ? t.rollDisadvantage : t.rollInitiative}
                    </Button>
                  </div>
                )}

                {isDm && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isMonster && (
                      <SelectField<HealthState>
                        label={t.healthLabel}
                        value={item.health}
                        options={healthOptions}
                        onChange={(value) => void send(`health:${item.pid}`, [{ scope: 'all', event: { t: 'health', pid: item.pid, state: value } }])}
                        className="w-44"
                      />
                    )}
                    {isMonster && item.stats?.ac != null && item.hp && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={item.revealed ? 'eye-off' : 'eye'}
                        disabled={busy !== null}
                        onClick={() =>
                          void send(`reveal:${item.pid}`, [
                            item.revealed
                              ? { scope: 'all', event: { t: 'hide', pid: item.pid } }
                              : { scope: 'all', event: { t: 'reveal', pid: item.pid, ac: item.stats!.ac!, hp: item.hp!.hp, hpMax: item.hp!.hpMax } },
                          ])
                        }
                      >
                        {item.revealed ? t.hideValues : t.revealValues}
                      </Button>
                    )}
                    {editing === item.pid ? (
                      <>
                        <NumberStepper value={manual} min={-5} max={40} onChange={setManual} label={t.setInitiative} decreaseLabel={t.modLess} increaseLabel={t.modMore} />
                        <Button size="sm" variant="primary" onClick={() => setValue(item)}>
                          {t.set}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="pencil"
                        aria-label={formatMessage(t.setFor, { name: item.name })}
                        onClick={() => {
                          setManual(item.initiative ?? 10);
                          setEditing(item.pid);
                        }}
                      >
                        {t.set}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" icon="chevron-up" aria-label={formatMessage(t.moveUp, { name: item.name })} disabled={rankIndex <= 0 || busy !== null} onClick={() => move(item, -1)} />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="chevron-down"
                      aria-label={formatMessage(t.moveDown, { name: item.name })}
                      disabled={rankIndex === -1 || rankIndex >= ranked.length - 1 || busy !== null}
                      onClick={() => move(item, 1)}
                    />
                    <ConfirmButton size="sm" variant="ghost" icon="close" confirmLabel={t.confirmRemove} ariaLabel={formatMessage(t.removeNamed, { name: item.name })} onConfirm={async () => { await send(`leave:${item.pid}`, [{ scope: 'all', event: { t: 'leave', pid: item.pid } }]); }}>
                      {t.remove}
                    </ConfirmButton>
                  </div>
                )}

                <div className="basis-full pl-13 empty:hidden">
                  <CombatantStatus
                    item={item}
                    dictionary={dictionary}
                    editable={isDm || own}
                    rolls={isDm || own}
                    busy={busy !== null}
                    onCondition={(condition, on) => void send(`cond:${item.pid}`, [{ scope: 'all', event: { t: 'cond', pid: item.pid, condition, on } }])}
                    onConcentration={(on) => void send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'conc', pid: item.pid, on } }])}
                    onConcentrationSave={(dc) => void concentrationSave(item, dc)}
                    onDeathSave={() => void send(`death:${item.pid}`, [{ scope: 'all', event: { t: 'deathsave', pid: item.pid, die: rollD20(0).natural } }])}
                  />
                </div>

                {isDm && (
                  <div className="basis-full pl-13">
                    {isMonster ? (
                      <div className="flex flex-col gap-2">
                        <HpControl name={item.name} hp={item.hp} busy={busy !== null} dictionary={dictionary} onChange={(change, amount) => changeHp(item, change, amount)} />
                        <CombatantResources item={item} dictionary={dictionary} busy={busy !== null} onUse={(key, delta) => void send(`use:${item.pid}`, [{ scope: 'gm', event: { t: 'use', pid: item.pid, key, delta } }])} />
                      </div>
                    ) : (
                      <HpControl
                        name={item.name}
                        hp={item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax, temp: item.pc.temp } : null}
                        pc={{ pending: item.pendingHp, dying: item.pc?.dying ?? false, dead: item.pc?.dead ?? false }}
                        busy={busy !== null}
                        dictionary={dictionary}
                        onChange={(change, amount) => changePcHp(item, change, amount)}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
