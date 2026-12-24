/**
 * One combatant with everything a member may do for it (split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * the "Now acting" card, the rows of the lobby and of a pursuit, and the
 * drawer behind a short row. DM roles set values here, players roll their own
 * initiative and saves.
 */
import type { ReactNode } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import '../../i18n/parts/encounters';
import { HEALTH_STATES, type HealthState } from '../../lib/encounters/events';
import { isUnknown, lastPause, type Combatant } from '../../lib/encounters/state';
import { rollD20 } from '../../lib/play/dice';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import CombatantResources from './CombatantResources';
import CombatantStatus from './CombatantStatus';
import type { Fight } from './fightActions';
import HpControl from './HpControl';
import PcChanges from './PcChanges';
import TurnResults from './TurnResults';

/** The combatant whose initiative a DM role sets by hand, and the value; one for all rows */
export interface InitiativeEdit {
  editing: string | null;
  setEditing: (pid: string | null) => void;
  manual: number;
  setManual: (value: number) => void;
}

interface CombatantRowProps {
  fight: Fight;
  item: Combatant;
  /** DM roles have the corrections open */
  correcting: boolean;
  edit: InitiativeEdit;
  /** Name and results only: its controls stand in the "Now acting" card */
  compact?: boolean;
  /** The "Now acting" card, with a larger picture */
  featured?: boolean;
  /** The player's values on its turn, shown before conditions (G8) */
  stats?: ReactNode;
}

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

