/**
 * Attacks in the Actions tab: one row per weapon line (redesign, stage 6).
 * - Weapons other than the Unarmed Strike attack only while held: "Take in
 *   hand" puts them where there is room; the three dots choose the hands
 *   (main, off or both, as the weapon allows: One-handed, Two-handed such as
 *   bows and crossbows, or Versatile) or put it away.
 * - A click on the attack rolls it, then the damage can be rolled (critical
 *   after a natural 20).
 * - Ammunition has rows of its own with how much is left; each attack takes a
 *   piece (useShots.ts). Without any they still shoot, after a hint.
 * - With item conditions, a stroke below the picture shows the condition; a
 *   broken weapon is greyed out and can't be held.
 * - The row opens the weapon's rules (properties, mastery, range, description).
 * Without a play state (read-only sheets) the rows only roll.
 */
import Icon from '../../base/Icon';
import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import { later } from '../../base/Later';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import RulesText from '../../base/RulesText';
import { InfoMarker } from './InfoDot';
import Button from '../../base/Button';
import ActionMenu from '../../base/ActionMenu';
import SrdAvatar from '../../base/SrdAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import { pageLocale } from '../../../i18n/load';
import '../../../i18n/parts/ammunition';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/sheetInfo';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { UNARMED_STRIKE, weaponAttacks, type WeaponAttack } from '../../../lib/play/attacks';
import { equip, handednessOf, setGrip, unequip, type Equipped, type ItemLike } from '../../../lib/play/equipment';
import { conditionLevel, stageName } from '../../../lib/items/conditions';
import { entryImage } from '../../../lib/srd/entryImage';
import type { SrdImage } from '../../../lib/srd/overrides';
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
import { useWearerCheck } from '../wearer';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter, useSearching } from './searchContext';
import { useSheetFight } from '../../play/SheetFight';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

