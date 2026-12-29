/**
 * Actions tab of an NPC with a stat block: every entry as a tile with its
 * rolls and uses, the legendary counters above them (plan
 * 20261229_plan_npc_like_characters.md, phase 2).
 */
import { useMemo, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import type { RulesLabels } from '../../character/labels';
import RollButton from '../../character/sheet/RollButton';
import SearchAlias from '../../character/sheet/SearchAlias';
import { searchId, useSearchFilter } from '../../character/sheet/searchContext';
import type { CreatureEntryTerms } from '../../character/sheet/searchIndex';
import { Uses } from '../../play/PlayPanel';
import type { Change } from '../../play/usePlayState';
import type { Roller } from '../../play/useRoller';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import '../../../i18n/parts/vocabulary';
import { activeBlock, allResting, withUse, type BlockWeapons } from '../../../lib/npcs/blockUses';
import { entryKey } from '../../../lib/npcs/gearFill';
import type { WeaponAttack } from '../../../lib/play/attacks';
import { entryAttack, legendaryLimits, limitedEntries, limitIn, setInLair, setUsed, spendLegendary, startTurn, usesOf, type LimitedEntry, type NpcStatBlockPlay } from '../../../lib/npcs/statBlock';
import { localDice } from '../../../lib/play/dice';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import type { MonsterSection, NpcBlock, NpcBlockEntry } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { formatMeasure } from '../../../lib/ui/units';
import '../../../styles/play.css';

/** As at the table: what it can do on its turn comes before what always holds */
const SECTIONS = ['actions', 'bonusActions', 'reactions', 'legendaryActions', 'traits'] as const satisfies readonly MonsterSection[];

/** An entry name without its usage note: "Fire Breath (Recharge 5–6)" becomes "Fire Breath" */
const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');
const signed = (value: number) => (value >= 0 ? `+${value}` : `-${Math.abs(value)}`);

/** What the sheet's search finds in this tab */
export const blockEntries = (data: NpcBlock, withResting: boolean): CreatureEntryTerms[] =>
  SECTIONS.flatMap((section) => (data.sections[section]?.entries ?? []).flatMap((entry, index) => (withResting || entry.use !== 'rest' ? [{ key: entryKey(section, index), section, name: entry.name }] : [])));

const ownKey = (ref: string) => `item:${ref}`;

/** The same for weapons from the inventory */
export const ownEntries = ({ own }: BlockWeapons, nameOf: (ref: string) => LocalizedText | undefined): CreatureEntryTerms[] => own.flatMap(({ ref }) => {
  const name = nameOf(ref);
  return name ? [{ key: ownKey(ref), section: 'actions' as const, name }] : [];
});

export default function NpcBlockActions({
  data,
  weaponless,
  state,
  update,
  enabled,
  roller,
  name: npcName,
  weapons,
  onUses,
  labels,
  dictionary,
  lang,
}: {
  /** With what rests; `onUses` null: only what doesn't */
  data: NpcBlock;
  /** Items the NPC had and has no more: attacks with them stay usable, only marked */
  weaponless: ReadonlySet<string>;
  state: NpcStatBlockPlay;
  update: (next: Change<NpcStatBlockPlay>) => void;
  enabled: boolean;
  roller: Roller;
  name: string;
  /** Attacks with what the NPC carries */
  weapons: BlockWeapons;
  /** DM roles: stores what rests and which attacks have the values of their weapon */
  onUses: ((data: NpcBlock) => void) | null;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
}) {
  const n = dictionary.npcPage;
  const [editing, setEditing] = useState(false);
  const active = useMemo(() => activeBlock(data), [data]);
  const s = dictionary.npcs.statBlock;
  const p = dictionary.characters.play;
  const visible = useSearchFilter();
  const text = (value: LocalizedText | undefined) => (value ? localize(value, lang, ['en']) : '');
  const limited = useMemo(() => new Map(limitedEntries(active).map((entry) => [entry.entry, entry])), [active]);
  const limits = useMemo(() => legendaryLimits(active), [active]);
  const recharges = [...limited.values()].filter((entry) => entry.limit.kind === 'recharge');
  const inLair = state.inLair === true;
  const hasLair = Boolean(limits.actions?.lair || limits.resistances?.lair);

  /** Rolls a d6 for a spent Recharge entry; true when it is regained */
  const recharged = (entry: LimitedEntry): boolean => {
    if (entry.limit.kind !== 'recharge' || !state.used?.[entry.key]) return false;
    const name = plainName(text(entry.entry.name));
    const roll = roller.formula('dice', formatMessage(s.rechargeRoll, { name }), '1d6');
    if (!roll) return false;
    const success = roll.total >= entry.limit.min;
    showToast(formatMessage(success ? s.recharged : s.notRecharged, { name, roll: roll.total }), success ? 'success' : 'info');
    return success;
  };
  const regain = (entries: readonly LimitedEntry[], start: (now: NpcStatBlockPlay) => NpcStatBlockPlay = (now) => now) => {
    const back = entries.filter(recharged);
    update((now) => back.reduce((next, entry) => setUsed(next, entry.key, 0, entry.limit), start(now)));
  };
  const limitLabel = ({ limit }: LimitedEntry) =>
    limit.kind === 'recharge' ? formatMessage(s.recharge, { range: limit.min === 6 ? '6' : `${limit.min}–6` }) : limit.kind === 'rest' ? s.afterRest : formatMessage(s.perDay, { count: limit.uses });

  const counter = (kind: 'legendaryActions' | 'legendaryResistances', max: number, label: string, name: string, hint: string): ReactNode => {
    const spent = Math.min(max, state[kind] ?? 0);
    return (
      <div className="space-y-2">
        <p className="text-xs font-semibold text-fg-secondary">{formatMessage(label, { left: max - spent, max })}</p>
        <Uses name={name} count={max} spent={spent} onSpent={(next) => enabled && update((now) => spendLegendary(now, kind, max, next - (now[kind] ?? 0)))} t={p} />
        <p className="text-2xs text-fg-muted">{hint}</p>
      </div>
    );
  };

  const attackRolls = (name: string, attack: { toHit: number; damage: string | null; percent?: number }) => {
    const [hit, damage] = [formatMessage(p.attackLabel, { weapon: name }), formatMessage(p.damageLabel, { weapon: name })];
    const dice = attack.damage;
    return (
      <span className="flex shrink-0 items-center gap-2">
        <RollButton enabled label={hit} rollLabel={p.roll} onRoll={() => roller.d20('attack', hit, attack.toHit)}>
          {signed(attack.toHit)}
        </RollButton>
        {dice && (
          <RollButton enabled label={damage} rollLabel={p.roll} onRoll={() => roller.formula('damage', damage, dice, { percent: attack.percent ?? 100 })} muted>
            {localDice(dice, dictionary.characters.rolls)}
          </RollButton>
        )}
      </span>
    );
  };

  const rollsOf = ({ attackBonus, damage, damagePercent }: WeaponAttack) => ({ toHit: attackBonus, damage, percent: damagePercent });
  const measure = (feet: number) => formatMeasure(feet, 'foot', lang);
  /** How a weapon attacks, in place of the stat block's text */
  const weaponText = ({ reach, distance, damageType, versatile }: WeaponAttack): string => {
    const [near, far] = (distance ?? []).map(measure);
    return [
      formatMessage(reach ? (distance ? n.weaponThrown : n.weaponMelee) : n.weaponRanged, { reach: reach ? measure(reach) : '', near: near ?? '', far: far ?? '' }),
      formatMessage(n.weaponDamage, { type: dictionary.vocabulary.damageTypes[damageType] }),
      ...(versatile ? [formatMessage(n.weaponVersatile, { dice: localDice(versatile, dictionary.characters.rolls) })] : []),
    ].join(' ');
  };
  const shortValues = ({ toHit, damage }: { toHit: number; damage: string | null }) => [signed(toHit), ...(damage ? [localDice(damage, dictionary.characters.rolls)] : [])].join(', ');

  const ownTiles = weapons.own.map((attack) => {
    const weapon = labels.entry('item', attack.ref);
    return visible(searchId.entry(ownKey(attack.ref))) ? (
      <li key={`${attack.ref}|${attack.condition ?? ''}`} className="realm-tile min-w-0 space-y-2 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h4 className="min-w-0 font-semibold text-heading">
            {weapon}
            <Tag className="ml-2">
              <Icon name="backpack" />
              {n.fromInventory}
            </Tag>
          </h4>
          {attackRolls(weapon, rollsOf(attack))}
        </div>
        <p className="text-xs leading-relaxed text-fg-secondary">{editing ? formatMessage(n.fromInventoryHint, { name: npcName }) : weaponText(attack)}</p>
      </li>
    ) : null;
  });
  const sections = SECTIONS.map((section) => {
    const entries = (data.sections[section]?.entries ?? [])
      .map((entry, index) => ({ entry, key: entryKey(section, index), rests: entry.use === 'rest' }))
      .filter(({ key, rests }) => (onUses || !rests) && visible(searchId.entry(key)));
    // While nothing is changed, what rests stands last
    if (!editing) entries.sort((a, b) => Number(a.rests) - Number(b.rests));
    return { section, entries, own: section === 'actions' ? ownTiles.filter(Boolean) : [] };
  }).filter(({ entries, own }) => entries.length + own.length > 0);

  const editTile = (entry: NpcBlockEntry, key: string, name: string, attack: ReturnType<typeof entryAttack>) => {
    const weapon = weapons.linked.get(key);
    const rests = entry.use === 'rest';
    return (
      <li key={key} className={`realm-tile min-w-0 space-y-3 p-4 ${rests ? 'border-dashed' : ''}`}>
        <div className="flex items-start justify-between gap-2">
          <h4 className={`min-w-0 font-semibold ${rests ? 'text-fg-muted' : 'text-heading'}`}>{name}</h4>
          <Toggle checked={!rests} onChange={(on) => onUses?.(withUse(data, key, on ? undefined : 'rest'))} ariaLabel={formatMessage(n.useEntry, { name })} />
        </div>
        {rests && <p className="text-xs text-fg-muted">{n.restingHint}</p>}
        {weapon && attack && (weapon.held || entry.use === 'weapon') && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-fg-secondary">{n.valuesFrom}</span>
              <SegmentedControl
                label={formatMessage(n.valuesFromLabel, { name })}
                options={[
                  { value: 'block', label: n.valuesFromBlock },
                  { value: 'weapon', label: n.valuesFromWeapon },
                ]}
                value={entry.use === 'weapon' ? 'weapon' : 'block'}
                onChange={(from) => onUses?.(withUse(data, key, from === 'weapon' ? 'weapon' : undefined))}
              />
            </div>
            <dl className="text-xs text-fg-secondary">
              {[
                { id: 'block', label: n.valuesFromBlock, values: shortValues(attack), on: entry.use !== 'weapon' },
                { id: 'weapon', label: n.valuesFromWeapon, values: shortValues(rollsOf(weapon.attack)), on: entry.use === 'weapon' },
              ].map(({ id, label, values, on }) => (
                <div key={id} className={`flex gap-2 ${on ? 'font-semibold text-heading' : ''}`}>
                  <dt>{label}:</dt>
                  <dd className="font-mono">{values}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </li>
    );
  };

  const tile = ({ entry, key, rests }: (typeof sections)[number]['entries'][number]) => {
    const limit = limited.get(entry);
    const attack = entryAttack(entry);
    const weapon = entry.use === 'weapon' ? weapons.linked.get(key)?.attack : undefined;
    const name = limit ? plainName(text(entry.name)) : text(entry.name);
    if (editing) return editTile(entry, key, name, attack);
    const rolls = weapon ? rollsOf(weapon) : attack;
    const spent = limit ? Math.min(usesOf(limit.limit), state.used?.[limit.key] ?? 0) : 0;
    return (
      <li key={key} className={`realm-tile min-w-0 space-y-2 p-4 ${rests ? 'border-dashed' : ''}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h4 className={`min-w-0 font-semibold ${rests ? 'text-fg-muted' : 'text-heading'}`}>
            {name}
            <SearchAlias id={searchId.entry(key)} />
            {rests && <Tag className="ml-2">{n.resting}</Tag>}
            {!rests && weaponless.has(key) && (
              <Tag variant="warning" className="ml-2">
                {dictionary.npcPage.weaponMissing}
              </Tag>
            )}
          </h4>
          {!rests && rolls && attackRolls(name, rolls)}
        </div>
        {limit && (
          <div className="flex flex-wrap items-center gap-2">
            <Uses name={name} count={usesOf(limit.limit)} spent={spent} onSpent={(next) => enabled && update((now) => setUsed(now, limit.key, next, limit.limit))} t={p} />
            <span className="text-2xs text-fg-muted">{limitLabel(limit)}</span>
            {enabled && limit.limit.kind === 'recharge' && spent > 0 && (
              <Button variant="ghost" size="sm" icon="dices" onClick={() => regain([limit])}>
                {s.rollRecharge}
              </Button>
            )}
          </div>
        )}
        {weapon ? <p className="text-xs leading-relaxed text-fg-secondary">{weaponText(weapon)}</p> : <RulesText text={text(entry.text)} className={rests ? 'opacity-70' : undefined} />}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      {(limits.actions || limits.resistances) && (
        <section className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-4" aria-label={s.legendary}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-serif font-bold text-heading">{s.legendary}</h3>
            {hasLair && <Toggle checked={inLair} onChange={(on) => update((now) => setInLair(now, on))} label={s.inLair} disabled={!enabled} />}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {limits.actions && counter('legendaryActions', limitIn(limits.actions, inLair), s.legendaryActions, s.legendaryActionsName, s.legendaryActionsHint)}
            {limits.resistances && counter('legendaryResistances', limitIn(limits.resistances, inLair), s.legendaryResistances, s.legendaryResistancesName, s.legendaryResistancesHint)}
          </div>
        </section>
      )}
      {enabled && (limits.actions || recharges.length > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={() => regain(recharges, startTurn)}>
            {s.startTurn}
          </Button>
          {limited.size > 0 && <p className="min-w-0 flex-1 basis-60 text-2xs text-fg-muted">{s.limitedHint}</p>}
        </div>
      )}
      {sections.map(({ section, entries, own }, place) => {
        const intro = text(active.sections[section]?.intro);
        const firstResting = entries.findIndex(({ rests }) => rests);
        const ownAt = editing || firstResting < 0 ? entries.length : firstResting;
        return (
          <section key={section} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-serif font-bold text-heading">{dictionary.statBlock.sections[section]}</h3>
              {onUses && place === 0 && (
                <div className="flex flex-wrap gap-2">
                  {editing ? (
                    <>
                      <Button variant="ghost" size="sm" icon="circle-pause" onClick={() => onUses(allResting(data))}>
                        {n.restAll}
                      </Button>
                      <Button variant="primary" size="sm" icon="check" onClick={() => setEditing(false)}>
                        {n.usesDone}
                      </Button>
                    </>
                  ) : (
                    <Button variant="secondary" size="sm" icon="swords" onClick={() => setEditing(true)}>
                      {n.editUses}
                    </Button>
                  )}
                </div>
              )}
            </div>
            {intro && <RulesText text={intro} />}
            <ul className="grid gap-3 md:grid-cols-2">
              {[
                ...entries.slice(0, ownAt).map(tile),
                ...own,
                ...entries.slice(ownAt).map(tile),
              ]}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
