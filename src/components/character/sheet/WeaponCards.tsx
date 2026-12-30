/**
 * Attacks in the Actions tab: one card per weapon line.
 * - Weapons other than the Unarmed Strike attack only while held: the card
 *   chooses the hands (main, off or both, as the weapon allows: One-handed,
 *   Two-handed such as bows and crossbows, or Versatile) or puts it away.
 * - "Roll attack", then "Roll damage" (critical after a natural 20).
 * - Weapons with the Ammunition property show how much is left; each attack
 *   takes a piece (useShots.ts). Without any they still shoot, after a hint.
 * - With item conditions, a ring around the icon shows the condition; a
 *   broken weapon is greyed out and can't be held.
 * - A small "i" at the top right opens the weapon's rules (properties,
 *   mastery, range, description).
 * Without a play state (read-only sheets) the cards only roll.
 */
import Icon from '../../base/Icon';
import { useCallback, useMemo, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import RulesText from '../../base/RulesText';
import { InfoMarker } from './InfoDot';
import Button from '../../base/Button';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/ammunition';
import '../../../i18n/parts/assistant';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { UNARMED_STRIKE, weaponAttacks, type WeaponAttack } from '../../../lib/play/attacks';
import { equip, handednessOf, setGrip, unequip, type Equipped, type ItemLike } from '../../../lib/play/equipment';
import { conditionLevel, stageName } from '../../../lib/items/conditions';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import { localDice } from '../../../lib/play/dice';
import { weaponFacts } from '../../content/valueFacts';
import Tag from '../../base/Tag';
import { ammoLevel, changesInForce } from '../../../lib/play/ammunition';
import type { InventoryLedgerView } from '../useInventoryLedger';
import SpentAmmo from './SpentAmmo';
import { ammoText, useShots, type Ammo } from './useShots';
import type { RulesLabels } from '../labels';
import { useItemCareContext } from '../useItemCare';
import ConditionRing from './ConditionRing';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter } from './searchContext';
import { useSheetFight } from '../../play/SheetFight';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

type Hands = 'none' | 'main' | 'off' | 'both';

/** Uses left in the current stage, for the ring */
const stageWear = (durability: { stageLeft: number; stageTotal: number } | null | undefined) => (durability ? { left: durability.stageLeft, total: durability.stageTotal } : null);

interface WeaponCardsProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  heading: string;
  /** Worn items and their setter; without it weapons need not be held */
  wield?: { equipped: Equipped; onChange: (next: Equipped) => void };
  /** The campaign's inventory, which shots take their ammunition from; null while there is none */
  ledger?: InventoryLedgerView | null;
}

