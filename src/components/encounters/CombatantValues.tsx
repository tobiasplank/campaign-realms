/**
 * One combatant with everything a member may do for it (split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9;
 * redesign, stage 7): hit points, conditions, limited abilities and what
 * players see of it. It stands beside the turn or in the drawer behind a row.
 * DM roles set values here, players roll their own initiative and saves.
 */
import { useState } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import { later } from '../base/Later';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import { HEALTH_STATES, type HealthState } from '../../lib/encounters/events';
import { isReserved } from '../../lib/encounters/arrivals';
import { isUnknown, lastPause, type Combatant } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import CombatantStatus from './CombatantStatus';
import ComeBack, { outLabel } from './ComeBack';
import type { Fight } from './fightActions';
import HpControl from './HpControl';
import HpStroke from './HpStroke';
import PcChanges from './PcChanges';
import TurnResults from './TurnResults';
import '../../styles/fight.css';

const ArrivalControls = later(() => import('./ArrivalControls'), { spinner: true });

/** The combatant whose initiative a DM role sets by hand, and the value; one for all */
export interface InitiativeEdit {
  editing: string | null;
  setEditing: (pid: string | null) => void;
  manual: number;
  setManual: (value: number) => void;
}

interface CombatantValuesProps {
  fight: Fight;
  item: Combatant;
  /** DM roles change the order and take back changes */
  correcting: boolean;
  edit: InitiativeEdit;
  /** Beside the turn: with its name, and a way to close it where it was opened */
  beside?: { onClose: (() => void) | null };
}

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

