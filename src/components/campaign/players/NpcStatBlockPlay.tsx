/**
 * An NPC's stat block at the table (plan 20261211_plan_phaseP2e_npcs, phase
 * P2f): hit points, temporary hit points, conditions, the rolls of the stat
 * block, Legendary Action uses and Legendary Resistance, and notes. The play
 * state is sealed into the NPC's `state` section; DM roles and the assigned
 * member with play permission write it.
 */
import SrdNotice from '../../content/SrdNotice';
import { useCallback, useMemo, useRef, useState } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import StatBlock from '../../content/StatBlock';
import ConditionsBar from '../../play/ConditionsBar';
import { AmountField, HitPointPill, RollModeSwitch, TempHitPointPill, Uses } from '../../play/PlayPanel';
import { showSheetConflict } from '../../play/ownPlayState';
import { usePlayState, type PlayStateRebase, type PlayStateWriter } from '../../play/usePlayState';
import { useRoller } from '../../play/useRoller';
import RollButton from '../../character/sheet/RollButton';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import type { SectionHandle } from '../../../lib/characters/client';
import { activeConditions } from '../../../lib/play/conditions';
import {
  abilityModifier,
  companionHp,
  creatureMaxHp,
  damageCompanion,
  healCompanion,
  setCompanionCondition,
  setCompanionNotes,
  setCompanionTempHp,
  COMPANION_PLAY_LIMITS,
} from '../../../lib/play/companions';
import {
  emptyStatBlockPlay,
  entryAttack,
  legendaryLimits,
  limitedEntries,
  limitIn,
  normalizeStatBlockPlay,
  setUsed,
  usesOf,
  restStatBlock,
  setInLair,
  spendLegendary,
  startTurn,
  withCompanion,
  type LimitedEntry,
  type NpcStatBlockPlay as PlayState,
  type NpcStatBlockSheet,
} from '../../../lib/npcs/statBlock';
import { localize } from '../../../lib/srd/content';
import { ABILITIES, MONSTER_SECTIONS } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/play.css';