export default function CombatantRow({ fight, item, correcting, edit: { editing, setEditing, manual, setManual }, compact = false, featured = false, stats = null }: CombatantRowProps) {
  const { dictionary, t, isDm, busy, state, next, mine, mods, setMods, sheetMod, send, portraits, pictureFor, unveil, rollOwn, setValue, changeHp, changePcHp, concentrationSave, move, togglePicture } = fight;
  const sides = dictionary.encounters.sides;
  const healthOptions = HEALTH_STATES.map((value) => ({ value, label: t.health[value] }));
  const ranked = state.combatants.filter((other) => other.initiative !== null);
  const active = item.pid === state.turn;
  const own = mine(item);
  const rankIndex = ranked.findIndex((other) => other.pid === item.pid);
  const isMonster = item.kind !== 'pc';
  return (
    <>
      <span className="w-10 shrink-0 text-center font-mono text-lg font-bold text-gold" title={item.dice.length > 0 ? formatMessage(t.diceTitle, { dice: item.dice.join(', '), mod: item.initMod }) : undefined}>
        {item.initiative ?? '–'}
      </span>
      <CombatantAvatar combatant={item} portraits={portraits} size={featured ? 'lg' : 'md'} sheetOf={item.name} />
      <div className="min-w-32 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {active && <Icon name="chevron-right" className="text-accent" />}
          {item.name}
          {item.surprised && item.initiative === null && <Tag variant="warning">{t.surprised}</Tag>}
          {isDm && item.hidden && (
            <Tag variant="neutral">
              <Icon name="eye-off" />
              {t.hiddenFromPlayers}
            </Tag>
          )}
          {item.gaveUp && <Tag variant="warning">{t.gaveUp}</Tag>}
          {item.away && <Tag variant="neutral">{t.away}</Tag>}
          {compact && active && <span className="text-2xs font-normal text-accent">{t.actingNow}</span>}
          {compact && !active && next?.pid === item.pid && state.turn !== null && <span className="text-2xs font-normal text-fg-muted">{t.upNext}</span>}
        </p>
        <p className="text-2xs text-fg-muted">
          {item.faction?.name ?? (isUnknown(item) ? dictionary.encounters.factions.unknown : sides[item.side])}
          {isMonster && !isDm && ` · ${t.health[item.health]}`}
          {!isMonster && !isDm && item.pc && ` · ${formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax })}${item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : ''}${item.pc.dead ? ` · ${t.dead}` : item.pc.dying ? ` · ${t.dying}` : ''}`}
          {item.revealed && ` · ${formatMessage(t.values, { ac: item.revealed.ac, hp: item.revealed.hp, hpMax: item.revealed.hpMax })}`}
          {isDm && item.stats?.ac != null && !item.revealed && ` · ${formatMessage(t.secretAc, { ac: item.stats.ac })}`}
          {isDm && isMonster && item.hp && ` · ${formatMessage(t.hpValue, { hp: item.hp.hp, hpMax: item.hp.hpMax })}`}
        </p>
      </div>
      {stats}

      <TurnResults fight={fight} item={item} className="basis-full sm:pl-13" />

      {/* Players roll their own initiative */}
      {!compact && !isDm && own && item.initiative === null && (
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

      {!compact && isDm && (
        <div className="flex flex-wrap items-center gap-1.5">
          {item.away && (
            <Button size="sm" variant="secondary" icon="undo" disabled={busy !== null} onClick={() => void send(`away:${item.pid}`, [{ scope: 'all', event: { t: 'away', pid: item.pid, on: false } }])}>
              {t.comeBack}
            </Button>
          )}
          {isMonster && (
            <SelectField<HealthState>
              label={t.healthLabel}
              value={item.health}
              options={healthOptions}
              onChange={(value) => void send(`health:${item.pid}`, [{ scope: 'all', event: { t: 'health', pid: item.pid, state: value } }])}
              className="w-44"
            />
          )}
          {correcting && isMonster && item.stats?.ac != null && item.hp && (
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
          {item.hidden && (
            <Button size="sm" variant="secondary" icon="eye" busy={busy === `unveil:${item.pid}`} disabled={busy !== null} onClick={() => void send(`unveil:${item.pid}`, unveil(item.pid))}>
              {t.unveilNow}
            </Button>
          )}
          {/* A hidden opponent's picture would reach players before its name; it shows with the unveil */}
          {correcting && isMonster && !item.hidden && (item.image || pictureFor) && (
            <Button size="sm" variant="ghost" icon={item.image ? 'image-off' : 'image'} busy={busy === `look:${item.pid}`} disabled={busy !== null} onClick={() => void togglePicture(item)}>
              {item.image ? t.hidePicture : t.showPicture}
            </Button>
          )}
          {correcting &&
            (editing === item.pid ? (
              <>
                <NumberStepper value={manual} min={-5} max={40} onChange={setManual} label={t.setInitiative} decreaseLabel={t.modLess} increaseLabel={t.modMore} />
                <Button size="sm" variant="primary" onClick={() => {
                    setEditing(null);
                    setValue(item, manual);
                  }}>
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
            ))}
          {correcting && (
            <>
              <Button size="sm" variant="ghost" icon="chevron-up" aria-label={formatMessage(t.moveUp, { name: item.name })} disabled={rankIndex <= 0 || busy !== null} onClick={() => move(item, -1)} />
              <Button size="sm" variant="ghost" icon="chevron-down" aria-label={formatMessage(t.moveDown, { name: item.name })} disabled={rankIndex === -1 || rankIndex >= ranked.length - 1 || busy !== null} onClick={() => move(item, 1)} />
              <ConfirmButton size="sm" variant="ghost" icon="close" confirmLabel={t.confirmRemove} ariaLabel={formatMessage(t.removeNamed, { name: item.name })} onConfirm={async () => { await send(`leave:${item.pid}`, [{ scope: 'all', event: { t: 'leave', pid: item.pid } }]); }}>
                {t.remove}
              </ConfirmButton>
            </>
          )}
        </div>
      )}

      {!compact && (
        <div className="basis-full sm:pl-13 empty:hidden">
          <CombatantStatus
            item={item}
            dictionary={dictionary}
            editable={isDm || own}
            rolls={isDm || own}
            busy={busy !== null}
            concentrationToggle={correcting || (!isDm && own)}
            onCondition={(condition, on) => void send(`cond:${item.pid}`, [{ scope: 'all', event: { t: 'cond', pid: item.pid, condition, on } }])}
            onConcentration={(on) => void send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'conc', pid: item.pid, on } }])}
            onConcentrationSave={(dc) => void concentrationSave(item, dc)}
            onDeathSave={() => void send(`death:${item.pid}`, [{ scope: 'all', event: { t: 'deathsave', pid: item.pid, die: rollD20(0).natural } }])}
          />
        </div>
      )}

      {!compact && isDm && (
        <div className="basis-full sm:pl-13">
          {isMonster ? (
            <div className="flex flex-col gap-2">
              <HpControl name={item.name} hp={item.hp} busy={busy !== null} dictionary={dictionary} full={correcting} onChange={(change, amount) => changeHp(item, change, amount)} />
              <CombatantResources item={item} dictionary={dictionary} busy={busy !== null} onUse={(key, delta) => void send(`use:${item.pid}`, [{ scope: 'gm', event: { t: 'use', pid: item.pid, key, delta } }])} />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <HpControl
                name={item.name}
                hp={item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax, temp: item.pc.temp } : null}
                pc={{ pending: item.pendingHp, awaiting: item.awaiting, dying: item.pc?.dying ?? false, dead: item.pc?.dead ?? false }}
                busy={busy !== null}
                dictionary={dictionary}
                full={correcting}
                onChange={(change, amount) => changePcHp(item, change, amount)}
                onRevive={(hp, lower) => void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pchp', pid: item.pid, change: 'revive', amount: hp, ...(lower ? { lower: true as const } : {}) } }])}
                onSet={(hp) => void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pcset', pid: item.pid, hp } }])}
              />
              {(correcting || item.pc?.dying || item.pc?.dead) && (
                <PcChanges pid={item.pid} effects={state.pcEffects} after={lastPause(state)} busy={busy !== null} dictionary={dictionary} onTakeBack={(event) => void send(`undo:${item.pid}`, [{ scope: 'all', event: { t: 'pcundo', event } }])} />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