export default function CombatantValues({ fight, item, correcting, edit: { editing, setEditing, manual, setManual }, beside }: CombatantValuesProps) {
  const { dictionary, t, isDm, busy, full, state, mine, mods, setMods, sheetMod, send, portraits, pictureFor, pcArmor, unveil, rollOwn, setValue, changeHp, changePcHp, concentrationSave, deathSave, move, togglePicture } = fight;
  const ranked = state.combatants.filter((other) => other.initiative !== null);
  const rankIndex = ranked.findIndex((other) => other.pid === item.pid);
  const own = mine(item);
  /** Players don't know of it: nothing that everyone reads may be set here */
  const secret = isDm && isReserved(full, item.pid);
  /** On its way, or announced and called off */
  const comes = item.away && (item.arrives !== null || !item.there);
  /** DM roles choose a later round for someone who is in the fight */
  const [planned, setPlanning] = useState<string | null>(null);
  const planning = planned === item.pid;
  // Not on its own turn, which would never end, and not on the track of a pursuit (foldArrivals.ts)
  const mayComeLater = !comes && !planning && !state.ended && !state.pursuit && !state.track && item.pid !== state.turn;
  const isMonster = item.kind !== 'pc';
  const hp = item.pc ?? (isDm ? item.hp : null) ?? item.revealed;
  const armor = item.characterId ? pcArmor.get(item.characterId) : isDm ? item.stats?.ac : item.revealed?.ac;
  const notes = [
    armor === undefined || armor === null ? null : formatMessage(t.acValue, { ac: armor }),
    item.faction?.name ?? (isUnknown(item) ? dictionary.encounters.factions.unknown : dictionary.encounters.sides[item.side]),
    isMonster && !isDm ? t.health[item.health] : null,
    item.pc && item.pc.temp > 0 ? formatMessage(t.hpTemp, { temp: item.pc.temp }) : isDm && item.hp && item.hp.temp > 0 ? formatMessage(t.hpTemp, { temp: item.hp.temp }) : null,
    item.pc?.dead ? t.dead : item.pc?.dying ? t.dying : null,
    item.surprised && item.initiative === null ? t.surprised : null,
    item.gaveUp ? t.gaveUp : null,
    secret && item.arrives !== null ? formatMessage(t.arrivesSecretly, { round: item.arrives }) : item.away ? outLabel(dictionary, state, item.pid) : null,
  ].filter((note): note is string => !!note);
  const shows = isDm && isMonster && item.stats?.ac != null && !!item.hp;
  const picture = isDm && isMonster && !item.hidden && !!(item.image || pictureFor);
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        <CombatantAvatar combatant={item} portraits={portraits} size="lg" sheetOf={item.name} className="realm-fight-portrait--large" />
        <div className="realm-on-picture min-w-0 flex-1">
          {beside && <h3 className="realm-fight-heading realm-fight-heading--action">{item.name}</h3>}
          {hp && (
            <div className="realm-fight-hp realm-fight-hp--wide">
              <span aria-hidden="true">
                <b>{hp.hp}</b> {formatMessage(dictionary.fightField.own.ofHp, { hpMax: hp.hpMax })}
              </span>
              <HpStroke thin hp={hp.hp} hpMax={hp.hpMax} label={formatMessage(t.hpFor, { name: item.name })} text={formatMessage(dictionary.fightField.own.hp, { hp: hp.hp, hpMax: hp.hpMax })} />
            </div>
          )}
          <p className="text-2xs text-fg-secondary">{notes.join(', ')}</p>
        </div>
        {beside?.onClose && <Button className="realm-btn--icon" icon="close" aria-label={dictionary.ui.close} title={dictionary.ui.close} onClick={beside.onClose} />}
      </div>

      {!beside && <TurnResults fight={fight} item={item} className="" />}

      {/* Players roll their own initiative */}
      {!isDm && own && item.initiative === null && (
        <div className="space-y-3">
          {sheetMod(item) !== undefined ? (
            <p className="text-sm text-fg-secondary">{formatMessage(t.fromSheet, { mod: signed(sheetMod(item) ?? 0) })}</p>
          ) : (
            <NumberStepper value={mods[item.pid] ?? 0} min={-5} max={15} onChange={(value) => setMods((previous) => ({ ...previous, [item.pid]: value }))} label={t.modifier} decreaseLabel={t.modLess} increaseLabel={t.modMore} format={signed} />
          )}
          <Button variant="primary" fullWidth icon="dices" busy={busy === `roll:${item.pid}`} disabled={busy !== null} onClick={() => rollOwn(item)}>
            {item.surprised ? t.rollDisadvantage : t.rollInitiative}
          </Button>
        </div>
      )}

      {isDm && item.away && !comes && <ComeBack fight={fight} item={item} />}
      {isDm && (comes || planning) && <ArrivalControls key={item.pid} fight={fight} item={item} onClose={() => setPlanning(null)} />}

      {!secret && (
        <>
          {isDm &&
            (isMonster ? (
              <HpControl key={item.pid} name={item.name} hp={item.hp} busy={busy !== null} dictionary={dictionary} onChange={(change, amount) => changeHp(item, change, amount)} />
            ) : (
              <HpControl
                key={item.pid}
                name={item.name}
                hp={item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax, temp: item.pc.temp } : null}
                pc={{ pending: item.pendingHp, awaiting: item.awaiting, dead: item.pc?.dead ?? false }}
                busy={busy !== null}
                dictionary={dictionary}
                onChange={(change, amount) => changePcHp(item, change, amount)}
                onRevive={(value, lower) => void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pchp', pid: item.pid, change: 'revive', amount: value, ...(lower ? { lower: true as const } : {}) } }])}
                onSet={(value) => void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pcset', pid: item.pid, hp: value } }])}
              />
            ))}
          {isDm && !isMonster && (correcting || item.pc?.dying || item.pc?.dead) && (
            <PcChanges pid={item.pid} effects={state.pcEffects} after={lastPause(state)} busy={busy !== null} dictionary={dictionary} onTakeBack={(event) => void send(`undo:${item.pid}`, [{ scope: 'all', event: { t: 'pcundo', event } }])} />
          )}

          <CombatantStatus
            item={item}
            dictionary={dictionary}
            editable={isDm || own}
            busy={busy !== null}
            onCondition={(condition, on) => void send(`cond:${item.pid}`, [{ scope: 'all', event: { t: 'cond', pid: item.pid, condition, on } }])}
            onConcentration={(on) => void send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'conc', pid: item.pid, on } }])}
            onConcentrationSave={(dc) => void concentrationSave(item, dc)}
            onDeathSave={() => deathSave(item)}
            onUse={isDm && isMonster ? (key, delta) => void send(`use:${item.pid}`, [{ scope: 'gm', event: { t: 'use', pid: item.pid, key, delta } }]) : null}
          />

          {isDm && isMonster && (
            <div className="space-y-3">
              {item.hidden && (
                <Button icon="eye" busy={busy === `unveil:${item.pid}`} disabled={busy !== null} onClick={() => void send(`unveil:${item.pid}`, unveil(item.pid))}>
                  {t.unveilNow}
                </Button>
              )}
              <SelectField<HealthState>
                label={t.healthLabel}
                value={item.health}
                options={HEALTH_STATES.map((value) => ({ value, label: t.health[value] }))}
                onChange={(value) => void send(`health:${item.pid}`, [{ scope: 'all', event: { t: 'health', pid: item.pid, state: value } }])}
              />
              {(shows || picture) && (
                <div className="realm-surface realm-list-rule realm-fight-switches">
                  {shows && (
                    <Toggle
                      checked={!!item.revealed}
                      disabled={busy !== null}
                      label={t.showValues}
                      description={t.showValuesHint}
                      onChange={(on) =>
                        void send(`reveal:${item.pid}`, [on ? { scope: 'all', event: { t: 'reveal', pid: item.pid, ac: item.stats!.ac!, hp: item.hp!.hp, hpMax: item.hp!.hpMax } } : { scope: 'all', event: { t: 'hide', pid: item.pid } }])
                      }
                    />
                  )}
                  {/* A hidden opponent's picture would reach players before its name; it shows with the unveil */}
                  {picture && <Toggle checked={!!item.image} disabled={busy !== null} label={t.showPicture} onChange={() => void togglePicture(item)} />}
                </div>
              )}
            </div>
          )}

          {isDm && correcting && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {editing === item.pid ? (
                  <>
                    <NumberStepper value={manual} min={-5} max={40} onChange={setManual} label={t.setInitiative} decreaseLabel={t.modLess} increaseLabel={t.modMore} typeable />
                    <Button
                      icon="check"
                      onClick={() => {
                        setEditing(null);
                        setValue(item, manual);
                      }}
                    >
                      {t.set}
                    </Button>
                  </>
                ) : (
                  <Button
                    icon="pencil"
                    aria-label={formatMessage(t.setFor, { name: item.name })}
                    onClick={() => {
                      setManual(item.initiative ?? 10);
                      setEditing(item.pid);
                    }}
                  >
                    {t.setInitiative}
                  </Button>
                )}
                <Button className="realm-btn--icon" icon="chevron-up" aria-label={formatMessage(t.moveUp, { name: item.name })} disabled={rankIndex <= 0 || busy !== null} onClick={() => move(item, -1)} />
                <Button className="realm-btn--icon" icon="chevron-down" aria-label={formatMessage(t.moveDown, { name: item.name })} disabled={rankIndex === -1 || rankIndex >= ranked.length - 1 || busy !== null} onClick={() => move(item, 1)} />
              </div>
            </div>
          )}
          {isDm && (
            <div className="flex flex-wrap justify-center gap-2">
              {mayComeLater && (
                <Button icon="clock" disabled={busy !== null} onClick={() => setPlanning(item.pid)}>
                  {t.comesLater}
                </Button>
              )}
              <ConfirmButton variant="danger" confirmLabel={t.confirmRemove} ariaLabel={formatMessage(t.removeNamed, { name: item.name })} onConfirm={async () => { await send(`leave:${item.pid}`, [{ scope: 'all', event: { t: 'leave', pid: item.pid, owed: true } }]); }}>
                {t.takeOut}
              </ConfirmButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