/** An entry name without its usage note: "Fire Breath (Recharge 5–6)" becomes "Fire Breath" */
const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');
const signed = (value: number) => (value >= 0 ? `+${value}` : `-${Math.abs(value)}`);
const ATTACK_SECTIONS = ['actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;

export interface NpcStatBlockPlayProps {
  name: string;
  sheet: NpcStatBlockSheet;
  state: { value: PlayState; handle: SectionHandle } | null;
  /** The state section exists but can't be read */
  stateDamaged: boolean;
  keyVersion: number;
  writable: boolean;
  store: PlayStateWriter<PlayState>;
  /** How changes go on top of what another member stored */
  rebase: PlayStateRebase<PlayState>;
  userId: string;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function NpcStatBlockPlay({ name, sheet, state: opened, stateDamaged, keyVersion, writable, store, rebase, userId, dictionary, lang }: NpcStatBlockPlayProps) {
  const t = dictionary.characters.companions;
  const p = dictionary.characters.play;
  const s = dictionary.npcs.statBlock;
  const data = sheet.statBlock;
  const enabled = writable && !stateDamaged;
  const normalize = useCallback((play: PlayState) => normalizeStatBlockPlay(play, data), [data]);
  const play = usePlayState<PlayState>({
    keyVersion,
    initial: opened?.value ?? emptyStatBlockPlay(),
    handle: opened?.handle ?? null,
    normalize,
    enabled,
    store,
    rebase,
    heard: opened?.handle.revision ?? null,
    onConflict: (own) => showSheetConflict(dictionary, own),
  });
  const state = play.state;
  const update = play.update;
  const [amount, setAmount] = useState('');
  const amountRef = useRef<HTMLInputElement>(null);
  const [statOpen, setStatOpen] = useState(false);
  const closeStat = useCallback(() => setStatOpen(false), []);

  const maxHp = creatureMaxHp(data);
  const hp = companionHp(state, maxHp);
  const down = hp === 0;
  const conditions = useMemo(() => ({ active: activeConditions(state.conditions ?? [], 0, down), exhaustion: 0 }), [state.conditions, down]);
  const roller = useRoller(userId, name, dictionary, conditions);
  const value = Number.parseInt(amount, 10);
  const validAmount = Number.isInteger(value) && value > 0;
  const text = (entry: Parameters<typeof localize>[0] | undefined) => (entry ? localize(entry, lang, ['en']) : '');

  const limits = useMemo(() => legendaryLimits(data), [data]);
  const inLair = state.inLair === true;
  const actionLimit = limitIn(limits.actions, inLair);
  const resistanceLimit = limitIn(limits.resistances, inLair);
  const hasLair = Boolean(limits.actions?.lair || limits.resistances?.lair);
  const limited = useMemo(() => limitedEntries(data), [data]);
  const recharges = limited.filter((entry) => entry.limit.kind === 'recharge');
  const turnStart = Boolean(limits.actions) || recharges.length > 0;

  /** Rolls a d6 for a spent Recharge entry; returns the state with the entry regained on a success */
  const rollRecharge = (current: PlayState, entry: LimitedEntry): PlayState => {
    if (entry.limit.kind !== 'recharge' || !current.used?.[entry.key]) return current;
    const entryName = plainName(text(entry.entry.name));
    const roll = roller.formula('dice', formatMessage(s.rechargeRoll, { name: entryName }), '1d6');
    if (!roll) return current;
    const success = roll.total >= entry.limit.min;
    showToast(formatMessage(success ? s.recharged : s.notRecharged, { name: entryName, roll: roll.total }), success ? 'success' : 'info');
    return success ? setUsed(current, entry.key, 0, entry.limit) : current;
  };

  /** Start of the NPC's turn: legendary actions return, spent Recharge entries roll */
  const beginTurn = () => {
    let next = startTurn(state);
    for (const entry of recharges) next = rollRecharge(next, entry);
    update(next);
  };

  const limitLabel = (entry: LimitedEntry) =>
    entry.limit.kind === 'recharge'
      ? formatMessage(s.recharge, { range: entry.limit.min === 6 ? '6' : `${entry.limit.min}–6` })
      : entry.limit.kind === 'rest'
        ? s.afterRest
        : formatMessage(s.perDay, { count: entry.limit.uses });

  const applyAmount = (kind: 'damage' | 'heal') => {
    if (!validAmount) return;
    update(withCompanion(state, (companion) => (kind === 'damage' ? damageCompanion(companion, maxHp, value) : healCompanion(companion, value))));
    setAmount('');
  };

  const attacks = ATTACK_SECTIONS.flatMap((section) =>
    (data.sections[section]?.entries ?? []).flatMap((entry) => {
      const attack = entryAttack(entry);
      return attack ? [{ key: `${section}-${text(entry.name)}`, name: text(entry.name), ...attack }] : [];
    }),
  );
  const hasSections = MONSTER_SECTIONS.some((section) => (data.sections[section]?.entries.length ?? 0) > 0);

  return (
    <article className="rounded-xl border border-line realm-surface p-5 space-y-5" aria-label={name}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-serif text-lg font-bold text-heading">{text(sheet.name)}</h2>
          <p className="text-xs text-fg-muted">{text(data.typeLine)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {play.saving && (
            <span className="flex items-center gap-1.5 text-2xs text-fg-muted">
              <Icon name="loader" className="animate-spin" />
              {p.saving}
            </span>
          )}
          <Button variant="ghost" size="sm" icon="scroll-text" disabled={!hasSections} onClick={() => setStatOpen(true)}>
            {t.statBlock}
          </Button>
          {enabled && turnStart && (
            <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={beginTurn}>
              {s.startTurn}
            </Button>
          )}
          {enabled && (
            <Button variant="secondary" size="sm" icon="bed" onClick={() => update(restStatBlock(state))}>
              {s.longRest}
            </Button>
          )}
        </div>
      </header>

      {play.failed && <p className="text-xs text-danger">{p.saveFailed}</p>}
      {stateDamaged && <p className="text-xs text-warning">{p.stateDamaged}</p>}

      <div className="flex flex-wrap items-stretch gap-3">
        <HitPointPill label={p.current} loss={1 - hp / maxHp} shade={1 - hp / maxHp} value={hp} max={maxHp} />
        <TempHitPointPill label={p.tempHp} value={state.tempHp} max={state.tempMax} onChange={(next, base) => update(withCompanion(state, (companion) => setCompanionTempHp(companion, next, base)))} disabled={!enabled} t={p} />
        {enabled && (
          <div className="inline-grid grid-cols-2 gap-2">
            <AmountField value={amount} onChange={setAmount} onEnter={() => applyAmount('damage')} inputRef={amountRef} t={p} />
            <Button variant="danger" size="sm" icon="swords" disabled={!validAmount} onClick={() => applyAmount('damage')}>
              {p.damage}
            </Button>
            <Button variant="primary" size="sm" icon="heart" disabled={!validAmount} onClick={() => applyAmount('heal')}>
              {p.heal}
            </Button>
          </div>
        )}
        <div className="realm-stat-tile">
          <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.armorClass}</span>
          <span className="block font-mono text-2xl font-bold leading-tight text-heading">{data.armorClass}</span>
        </div>
        <button
          type="button"
          className="realm-stat-tile realm-stat-tile--action"
          aria-label={formatMessage(p.roll, { label: p.initiative })}
          onClick={() => roller.d20('initiative', p.initiative, data.initiative, 'dex')}
        >
          <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.initiative}</span>
          <span className="block font-mono text-2xl font-bold leading-tight text-heading">{signed(data.initiative)}</span>
        </button>
        <div className="realm-stat-tile">
          <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.speed}</span>
          <span className="block text-sm font-semibold leading-tight text-fg">{text(data.speedText)}</span>
        </div>
      </div>

      {down && <p className="text-xs text-warning">{s.down}</p>}

      {(limits.actions || limits.resistances) && (
        <section className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-4" aria-label={s.legendary}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-heading">{s.legendary}</h3>
            {hasLair && <Toggle checked={inLair} onChange={(on) => update(setInLair(state, on))} label={s.inLair} disabled={!enabled} />}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {limits.actions && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-fg-secondary">{formatMessage(s.legendaryActions, { left: actionLimit - (state.legendaryActions ?? 0), max: actionLimit })}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Uses
                    name={s.legendaryActionsName}
                    count={actionLimit}
                    spent={Math.min(actionLimit, state.legendaryActions ?? 0)}
                    onSpent={(spent) => enabled && update(spendLegendary(state, 'legendaryActions', actionLimit, spent - (state.legendaryActions ?? 0)))}
                    t={p}
                  />
                </div>
                <p className="text-2xs text-fg-muted">{s.legendaryActionsHint}</p>
              </div>
            )}
            {limits.resistances && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-fg-secondary">{formatMessage(s.legendaryResistances, { left: resistanceLimit - (state.legendaryResistances ?? 0), max: resistanceLimit })}</p>
                <Uses
                  name={s.legendaryResistancesName}
                  count={resistanceLimit}
                  spent={Math.min(resistanceLimit, state.legendaryResistances ?? 0)}
                  onSpent={(spent) => enabled && update(spendLegendary(state, 'legendaryResistances', resistanceLimit, spent - (state.legendaryResistances ?? 0)))}
                  t={p}
                />
                <p className="text-2xs text-fg-muted">{s.legendaryResistancesHint}</p>
              </div>
            )}
          </div>
        </section>
      )}

      {limited.length > 0 && (
        <section className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-4" aria-label={s.limited}>
          <h3 className="text-sm font-semibold text-heading">{s.limited}</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {limited.map((entry) => {
              const count = usesOf(entry.limit);
              const spent = Math.min(count, state.used?.[entry.key] ?? 0);
              const entryName = text(entry.entry.name);
              return (
                <li key={entry.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm text-fg">{plainName(entryName)}</span>
                    <span className="block text-2xs text-fg-muted">{limitLabel(entry)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Uses name={entryName} count={count} spent={spent} onSpent={(next) => enabled && update(setUsed(state, entry.key, next, entry.limit))} t={p} />
                    {enabled && entry.limit.kind === 'recharge' && spent > 0 && (
                      <Button variant="ghost" size="sm" icon="dices" onClick={() => update(rollRecharge(state, entry))}>
                        {s.rollRecharge}
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-2xs text-fg-muted">{s.limitedHint}</p>
        </section>
      )}

      <ConditionsBar
        set={state.conditions ?? []}
        onSet={(condition, on) => update(withCompanion(state, (companion) => setCompanionCondition(companion, condition, on)))}
        active={conditions.active}
        dictionary={dictionary}
        disabled={!enabled}
        title={formatMessage(t.conditionsTitle, { name })}
        hint={t.conditionsHint}
      />

      <RollModeSwitch roller={roller} dictionary={dictionary} />

      {(['check', 'save'] as const).map((kind) => (
        <div key={kind} className="space-y-2">
          <h3 className="text-xs font-semibold text-fg-muted">{kind === 'check' ? t.checks : t.saves}</h3>
          <ul className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {ABILITIES.map((ability) => {
              const score = data.abilities[ability];
              const modifier = kind === 'check' ? abilityModifier(score.score) : score.save;
              const label = formatMessage(kind === 'check' ? p.checkLabel : p.saveLabel, { ability: dictionary.rules.abilities[ability] });
              return (
                <li key={ability} className="rounded-lg border border-line-subtle bg-surface-sunken px-2 py-1.5 text-center">
                  <span className="block text-2xs font-bold tracking-wider text-fg-muted">{dictionary.rules.abilityShort[ability]}</span>
                  <RollButton enabled label={label} rollLabel={p.roll} onRoll={() => roller.d20(kind, label, modifier, ability)}>
                    {signed(modifier)}
                  </RollButton>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-fg-muted">{t.attacks}</h3>
        {attacks.length === 0 ? (
          <p className="text-xs text-fg-muted">{t.noAttacks}</p>
        ) : (
          <ul className="space-y-1.5">
            {attacks.map((attack) => (
              <li key={attack.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface-sunken px-3 py-1.5">
                <span className="text-sm text-fg">{attack.name}</span>
                <span className="flex items-center gap-2">
                  <RollButton
                    enabled
                    label={formatMessage(p.attackLabel, { weapon: attack.name })}
                    rollLabel={p.roll}
                    onRoll={() => roller.d20('attack', formatMessage(p.attackLabel, { weapon: attack.name }), attack.toHit)}
                  >
                    {signed(attack.toHit)}
                  </RollButton>
                  {attack.damage && (
                    <RollButton
                      enabled
                      label={formatMessage(p.damageLabel, { weapon: attack.name })}
                      rollLabel={p.roll}
                      onRoll={() => roller.formula('damage', formatMessage(p.damageLabel, { weapon: attack.name }), attack.damage ?? '')}
                      muted
                    >
                      {attack.damage.replace(/d/g, dictionary.characters.rolls.dieSymbol)}
                    </RollButton>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {enabled ? (
        <TextField
          label={t.notes}
          hint={s.notesHint}
          value={state.notes ?? ''}
          onChange={(notes) => update(withCompanion(state, (companion) => setCompanionNotes(companion, notes)))}
          rows={3}
          maxLength={COMPANION_PLAY_LIMITS.notes}
        />
      ) : (
        state.notes && <p className="whitespace-pre-line text-sm text-fg">{state.notes}</p>
      )}

      {hasSections && (
        <DetailDrawer open={statOpen} title={name} subtitle={text(sheet.name)} onClose={closeStat} closeLabel={dictionary.ui.close}>
          {/* Copied from the SRD and editable in the campaign: adapted SRD text (audit WP-07) */}
          <StatBlock name={sheet.name} data={data} locale={lang} dictionary={dictionary} />
          {sheet.source === 'srd' && <SrdNotice dictionary={dictionary} taken edition={data.edition} />}
        </DetailDrawer>
      )}
    </article>
  );
}
