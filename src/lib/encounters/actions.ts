/**
 * Actions of combatants in a running encounter (phase E5): attacks, save
 * actions and Multiattack read from a stat block's English rules text (the
 * numbers are the same in every language), and the spells of a player
 * character's sheet as actions. Pure; numbers come only from the rules text
 * (`creatureAttack`, `spellFacts` / `spellAt`).
 */
import { clip } from '../validate';
import { creatureAttack, germanFeet } from '../play/companions';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../play/conditions';
import { castingStats, statsFor, spellbookEntries, type CastingStats, type ItemSpellGrant, type SpellbookEntry } from '../play/spellbook';
import type { RulesContent } from '../rules/srd521/content';
import { spellAt, spellFacts } from '../rules/srd521/spellFacts';
import type { CharacterSheet } from '../rules/srd521/types';
import { localize, type LocalizedText } from '../srd/content';
import { ABILITIES, type Ability, type SpellFactsData } from '../srd/schema';
import { actionKind, ATTACK_NAME_MAX, ATTACK_OPTIONS_MAX, MULTIATTACK_MAX, parseDamage, parseRolledDice, RANGE_MAX, REACH_MAX, ROLL_LABEL_MAX, type AttackEvent, type RollEvent, type AttackMode, type AttackOption, type ExtraCost, type PublicEvent, type RolledDice } from './events';
import type { AttackRecord } from './state';
import type { OutgoingEvent } from './client';
import { cryptoRng, rollD20, rollFormula, type Rng } from '../play/dice';
import type { RollEntry } from '../play/rollLog';

const MINUS = /[−–]/g;
const ABILITY_NAMES: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

type Entry = { name: LocalizedText; text: LocalizedText };
type Sections = Partial<Record<string, { entries?: readonly Entry[] }>>;

const plain = (text: string) => text.replace(MINUS, '-').replaceAll('*', '');

/** "7 (2d6) Fire damage plus 3 (1d6) Cold damage": the dice, joined */
function damageDice(text: string): string | null {
  const parts: string[] = [];
  let end = 0;
  for (const match of text.matchAll(/\d+\s*\((\d+d\d+(?:\s*[+-]\s*\d+)?)\)\s*[A-Za-z]+\s+damage/g)) {
    if (parts.length > 0 && /\bor\b/.test(text.slice(end, match.index))) break;
    parts.push(match[1].replace(/\s+/g, ''));
    end = (match.index ?? 0) + match[0].length;
  }
  if (parts.length === 0) return null;
  const formula = parts.join('+');
  return parseDamage(formula) ? formula : null;
}

/** The first condition a text gives ("has the Frightened condition") */
function conditionIn(text: string): ToggleCondition | undefined {
  for (const match of text.matchAll(/\b(?:has|have|gains?) the ([A-Z][a-z]+) condition/g)) {
    const name = match[1].toLowerCase();
    if ((TOGGLE_CONDITIONS as readonly string[]).includes(name)) return name as ToggleCondition;
  }
  return undefined;
}

/** The first condition an SRD 5.1 text gives ("or be poisoned", "is frightened", "knocked prone") */
function legacyConditionIn(text: string): ToggleCondition | undefined {
  if (/\bknocked prone\b/.test(text)) return 'prone';
  for (const match of text.matchAll(/\b(?:be|is|are|becomes?)\s+(?:magically\s+)?(?:deafened and\s+)?([a-z]+)\b/g)) {
    if ((TOGGLE_CONDITIONS as readonly string[]).includes(match[1])) return match[1] as ToggleCondition;
  }
  return undefined;
}

/**
 * A save action in the SRD 5.1 wording (S6): "must make a DC 15 Dexterity
 * saving throw, taking 24 (7d6) fire damage on a failed save, or half as much
 * damage on a successful one", "must succeed on a DC 15 Wisdom saving throw
 * or be charmed".
 */