// Explains the mastery and the properties, once details open
const WeaponTerms = later(() => import('../../terms/WeaponTerms'), { spinner: true });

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
  const wearers = useWearerCheck(dictionary);
  const fight = useSheetFight();
  const recover = ledger?.recover;
  /** Without shots fired with nothing left: they took nothing, so there is nothing to look for */
  const counted = useMemo(() => (ledger ? changesInForce(sheet.equipment, ledger) : []), [ledger, sheet.equipment]);
  // One bow or three: the arrows are looked for once
  const spentKinds = [...new Map(all.flatMap(({ ref }) => ammoOf(ref) ?? []).map((ammo) => [ammo.ref, ammo])).values()];
  const searching = useSearching();
  const counting = searching ? [] : spentKinds;
  const imageOf = (ref: string): SrdImage | null => {
    const item = ref === UNARMED_STRIKE ? null : itemOf(ref);
    return item ? entryImage(item) : null;
  };
  const [detail, setDetail] = useState<WeaponAttack | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const nameOf = (ref: string) => (ref === UNARMED_STRIKE ? play.unarmedStrike : labels.entry('item', ref));

  return (
    <section>
      <h3 className={heading}>{play.attacks}</h3>
      {ledger && recover && !fight && (
        <SpentAmmo ammo={spentKinds} ledger={{ changes: counted, undo: ledger.undo, recover }} texts={dictionary.ammunition} conditionOf={(ref) => carried.find((line) => line.item === ref)?.condition} />
      )}
      <ul className="realm-surface realm-list-rule px-3">
        {attacks.map((attack) => (
          <WeaponCard
            key={`${attack.ref}|${attack.condition ?? ''}`}
            attack={attack}
            labels={labels}
            dictionary={dictionary}
            roller={roller}
            wield={wield}
            lock={attack.ref === UNARMED_STRIKE ? null : wearers.lock(itemOf(attack.ref))}
            itemOf={itemOf}
            image={imageOf(attack.ref)}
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
      {counting.length > 0 && (
        <ul className="realm-surface realm-list-rule mt-3 px-3">
          {counting.map((ammo) => (
            <AmmoRow key={ammo.ref} ammo={ammo} left={shots.left(ammo.ref)} image={imageOf(ammo.ref)} texts={dictionary.ammunition} />
          ))}
        </ul>
      )}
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
  lock,
  itemOf,
  image,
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
  /** Whom it fits, where that isn't this character: it can't be taken in hand, only stay there */
  lock: string | null;
  itemOf: (ref: string) => ItemLike;
  image: SrdImage | null;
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
  // It doesn't fit this character; in hand already, it may still change hands
  const locked = mustHold && hands === 'none' ? lock : null;
  const blocked = attack.unusable ? conditionTexts.unusable : locked ? locked : mustHold && hands === 'none' ? play.holdToAttack : null;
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

  const attackValue = labels.modifier(attack.attackBonus);
  const damageValue = localDice(damage, rolls);
  const facts = [
    hands === 'none' && !unarmed && wield ? `${damageValue} ${damageType}` : damageType,
    handedText,
    wield && !unarmed ? play.hands[hands] : null,
    !attack.proficient ? play.notProficient : null,
  ];
  /** Where there is room: the main hand, then the off hand; with both full it takes the main hand */
  const take = () => hold(handed === 'two' ? 'both' : wield?.equipped.mainHand && !wield.equipped.offHand && wield.equipped.mainHand.grip !== 'two' && handednessOf(itemOf(wield.equipped.mainHand.ref)) !== 'two' ? 'off' : 'main');

  return (
    <li className={`realm-weapon-card realm-cover${attack.unusable ? ' realm-unusable' : ''}`} data-entry={searchId.attack(attack.ref)}>
      <div className="flex items-start gap-3">
        <span className="realm-weapon-card__picture" role={stage ? 'img' : undefined} aria-label={stage ? formatMessage(conditionTexts.stageHouseRule, { stage }) : undefined} title={stage ? formatMessage(conditionTexts.stageHouseRule, { stage }) : undefined}>
          <SrdAvatar kind="item" image={image} size="md" shape="square" fallback={unarmed ? 'slot-gloves' : ranged ? 'crosshair' : 'slot-weapon'} />
          {level && <span className="realm-weapon-card__wear" data-kind={level.kind} style={{ '--cond-fill': `${Math.round(level.fraction * 100)}%`, '--need-level': level.kind === 'worn' ? Math.round(level.fraction * 100) : 100 } as CSSProperties} />}
        </span>
        <div className="min-w-0 flex-1">
          {/* The whole row opens the details; hands and rolls stay usable (.realm-cover__keep) */}
          <button type="button" className="realm-cover__open" aria-haspopup="dialog" aria-label={formatMessage(dictionary.sheetInfo.details, { name })} onClick={onDetails}>
            <span className="font-serif text-lg leading-tight font-semibold text-heading">{title}</span>
          </button>
          <SearchAlias id={searchId.attack(attack.ref)} />
          <p className="text-2xs text-fg-secondary">{facts.filter(Boolean).join(' · ')}</p>
          {attack.damagePercent < 100 && !attack.unusable && (
            <p className="flex items-center gap-1 text-2xs text-warning">
              <Icon name="warning" />
              {formatMessage(conditionTexts.damageReduced, { percent: attack.damagePercent, stage: stage ?? '' })}
            </p>
          )}
          {attack.conditionBonus && !attack.unusable && <p className="text-2xs text-accent">{formatMessage(conditionTexts.damageRaised, { bonus: attack.conditionBonus, stage: stage ?? '' })}</p>}
          {durability && <p className="text-2xs text-fg-muted">{formatMessage(dictionary.characters.equipment.durabilityText, durability)}</p>}
          {ammo && ammoLeft !== null && ammoState && ammoState !== 'enough' && (
            <Tag variant={ammoState === 'none' ? 'danger' : 'gold'} className="mt-1">
              {ammoState === 'none' && <Icon name="warning" />}
              {ammoText(words.ammo, ammo, ammoLeft)}
            </Tag>
          )}
        </div>
        <InfoMarker className="mt-1" />
        {mustHold && !locked && !attack.unusable && (
          <span className="realm-cover__keep -mr-2 -mt-1.5">
            <ActionMenu
              label={formatMessage(play.handsLabel, { weapon: title })}
              items={handOptions.map((value) => ({ id: value, label: value === 'none' ? play.putAway : play.hands[value], selected: value === hands, separated: value === 'none', onSelect: () => hold(value) }))}
            />
          </span>
        )}
      </div>

      {fight ? (
        <Button className="realm-cover__keep mt-1" size="sm" icon="swords" disabled={!!blocked} title={play.inFightHint} onClick={() => fight.act({ kind: 'attack', ref: attack.ref })}>
          {play.inFight}
        </Button>
      ) : (
        <div className="realm-weapon-card__rolls">
          <RollValue term={play.attack} value={attackValue} label={formatMessage(ammoState === 'none' ? words.shootAnyway : play.rollAttack, { bonus: attackValue })} onRoll={roller && !blocked ? rollAttack : undefined} />
          {mustHold && hands === 'none' && !locked && !attack.unusable ? (
            <Button className="realm-cover__keep" size="sm" onClick={take}>
              {play.takeInHand}
            </Button>
          ) : (
            <RollValue
              term={rolled?.critical ? play.critical : play.damage}
              value={damageValue}
              label={formatMessage(rolled?.critical ? play.rollCritical : play.rollDamage, { dice: damageValue })}
              onRoll={roller && rolled ? rollDamage : undefined}
              ready={rolled !== null}
            />
          )}
        </div>
      )}
      {rolled && !fight && (
        <p className="text-center text-2xs text-fg-muted" role="status">
          {formatMessage(play.rolledAttack, { total: rolled.total })}
        </p>
      )}
      {(attack.unusable || locked) && <p className="text-2xs text-fg-muted">{blocked}</p>}
      {!blocked && ammoState === 'none' && roller && !fight && <p className="text-2xs text-fg-muted">{words.noAmmo}</p>}
    </li>
  );
}

/** Attack or damage: the word small, the value large; a button while it can be rolled */
function RollValue({ term, value, label, onRoll, ready = false }: { term: string; value: string; label: string; onRoll?: () => void; ready?: boolean }) {
  const inner = (
    <>
      <span className="text-2xs text-fg-secondary">{term}</span> <span className="realm-num text-xl font-semibold">{value}</span>
    </>
  );
  if (!onRoll) return <span className="realm-weapon-card__roll">{inner}</span>;
  return (
    <button type="button" className="realm-weapon-card__roll realm-rollable realm-cover__keep" data-ready={ready || undefined} aria-label={label} onClick={onRoll}>
      {inner}
    </button>
  );
}

/** Ammunition of the weapons, with what is left */
function AmmoRow({ ammo, left, image, texts }: { ammo: Ammo; left: number; image: SrdImage | null; texts: TranslationDictionary['ammunition'] }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="realm-weapon-card__picture" aria-hidden="true">
        <SrdAvatar kind="item" image={image} size="md" shape="square" fallback="crosshair" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-serif text-lg leading-tight font-semibold text-heading">{ammo.name}</span>
        <span className="block text-2xs text-fg-secondary">{texts.countsDown}</span>
      </span>
      <span className="realm-num text-xl font-semibold">{left}</span>
    </li>
  );
}

/** Rules of a weapon: values, properties with their rules, mastery and the item text */
function WeaponDetails({ attack, sheet, content, labels, dictionary }: { attack: WeaponAttack; sheet: CharacterSheet; content: RulesContent; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const info = dictionary.sheetInfo;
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
      <AiStageTag labels={dictionary.aiMark} marked={item?.ai} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-fg-muted">{term}</dt>
            <dd className="font-mono font-semibold text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      {!weapon && <p className="text-sm text-fg-secondary">{w.unarmed}</p>}
      {weapon && <WeaponTerms weapon={attack.ref} sheet={sheet} content={content} dictionary={dictionary} locale={pageLocale()} />}
      {item && labels.text(item.description) && (
        <div className="border-t border-line-subtle pt-3">
          <RulesText text={labels.text(item.description)} />
        </div>
      )}
    </div>
  );
}
