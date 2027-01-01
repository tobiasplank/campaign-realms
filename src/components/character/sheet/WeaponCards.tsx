/**
 * Attacks in the Actions tab: one row per weapon line (redesign, stage 6).
 * - Weapons other than the Unarmed Strike attack only while held: "Take in
 *   hand" puts them where there is room; the three dots choose the hands
 *   (main, off or both, as the weapon allows: One-handed, Two-handed such as
 *   bows and crossbows, or Versatile) or put it away.
 * - A click on the attack rolls it, then the damage can be rolled (critical
 *   after a natural 20).
 * - Ammunition has rows of its own with how much is left; each attack takes a
 *   piece (useShots.ts). Without any they still shoot, after a hint. Where the
 *   campaign keeps no track of it (supplyRules.ts), nothing of this shows.
 * - With item conditions, a stroke below the picture shows the condition; a
 *   broken weapon is greyed out and can't be held.
 * - The row opens the weapon's rules (properties, mastery, range, description).
 * Without a play state (read-only sheets) the rows only roll.
 */
import Icon from '../../base/Icon';
import { useMemo, useState } from 'react';
import { later } from '../../base/Later';
import { InfoMarker } from './InfoDot';
import Button from '../../base/Button';
import ActionMenu from '../../base/ActionMenu';
import SrdAvatar from '../../base/SrdAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/ammunition';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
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
import Tag from '../../base/Tag';
import { ammoLevel, changesInForce } from '../../../lib/play/ammunition';
import { defaultCurrencyBook, type CurrencyBook } from '../../../lib/campaign/currency';
import type { InventoryLedgerView } from '../useInventoryLedger';
import SpentAmmo from './SpentAmmo';
import { ammoText, useShots, type Ammo } from './useShots';
import type { RulesLabels } from '../labels';
import { useItemCareContext, type ItemCare } from '../useItemCare';
import { useSupplies } from '../useSupplies';
import { useWearerCheck } from '../wearer';
import RollValue from './RollValue';
import SearchAlias from './SearchAlias';
import WearStroke from './WearStroke';
import { searchId, useSearchFilter, useSearching } from './searchContext';
import { useSheetFight } from '../../play/SheetFight';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

const WeaponWindow = later(() => import('./WeaponWindow'));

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
  const supplies = useSupplies();
  const ammoOf = (ref: string): Ammo | null => {
    if (!supplies.ammunition) return null;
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

  return (
    <section>
      <h3 className={heading}>{play.attacks}</h3>
      {ledger && recover && !fight && (
        <SpentAmmo ammo={spentKinds} ledger={{ changes: counted, undo: ledger.undo, recover }} t={dictionary.ammunition} conditionOf={(ref) => carried.find((line) => line.item === ref)?.condition} />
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
            sheet={sheet}
            content={content}
            care={care}
            book={ledger?.book ?? defaultCurrencyBook()}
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
  sheet,
  content,
  care,
  book,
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
  sheet: CharacterSheet;
  content: RulesContent;
  care: ItemCare | null;
  book: CurrencyBook;
}) {
  const play = dictionary.characters.play;
  const words = dictionary.ammunition;
  // While the character fights, the fight's panel rolls its attacks (S2)
  const fight = useSheetFight();
  const rolls = dictionary.characters.rolls;
  const conditionTexts = dictionary.itemConditions;
  // The last attack roll of this card: damage follows it (critical after a natural 20)
  const [rolled, setRolled] = useState<{ total: number; critical: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const unarmed = attack.ref === UNARMED_STRIKE;
  const item = unarmed ? null : itemOf(attack.ref);
  const weapon = item?.data.weapon;
  const name = unarmed ? play.unarmedStrike : labels.entry('item', attack.ref);
  const stage = attack.condition ? stageLabel(attack.condition) : null;
  // The usual stage goes without saying
  const title = stage && level?.kind !== 'full' ? `${name} (${stage})` : name;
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

  const picture = (
    <>
      <SrdAvatar kind="item" image={image} size="md" shape="square" fallback={unarmed ? 'slot-gloves' : ranged ? 'crosshair' : 'slot-weapon'} />
      {level && <WearStroke level={level} />}
    </>
  );
  /** It could attack, once a hand holds it */
  const ready = mustHold && hands === 'none' && !locked && !attack.unusable;
  /** What the window rolls next: the damage of an attack that was rolled, otherwise the attack */
  const next = fight
    ? { label: play.inFight, run: () => fight.act({ kind: 'attack', ref: attack.ref }) }
    : !roller
      ? null
      : rolled
        ? { label: formatMessage(rolled.critical ? play.rollCritical : play.rollDamage, { dice: damageValue }), run: rollDamage }
        : { label: formatMessage(ammoState === 'none' ? words.shootAnyway : play.rollAttack, { bonus: attackValue }), run: rollAttack };

  return (
    <li className={`realm-weapon-card realm-cover${attack.unusable ? ' realm-unusable' : ''}`} data-entry={searchId.attack(attack.ref)}>
      <div className="flex items-start gap-3">
        <span className="realm-weapon-card__picture" role={stage ? 'img' : undefined} aria-label={stage ? formatMessage(conditionTexts.stageHouseRule, { stage }) : undefined} title={stage ? formatMessage(conditionTexts.stageHouseRule, { stage }) : undefined}>
          {picture}
        </span>
        <div className="min-w-0 flex-1">
          {/* The whole row opens the details; hands and rolls stay usable (.realm-cover__keep) */}
          <button type="button" className="realm-cover__open" aria-haspopup="dialog" aria-label={formatMessage(dictionary.sheetInfo.details, { name })} onClick={() => setOpen(true)}>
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
          {ready ? (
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
      {open && (
        <WeaponWindow
          attack={attack}
          title={name}
          picture={<span className="realm-weapon-card__picture">{picture}</span>}
          sheet={sheet}
          content={content}
          labels={labels}
          dictionary={dictionary}
          hands={mustHold && !locked && !attack.unusable ? { value: hands, options: handOptions.map((value) => ({ value, label: play.hands[value] })), onChange: (value) => hold(handOptions.find((option) => option === value) ?? hands) } : null}
          stage={stage}
          care={care}
          book={book}
          ammo={ammo && ammoLeft !== null ? { name: ammo.name, left: ammoLeft } : null}
          roll={next}
          onTake={ready ? take : null}
          blocked={blocked}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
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