function legacySave(clean: string): Omit<AttackOption, 'name'> | null {
  const save = /\bDC (\d{1,2}) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw\b/i.exec(clean);
  if (!save) return null;
  const rest = clean.slice(save.index + save[0].length);
  const failure = rest.split(/\bon a successful (?:save|one)\b/i)[0];
  const damage = damageDice(failure);
  const condition = legacyConditionIn(failure);
  return {
    toHit: 0,
    damage,
    save: { ability: ABILITY_NAMES[save[2].toLowerCase()], dc: Number(save[1]), half: damage !== null && /\bhalf as much damage\b/i.test(rest) },
    ...(condition ? { condition } : {}),
  };
}

/**
 * A save action of a stat block ("Dexterity Saving Throw: DC 13 ... Failure:
 * ... Success: Half damage."; with `legacy`, also the SRD 5.1 wording);
 * attacks with a rider stay attacks
 */
export function creatureSave(text: string, legacy = false): Omit<AttackOption, 'name'> | null {
  const clean = plain(text);
  if (/(?:Attack Roll|(?:Weapon|Spell) Attack):/i.test(clean)) return null;
  if (legacy) return legacySave(clean);
  const save = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC (\d{1,2})\b/.exec(clean);
  if (!save) return null;
  const failureAt = clean.search(/\bFailure:/);
  const successAt = clean.search(/\bSuccess:/);
  const failure = failureAt >= 0 ? clean.slice(failureAt, successAt > failureAt ? successAt : undefined) : '';
  const success = successAt >= 0 ? clean.slice(successAt) : '';
  const damage = damageDice(failure.split(/\n/)[0]);
  const condition = conditionIn(failure);
  return {
    toHit: 0,
    damage,
    save: { ability: ABILITY_NAMES[save[1].toLowerCase()], dc: Number(save[2]), half: damage !== null && /^Success:\s*Half damage/i.test(success) },
    ...(condition ? { condition } : {}),
  };
}

/** Name without "(Recharge 5-6)", "(1/Day)" or a form note, for matching */
const baseName = (name: string) => name.replace(/\s*\([^)]*\)\s*/g, ' ').trim().toLowerCase();

/** What the entries of a stat block section use of the turn (G5) */
const SECTION_COSTS: Record<string, ExtraCost | undefined> = { actions: undefined, bonusActions: 'bonus', reactions: 'reaction' };

/** Reach and range as events carry them; what a homebrew text says beyond their limits is left out */
const sentDistances = ({ reach, range }: Pick<AttackOption, 'reach' | 'range'>): Pick<AttackOption, 'reach' | 'range'> => ({
  ...(reach !== undefined && reach <= REACH_MAX ? { reach } : {}),
  ...(range && range[0] >= 5 && range[1] >= range[0] && range[1] <= RANGE_MAX ? { range } : {}),
});

/** How far a spell gets, from its range in English or German: Touch, feet or metres; undefined for Self and everything else */
export function spellReach(text: string | undefined): Pick<AttackOption, 'reach' | 'range'> {
  const value = (text ?? '').trim();
  if (/^(?:touch|berührung)/i.test(value)) return { reach: 5 };
  const metres = /^(\d{1,4}(?:,\d)?) (?:m|Meter)\b/i.exec(value)?.[1];
  const feet = metres ? germanFeet(metres) : Number(/^(\d{1,4}) (?:feet|ft)\b/i.exec(value)?.[1] ?? 0);
  return sentDistances(feet ? { range: [feet, feet] } : {});
}

/** Actions of a stat block: attack rolls and save actions among its actions, bonus actions and reactions, and every other reaction as an effect */
export function statBlockActions(data: Record<string, unknown>, locale: string): AttackOption[] {
  const sections = data.sections as Sections | undefined;
  const legacy = data.edition === '5.1';
  const options: AttackOption[] = [];
  for (const [key, cost] of Object.entries(SECTION_COSTS)) {
    const extra = cost ? { cost } : {};
    for (const entry of sections?.[key]?.entries ?? []) {
      const name = clip(localize(entry.name, locale), ATTACK_NAME_MAX);
      if (!name) continue;
      const text = entry.text.en ?? localize(entry.text, locale);
      const attack = creatureAttack(text);
      if (attack) {
        if (attack.toHit >= -10 && attack.toHit <= 30) options.push({ name, toHit: attack.toHit, damage: attack.damage, ...(attack.ranged ? { ranged: true as const } : {}), ...sentDistances(attack), ...extra });
        continue;
      }
      const save = creatureSave(text, legacy);
      if (save) options.push({ name, ...save, ...extra });
      // Reactions without a roll (Parry, Protective Magic): an effect the DM role uses when prompted; its outcome stays the DM's correction
      else if (cost === 'reaction') options.push({ name, toHit: 0, damage: null, effect: true, ...extra });
    }
  }
  return options.slice(0, ATTACK_OPTIONS_MAX);
}

