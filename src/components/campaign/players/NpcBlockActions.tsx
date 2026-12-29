/**
 * Actions tab of an NPC with a stat block: every entry as a tile with its
 * rolls and uses, the legendary counters above them (plan
 * 20261229_plan_npc_like_characters.md, phase 2).
 */
import { useMemo, type ReactNode } from 'react';
import Button from '../../base/Button';
import RulesText from '../../base/RulesText';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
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
import { gearRef } from '../../../lib/npcs/creatureGear';
import { entryAttack, legendaryLimits, limitedEntries, limitIn, setInLair, setUsed, spendLegendary, startTurn, usesOf, type LimitedEntry, type NpcStatBlockPlay } from '../../../lib/npcs/statBlock';
import { localDice } from '../../../lib/play/dice';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import type { MonsterData, MonsterSection } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/play.css';

/** As at the table: what it can do on its turn comes before what always holds */
const SECTIONS = ['actions', 'bonusActions', 'reactions', 'legendaryActions', 'traits'] as const satisfies readonly MonsterSection[];

/** An entry name without its usage note: "Fire Breath (Recharge 5–6)" becomes "Fire Breath" */
const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');
const signed = (value: number) => (value >= 0 ? `+${value}` : `-${Math.abs(value)}`);
const entryKey = (section: MonsterSection, index: number) => `${section}:${index}`;

/** What the sheet's search finds in this tab */
export const blockEntries = (data: MonsterData): CreatureEntryTerms[] => SECTIONS.flatMap((section) => (data.sections[section]?.entries ?? []).map((entry, index) => ({ key: entryKey(section, index), section, name: entry.name })));

export default function NpcBlockActions({
  data,
  gone,
  state,
  update,
  enabled,
  roller,
  dictionary,
  lang,
}: {
  data: MonsterData;
  /** Items the NPC had and has no more: attacks with them stay usable, only marked */
  gone: ReadonlySet<string>;
  state: NpcStatBlockPlay;
  update: (next: Change<NpcStatBlockPlay>) => void;
  enabled: boolean;
  roller: Roller;
  dictionary: TranslationDictionary;
  lang: string;
}) {
  const s = dictionary.npcs.statBlock;
  const p = dictionary.characters.play;
  const visible = useSearchFilter();
  const text = (value: LocalizedText | undefined) => (value ? localize(value, lang, ['en']) : '');
  const limited = useMemo(() => new Map(limitedEntries(data).map((entry) => [entry.entry, entry])), [data]);
  const limits = useMemo(() => legendaryLimits(data), [data]);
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

  const attackRolls = (name: string, attack: NonNullable<ReturnType<typeof entryAttack>>) => {
    const [hit, damage] = [formatMessage(p.attackLabel, { weapon: name }), formatMessage(p.damageLabel, { weapon: name })];
    const dice = attack.damage;
    return (
      <span className="flex shrink-0 items-center gap-2">
        <RollButton enabled label={hit} rollLabel={p.roll} onRoll={() => roller.d20('attack', hit, attack.toHit)}>
          {signed(attack.toHit)}
        </RollButton>
        {dice && (
          <RollButton enabled label={damage} rollLabel={p.roll} onRoll={() => roller.formula('damage', damage, dice)} muted>
            {localDice(dice, dictionary.characters.rolls)}
          </RollButton>
        )}
      </span>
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
      {SECTIONS.map((section) => {
        const entries = (data.sections[section]?.entries ?? []).map((entry, index) => ({ entry, key: entryKey(section, index) })).filter(({ key }) => visible(searchId.entry(key)));
        if (entries.length === 0) return null;
        const intro = text(data.sections[section]?.intro);
        return (
          <section key={section} className="space-y-2">
            <h3 className="font-serif font-bold text-heading">{dictionary.statBlock.sections[section]}</h3>
            {intro && <RulesText text={intro} />}
            <ul className="grid gap-3 md:grid-cols-2">
              {entries.map(({ entry, key }) => {
                const limit = limited.get(entry);
                const attack = entryAttack(entry);
                const name = limit ? plainName(text(entry.name)) : text(entry.name);
                const spent = limit ? Math.min(usesOf(limit.limit), state.used?.[limit.key] ?? 0) : 0;
                return (
                  <li key={key} className="realm-tile min-w-0 space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="min-w-0 font-semibold text-heading">
                        {name}
                        <SearchAlias id={searchId.entry(key)} />
                        {entry.item && gone.has(gearRef(entry.item)) && (
                          <Tag variant="warning" className="ml-2">
                            {dictionary.npcPage.weaponMissing}
                          </Tag>
                        )}
                      </h4>
                      {attack && attackRolls(name, attack)}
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
                    <RulesText text={text(entry.text)} />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