export default function WeaponCards({ sheet, content, labels, dictionary, roller, heading, wield, ledger = null }: WeaponCardsProps) {
  const play = dictionary.characters.play;
  const visible = useSearchFilter();
  const care = useItemCareContext();
  const stages = sheet.itemConditions?.stages ?? [];
  const itemOf = (ref: string) => content.get('item', ref);
  const carried = sheet.carried ?? sheet.equipment.items;
  const heldOf = (ref: string, condition?: string) =>
    carried.filter((line) => line.item === ref && (condition === undefined || (line.condition ?? null) === (condition ?? null))).reduce((sum, line) => sum + line.quantity, 0);
  const shots = useShots(carried, ledger, dictionary.ammunition);
  const ammoOf = (ref: string): Ammo | null => {
    const weapon = ref === UNARMED_STRIKE ? undefined : itemOf(ref)?.data.weapon;
    const slug = weapon?.properties.includes('ammunition') ? weapon.ammunition : undefined;
    const ammo = slug && content.resolve('item', slug);
    return slug && ammo ? { slug, ref: ammo, name: labels.entry('item', ammo) } : null;
  };
  const all = weaponAttacks(sheet, content);
  const attacks = all.filter((attack) => visible(searchId.attack(attack.ref)));
  const fight = useSheetFight();
  const recover = ledger?.recover;
  /** Without shots fired with nothing left: they took nothing, so there is nothing to look for */
  const counted = useMemo(() => (ledger ? changesInForce(sheet.equipment, ledger) : []), [ledger, sheet.equipment]);
  // One bow or three: the arrows are looked for once
  const spentKinds = [...new Map(all.flatMap(({ ref }) => ammoOf(ref) ?? []).map((ammo) => [ammo.ref, ammo])).values()];
  const [detail, setDetail] = useState<WeaponAttack | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const nameOf = (ref: string) => (ref === UNARMED_STRIKE ? play.unarmedStrike : labels.entry('item', ref));

  return (
    <section>
      <h3 className={heading}>{play.attacks}</h3>
      {ledger && recover && !fight && (
        <SpentAmmo ammo={spentKinds} ledger={{ changes: counted, undo: ledger.undo, recover }} t={dictionary.ammunition} conditionOf={(ref) => carried.find((line) => line.item === ref)?.condition} />
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {attacks.map((attack) => (
          <WeaponCard
            key={`${attack.ref}|${attack.condition ?? ''}`}
            attack={attack}
            labels={labels}
            dictionary={dictionary}
            roller={roller}
            wield={wield}
            itemOf={itemOf}
            held={attack.ref === UNARMED_STRIKE ? 1 : Math.max(1, heldOf(attack.ref, attack.condition))}
            ammo={ammoOf(attack.ref)}
            shots={shots}
            stageLabel={(id) => {
              const stage = stages.find((entry) => entry.id === id);
              return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
            }}
            level={stages.length > 0 && attack.ref !== UNARMED_STRIKE ? conditionLevel(stages, attack.condition, stageWear(care?.durability(attack.ref, attack.condition))) : null}
            durability={attack.ref !== UNARMED_STRIKE ? (care?.durability(attack.ref, attack.condition) ?? null) : null}
            onUsed={(fumble) => attack.ref !== UNARMED_STRIKE && care?.weaponUsed(attack.ref, attack.condition, fumble)}
            onDetails={() => setDetail(attack)}
          />
        ))}
      </ul>
      <DetailDrawer open={detail !== null} title={detail ? nameOf(detail.ref) : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && <WeaponDetails attack={detail} sheet={sheet} content={content} labels={labels} dictionary={dictionary} />}
      </DetailDrawer>
    </section>
  );
}

function WeaponCard({
  attack,
  labels,
  dictionary,
  roller,
  wield,
  itemOf,
  held,
  ammo,
  shots,
  stageLabel,
  level,
  durability,
  onUsed,
  onDetails,
}: {
  attack: WeaponAttack;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  wield?: WeaponCardsProps['wield'];
  itemOf: (ref: string) => ItemLike;
  held: number;
  /** The ammunition the weapon needs, as the campaign's content resolves it */
  ammo: Ammo | null;
  shots: ReturnType<typeof useShots>;
  stageLabel: (id: string) => string | null;
  level: ReturnType<typeof conditionLevel>;
  durability: { left: number; total: number } | null;
  onUsed: (fumble: boolean) => void;
  onDetails: () => void;
}) {
  const play = dictionary.characters.play;
  const words = dictionary.ammunition;
  // While the character fights, the fight's panel rolls its attacks (S2)
  const fight = useSheetFight();
  const rolls = dictionary.characters.rolls;
  const conditionTexts = dictionary.itemConditions;
  // The last attack roll of this card: damage follows it (critical after a natural 20)
  const [rolled, setRolled] = useState<{ total: number; critical: boolean } | null>(null);
  const unarmed = attack.ref === UNARMED_STRIKE;
  const item = unarmed ? null : itemOf(attack.ref);
  const weapon = item?.data.weapon;
  const name = unarmed ? play.unarmedStrike : labels.entry('item', attack.ref);
  const stage = attack.condition ? stageLabel(attack.condition) : null;
  const title = stage ? `${name} (${stage})` : name;
  const handed = unarmed ? null : handednessOf(item);
  const ranged = weapon?.range === 'ranged';

  // Where it is held
  const same = (worn: Equipped[keyof Equipped]) => !!worn && worn.ref === attack.ref && (worn.condition ?? null) === (attack.condition ?? null);
  const hands: Hands = !wield || unarmed ? 'none' : same(wield.equipped.mainHand) ? (handed === 'two' || wield.equipped.mainHand?.grip === 'two' ? 'both' : 'main') : same(wield.equipped.offHand) ? 'off' : 'none';
  const handOptions: Hands[] = handed === 'two' ? ['none', 'both'] : handed === 'versatile' ? ['none', 'main', 'off', 'both'] : ['none', 'main', 'off'];
  const hold = (next: Hands) => {
    if (!wield || unarmed) return;
    const line = { ref: attack.ref, ...(attack.condition ? { condition: attack.condition } : {}) };
    let equipped = wield.equipped;
    // Off the hand it is in first, so moving between hands doesn't keep it twice
    if (same(equipped.mainHand)) equipped = unequip(equipped, 'mainHand');
    if (same(equipped.offHand)) equipped = unequip(equipped, 'offHand');
    if (next === 'main') equipped = equip(equipped, 'mainHand', line, held, itemOf);
    if (next === 'off') equipped = equip(equipped, 'offHand', line, held, itemOf);
    if (next === 'both') equipped = equip(equipped, 'mainHand', handed === 'versatile' ? { ...line, grip: 'two' } : line, held, itemOf);
    if (next === 'main' && handed === 'versatile') equipped = setGrip(equipped, 'one');
    wield.onChange(equipped);
  };

  const ammoLeft = ammo ? shots.left(ammo.ref) : null;
  const ammoState = ammoLeft === null ? null : ammoLevel(ammoLeft);

  const mustHold = !!wield && !unarmed;
  const blocked = attack.unusable ? conditionTexts.unusable : mustHold && hands === 'none' ? play.holdToAttack : null;
  const twoHanded = hands === 'both' && handed === 'versatile' && attack.versatile;
  const damage = twoHanded ? attack.versatile! : attack.damage;
  const damageType = dictionary.vocabulary.damageTypes[attack.damageType];
  const handedText = handed ? play.handed[handed] : null;

  const rollAttack = () => {
    if (!roller || blocked) return;
    const entry = roller.d20('attack', formatMessage(play.attackLabel, { weapon: title }), attack.attackBonus);
    if (!entry) return;
    setRolled({ total: entry.total, critical: entry.natural === 'critical' });
    onUsed(entry.natural === 'fumble');
    if (ammo) shots.fire(ammo);
  };
  const rollDamage = () => {
    if (!roller || !rolled) return;
    const label = formatMessage(rolled.critical ? play.criticalDamageLabel : play.damageLabel, { weapon: title });
    roller.formula('damage', label, damage, { critical: rolled.critical, percent: attack.damagePercent });
    setRolled(null);
  };

  return (
    <li className={`realm-weapon-card realm-cover${attack.unusable ? ' realm-unusable' : ''}`} data-held={hands !== 'none' || unarmed || undefined}>
      <div className="flex items-start gap-3">
        <ConditionRing level={level} icon={unarmed ? 'slot-gloves' : ranged ? 'crosshair' : 'slot-weapon'} label={stage ? formatMessage(dictionary.itemConditions.stageHouseRule, { stage }) : undefined} />
        <div className="min-w-0 flex-1">
          {/* The whole card opens the details; hands and rolls stay usable (.realm-cover__keep) */}
          <button type="button" className="realm-cover__open text-sm text-fg" aria-haspopup="dialog" aria-label={formatMessage(dictionary.characters.info.details, { name })} onClick={onDetails}>
            <span className="font-semibold">{title}</span>
          </button>
          <SearchAlias id={searchId.attack(attack.ref)} />
          <p className="text-2xs text-fg-muted">
            {[handedText, `${localDice(damage, rolls)} ${damageType}`, !attack.proficient ? play.notProficient : null].filter(Boolean).join(' · ')}
          </p>
          {attack.damagePercent < 100 && !attack.unusable && (
            <p className="flex items-center gap-1 text-2xs text-warning">
              <Icon name="warning" />
              {formatMessage(conditionTexts.damageReduced, { percent: attack.damagePercent, stage: stage ?? '' })}
            </p>
          )}
          {attack.conditionBonus && !attack.unusable && <p className="text-2xs text-accent">{formatMessage(conditionTexts.damageRaised, { bonus: attack.conditionBonus, stage: stage ?? '' })}</p>}
          {durability && <p className="text-2xs text-fg-faint">{formatMessage(dictionary.characters.equipment.durabilityText, durability)}</p>}
          {ammo && ammoLeft !== null && (
            <Tag variant={ammoState === 'none' ? 'danger' : ammoState === 'low' ? 'gold' : 'neutral'} className="mt-1">
              {ammoState === 'none' && <Icon name="warning" />}
              {ammoText(words.ammo, ammo, ammoLeft)}
            </Tag>
          )}
        </div>
        <InfoMarker className="realm-info-dot--slide -mr-1 -mt-0.5 [--slide-gap:0.75rem]" />
      </div>

      {mustHold && (
        <SegmentedControl<Hands>
          label={formatMessage(play.handsLabel, { weapon: title })}
          value={hands}
          onChange={(next) => !attack.unusable && hold(next)}
          options={handOptions.map((value) => ({ value, label: play.hands[value] }))}
          className="realm-weapon-card__hands realm-cover__keep"
        />
      )}

      {fight ? (
        <div className="realm-cover__keep flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="swords" disabled={!!blocked} title={play.inFightHint} onClick={() => fight.act({ kind: 'attack', ref: attack.ref })}>
            {play.inFight}
          </Button>
        </div>
      ) : roller && (
        <div className="realm-cover__keep flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="dices" disabled={!!blocked} onClick={rollAttack}>
            {formatMessage(ammoState === 'none' ? words.shootAnyway : play.rollAttack, { bonus: labels.modifier(attack.attackBonus) })}
          </Button>
          <Button size="sm" variant={rolled?.critical ? 'primary' : 'secondary'} icon="swords" disabled={!rolled} onClick={rollDamage}>
            {formatMessage(rolled?.critical ? play.rollCritical : play.rollDamage, { dice: localDice(damage, rolls) })}
            {attack.damagePercent < 100 && ` (${attack.damagePercent}%)`}
          </Button>
          {rolled && <span className="text-2xs text-fg-muted">{formatMessage(play.rolledAttack, { total: rolled.total })}</span>}
        </div>
      )}
      {blocked ? <p className="text-2xs text-fg-muted">{blocked}</p> : ammoState === 'none' && roller && !fight && <p className="text-2xs text-fg-muted">{words.noAmmo}</p>}
    </li>
  );
}

/** Rules of a weapon: values, properties with their rules, mastery and the item text */
function WeaponDetails({ attack, sheet, content, labels, dictionary }: { attack: WeaponAttack; sheet: CharacterSheet; content: RulesContent; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const info = dictionary.characters.info;
  const w = info.weapon;
  const vocabulary = dictionary.vocabulary;
  const rolls = dictionary.characters.rolls;
  const item = attack.ref === UNARMED_STRIKE ? null : content.get('item', attack.ref);
  const weapon = item?.data.weapon;
  const stageEntry = attack.condition ? sheet.itemConditions?.stages.find((entry) => entry.id === attack.condition) : undefined;
  const stage = stageEntry ? stageName(stageEntry, dictionary.itemConditions.stages) : null;
  const rows: [string, string][] = [
    [dictionary.characters.play.attack, labels.modifier(attack.attackBonus)],
    ...(weapon ? weaponFacts(weapon, dictionary, undefined, attack) : [[vocabulary.values.damage, `${localDice(attack.damage, rolls)} ${vocabulary.damageTypes[attack.damageType]}`] as [string, string]]),
    ...(weapon ? [[w.category, dictionary.contentWizard.item.weaponCategories[weapon.category]] as [string, string]] : []),
    ...(stage ? [[dictionary.itemConditions.conditionHouseRule, stage] as [string, string]] : []),
    ...(attack.damagePercent < 100 ? [[vocabulary.values.damage, formatMessage(dictionary.itemConditions.damageAfter, { percent: attack.damagePercent })] as [string, string]] : []),
  ];
  return (
    <div className="space-y-4">
      <AiStageTag labels={dictionary.assistant} marked={item?.ai} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-fg-muted">{term}</dt>
            <dd className="font-mono font-semibold text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      {!weapon && <p className="text-sm text-fg-secondary">{w.unarmed}</p>}
      {weapon && weapon.properties.length > 0 && (
        <section className="space-y-2">
          <h4 className="text-2xs font-semibold text-fg-muted">{w.properties}</h4>
          <dl className="space-y-2 text-xs">
            {weapon.properties.map((property) => (
              <div key={property}>
                <dt className="font-semibold text-fg">{vocabulary.weaponProperties[property]}</dt>
                <dd className="text-fg-secondary">{w.propertyTexts[property]}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {weapon && (
        <section className="space-y-1">
          <h4 className="text-2xs font-semibold text-fg-muted">{w.mastery}</h4>
          <p className="text-xs font-semibold text-fg">{vocabulary.masteries[weapon.mastery]}</p>
          <p className="text-xs text-fg-secondary">{w.masteryTexts[weapon.mastery]}</p>
          <p className={`text-2xs ${sheet.weaponMasteries.includes(attack.ref) ? 'text-accent' : 'text-fg-muted'}`}>
            {sheet.weaponMasteries.includes(attack.ref) ? w.masteryKnown : w.masteryUnknown}
          </p>
        </section>
      )}
      {item && labels.text(item.description) && (
        <div className="border-t border-line-subtle pt-3">
          <RulesText text={labels.text(item.description)} />
        </div>
      )}
    </div>
  );
}