/**
 * The attacks of a stat block's Multiattack, in order, by their (localized)
 * option names: "makes two Claw attacks and one Bite attack", "makes two
 * attacks, using Javelin or Tusk", "and uses Roar". Unknown names are left out.
 */
export function multiattackOf(data: Record<string, unknown>, options: readonly AttackOption[], locale: string): string[] {
  const sections = data.sections as Sections | undefined;
  const entries = [...(sections?.actions?.entries ?? []), ...(sections?.bonusActions?.entries ?? [])];
  const multi = entries.find((entry) => (entry.name.en ?? '').startsWith('Multiattack'));
  if (!multi) return [];
  // English names of the options, to read the English text
  const byEnglish = new Map<string, string>();
  for (const entry of entries) {
    const local = clip(localize(entry.name, locale), ATTACK_NAME_MAX);
    if (options.some((option) => option.name === local)) byEnglish.set(baseName(entry.name.en ?? local), local);
  }
  const find = (english: string) => byEnglish.get(baseName(english));
  const sentence = plain(multi.text.en ?? '').split(/\.\s/)[0];
  const steps: string[] = [];
  const add = (count: number, name: string | undefined) => {
    if (name) for (let index = 0; index < count; index++) steps.push(name);
  };
  // "Javelin or Morningstar": the first choice
  const first = (names: string) => find(names.split(/ or | and /)[0]);
  for (const match of sentence.matchAll(/\b(one|two|three|four|five|six) (?:other )?attacks, using ([A-Z][\w'’ -]*?)(?: or | and |,| in any)/g)) add(COUNTS[match[1]], first(match[2]));
  for (const match of sentence.matchAll(/\b(one|two|three|four|five|six) ([A-Z][\w'’ -]*?) attacks?\b/g)) add(COUNTS[match[1]], first(match[2]));
  for (const match of sentence.matchAll(/\buses ([A-Z][\w'’ -]*?)(?: twice|\.|,|$| and)/g)) add(/ twice/.test(match[0]) ? 2 : 1, first(match[1]));
  return steps.slice(0, MULTIATTACK_MAX);
}

/** Save bonuses of a stat block's abilities */
export function savesOf(data: Record<string, unknown>): Partial<Record<Ability, number>> {
  const abilities = data.abilities as Partial<Record<Ability, { save?: unknown }>> | undefined;
  const saves: Partial<Record<Ability, number>> = {};
  for (const ability of ABILITIES) {
    const value = abilities?.[ability]?.save;
    if (Number.isInteger(value)) saves[ability] = value as number;
  }
  return saves;
}

/** Save bonuses of a derived sheet */
export const sheetSaves = (sheet: CharacterSheet): Record<Ability, number> =>
  Object.fromEntries(ABILITIES.map((ability) => [ability, sheet.abilities[ability].save])) as Record<Ability, number>;

/** A spell of a sheet as an action; `at` builds the action for a slot level */
export interface SpellAction {
  entry: SpellbookEntry;
  name: string;
  concentration: boolean;
  /** The action at a slot level (cantrips: the character level counts) */
  at: (castLevel: number) => AttackOption;
  /** Names of the items the spell is cast from (S2), by item reference */
  itemNames: ReadonlyMap<string, string>;
}

/** What casting a spell uses of the turn, from its casting time in English or German (G5); undefined: an action or longer */
export function castingCost(text: string | undefined): ExtraCost | undefined {
  const value = (text ?? '').trim().toLowerCase();
  return /^(?:bonus action|bonusaktion)/.test(value) ? 'bonus' : /^(?:reaction|reaktion)/.test(value) ? 'reaction' : undefined;
}

/** The rules files hold the page's language alone (srd/load.ts) */
const anyLanguage = (text: LocalizedText | undefined): string | undefined => text?.en ?? text?.de;

const HALF_DAMAGE = /half as much damage|Success:\*{0,2}\s*Half damage/i;

/** The action a spell is at a slot level */
export function spellAction(
  text: string | undefined,
  level: number,
  castLevel: number,
  characterLevel: number,
  stats: CastingStats | null,
  proficiency: number,
  name: string,
  concentration: boolean,
  stored?: SpellFactsData,
): AttackOption {
  const facts = spellFacts(text, stored);
  const at = spellAt(facts, level, castLevel, characterLevel);
  const damage = at.damage.length > 0 ? at.damage.map((entry) => entry.dice.replace(/\s+/g, '')).join('+') : null;
  const valid = damage && parseDamage(damage) ? damage : null;
  const base = { name: clip(name, ATTACK_NAME_MAX), ...(concentration ? { concentration: true as const } : {}) };
  const condition = facts.conditions.find((entry): entry is ToggleCondition => (TOGGLE_CONDITIONS as readonly string[]).includes(entry));
  if (facts.attack) return { ...base, toHit: Math.max(-10, Math.min(30, stats?.attackBonus ?? 0)), damage: valid };
  if (facts.save) {
    return {
      ...base,
      toHit: 0,
      damage: valid,
      save: { ability: facts.save, dc: Math.max(1, Math.min(40, stats?.saveDc ?? 10)), half: valid !== null && (facts.half ?? HALF_DAMAGE.test(text ?? '')) },
      ...(condition ? { condition } : {}),
    };
  }
  if (at.heal) {
    const modifier = stats ? stats.attackBonus - proficiency : 0;
    const formula = (at.heal.modifier && modifier !== 0 ? `${at.heal.dice}${modifier > 0 ? '+' : ''}${modifier}` : at.heal.dice).replace(/\s+/g, '');
    if (parseDamage(formula)) return { ...base, toHit: 0, damage: null, effect: true, heal: formula };
  }
  // Automatic damage (Magic Missile) or no roll at all (Bless)
  return { ...base, toHit: 0, damage: valid, effect: true };
}

/**
 * Castable spells of a sheet (class, feat and species spells, and spells of
 * the items in `grants`, S2; spells only in a Wizard's spellbook are left
 * out). Item charges are cast like on the sheet (`castOptions`).
 */
export function sheetSpellActions(sheet: CharacterSheet, content: RulesContent, locale: string, grants: readonly ItemSpellGrant[] = []): SpellAction[] {
  const stats = castingStats(sheet, content, grants);
  return spellbookEntries(sheet, content, grants)
    .filter((entry) => !entry.bookOnly)
    .flatMap((entry): SpellAction[] => {
      const spell = content.get('spell', entry.ref);
      if (!spell) return [];
      const own = statsFor(entry, stats, sheet);
      const text = spell.description?.en ?? Object.values(spell.description ?? {})[0];
      const name = localize(spell.name, locale);
      const concentration = spell.data.concentration === true;
      const cost = castingCost(anyLanguage(spell.data.castingTime));
      const at = (castLevel: number) => spellAction(text, entry.level, castLevel, sheet.level, own, sheet.proficiencyBonus, name, concentration, spell.data.facts);
      const itemNames = new Map(entry.sources.flatMap((source) => (source.kind === 'item' ? [[source.ref, localize(content.get('item', source.ref)?.name ?? {}, locale)] as const] : [])));
      const reach = spellReach(anyLanguage(spell.data.range));
      return [{ entry, name, concentration, itemNames, at: (castLevel) => ({ ...at(castLevel), ...reach, ...(cost ? { cost } : {}) }) }];
    })
    .sort((a, b) => a.entry.level - b.entry.level || a.name.localeCompare(b.name, locale));
}

// ---------------------------------------------------------------------------
// Rolling actions into events (audit WP-17: moved from EncounterAttacks)
// ---------------------------------------------------------------------------

/** Rolls a formula into the shape events carry */
function rolled(formula: string, critical = false, rng: Rng = cryptoRng): RolledDice | null {
  const parsed = parseDamage(formula);
  if (!parsed) return null;
  const result = rollFormula(parsed, rng, critical);
  return { formula, dice: result.dice.map((die) => die.value), mod: result.modifier };
}

/** A natural 20 on the attack roll is a Critical Hit: the damage dice are rolled twice (SRD 5.2.1) */
export const isCriticalHit = (natural: number): boolean => natural === 20;

/**
 * Rolls an attack and its damage (dice doubled on a Critical Hit). `later`:
 * the damage waits for the hit and is rolled as its own step (G4, player
 * characters), with `damageRoll`.
 */
export function rollAttack(attacker: string, target: string, option: AttackOption, mode: AttackMode, extra: { level?: number; conc?: true; cost?: ExtraCost; more?: true } = {}, rng: Rng = cryptoRng, later = false): AttackEvent {
  const d20 = rollD20(option.toHit, mode, rng);
  const base = { t: 'attack' as const, pid: attacker, target, name: option.name, mode, dice: d20.rolls, mod: option.toHit, ...(option.ranged ? { ranged: true as const } : {}) };
  if (later && option.damage) return { ...base, damage: null, later: option.damage, ...extra };
  return { ...base, damage: option.damage ? rolled(option.damage, isCriticalHit(d20.natural), rng) : null, ...extra };
}

/** The damage of an attack that hit, rolled as its own step (G4); null when nothing is left to roll */
export function damageRoll(record: Pick<AttackRecord, 'seq' | 'target' | 'later' | 'critical'>, rng: Rng = cryptoRng): PublicEvent | null {
  if (!record.later) return null;
  const damage = rolled(record.later, record.critical, rng);
  return damage ? { t: 'dmg', attack: record.seq, target: record.target, damage } : null;
}

/**
 * The events of one action against its targets: an attack roll per target,
 * one save action or one effect. `cost`: what the action uses of the turn
 * when it differs from the option's (an action taken as a Reaction, G5).
 */
export function actionEvents(actor: string, option: AttackOption, targets: readonly string[], mode: AttackMode, level?: number, rng: Rng = cryptoRng, cost: ExtraCost | undefined = option.cost, later = false): OutgoingEvent[] {
  const spent = cost ? { cost } : {};
  const extra = { ...(level ? { level } : {}), ...(option.concentration ? { conc: true as const } : {}), ...spent };
  const kind = actionKind(option);
  if (kind === 'attack') return targets.map((target, index) => ({ scope: 'all' as const, event: rollAttack(actor, target, option, mode, index === 0 ? extra : { ...(level ? { level } : {}), ...spent, more: true }, rng, later) }));
  if (kind === 'save' && option.save) {
    return [
      {
        scope: 'all',
        event: {
          t: 'saveact',
          pid: actor,
          targets: [...targets],
          name: option.name,
          ability: option.save.ability,
          dc: option.save.dc,
          half: option.save.half,
          damage: option.damage ? rolled(option.damage, false, rng) : null,
          ...(option.condition ? { condition: option.condition } : {}),
          ...extra,
        },
      },
    ];
  }
  const heal = option.heal ? rolled(option.heal, false, rng) : null;
  const damage = !heal && option.damage ? rolled(option.damage, false, rng) : null;
  return [{ scope: 'all', event: { t: 'effect', pid: actor, targets: heal || damage ? [...targets] : [], name: option.name, ...(heal ? { heal } : {}), ...(damage ? { damage } : {}), ...extra } }];
}

/**
 * A free roll of the device's dice tray as the fight's roll event (S3), with
 * the same dice the device log keeps; null when it doesn't fit an event (a
 * scaled roll, a formula the encounter can't read)
 */
export function trayRollEvent(entry: Pick<RollEntry, 'label' | 'formula' | 'dice' | 'modifier'>, pid?: string): RollEvent | null {
  const roll = parseRolledDice({ formula: entry.formula, dice: entry.dice, mod: entry.modifier });
  const label = clip(entry.label, ROLL_LABEL_MAX);
  return roll && label ? { t: 'roll', label, roll, ...(pid !== undefined ? { pid } : {}) } : null;
}
