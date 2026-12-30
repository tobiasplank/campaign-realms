/**
 * The numbers a spell card shows, read from the spell's English rules text
 * (SRD 5.2.1 prints them in fixed phrases): spell attack or saving throw,
 * damage, healing, area, conditions, and how a higher spell slot or the
 * character level (cantrips) changes them. Campaign spells written in the
 * same phrases get the same facts; campaign spells may store their facts
 * instead (`SpellData.facts`); anything not found stays rules text. Pages in
 * another language hold no English text of the SRD spells: the server reads
 * the facts (`readSpellFacts`) and sends them along (srd/rulesFiles.ts).
 */
import { CONDITIONS, DAMAGE_TYPES, type Ability, type AreaShape, type Condition, type DamageType, type SpellFactsData } from '../../srd/schema.ts';

export interface SpellDamage {
  dice: string;
  /** Absent when the caster chooses the type (Chromatic Orb) */
  type?: DamageType;
  /** Plus the spellcasting ability modifier (Spiritual Weapon) */
  modifier?: boolean;
}

/** What one more spell slot level adds */
export type UpcastRule =
  /** More dice of damage or healing per level */
  | { kind: 'dice'; dice: string; target: 'damage' | 'healing' }
  /** A fixed amount per level (Heal: 10 healing, Aid: 5 Hit Points, False Life: 5 Temporary Hit Points) */
  | { kind: 'flat'; amount: number; target: 'healing' | 'hp' | 'temp' }
  /** More targets, darts, rays or bolts per level */
  | { kind: 'targets'; count: number; noun: 'target' | 'dart' | 'ray' | 'bolt' }
  /** A bigger area per level (feet) */
  | { kind: 'area'; feet: number }
  /** Changes the facts don't capture: shown as the spell's own text */
  | { kind: 'text' };

/** How a cantrip grows at character levels 5, 11 and 17 */
export type CantripScaling = { kind: 'dice'; steps: [string, string, string] } | { kind: 'count'; steps: [number, number, number]; noun: 'beam' };

export interface SpellFacts {
  attack?: 'melee' | 'ranged';
  save?: Ability;
  damage: SpellDamage[];
  /** Healing dice; `modifier`: plus the spellcasting ability modifier */
  heal?: { dice: string; modifier: boolean };
  area?: { shape: AreaShape; size: number; width?: number };
  conditions: Condition[];
  /** Darts or rays at the spell's own level, each with the damage (Magic Missile, Scorching Ray) */
  shots?: number;
  upcast?: UpcastRule;
  cantrip?: CantripScaling;
  /** Half damage on a successful save, when the spell's stored facts say so (otherwise read from the text) */
  half?: boolean;
}

const ABILITY_NAMES: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const DICE = String.raw`\d+d\d+(?: \+ \d+)?`;
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

function higherText(text: string): string | null {
  return text.match(/\*\*Using a Higher-Level Spell Slot\.\*\*\s*([^\n]+)/)?.[1] ?? null;
}

function parseUpcast(text: string): UpcastRule | undefined {
  const higher = higherText(text);
  if (!higher) return undefined;
  const dice = higher.match(new RegExp(`(healing|damage)[^.]*?increases? by (${DICE}) for (?:each|every) (?:spell )?slot level above`, 'i'));
  if (dice) return { kind: 'dice', dice: dice[2], target: dice[1].toLowerCase() === 'healing' ? 'healing' : 'damage' };
  const flat = higher.match(/(healing|Hit Points|Temporary Hit Points)[^.]*?(?:increases?|gain) by (\d+) for each spell slot level above|gain (\d+) additional Temporary Hit Points for each/i);
  if (flat) {
    if (flat[3]) return { kind: 'flat', amount: Number(flat[3]), target: 'temp' };
    const what = flat[1].toLowerCase();
    return { kind: 'flat', amount: Number(flat[2]), target: what === 'healing' ? 'healing' : what.startsWith('temporary') ? 'temp' : 'hp' };
  }
  const more = higher.match(/\b(one|two|three) (?:additional|more) (\w+)/i);
  if (more && /for each spell slot level above/.test(higher)) {
    const noun = more[2].toLowerCase();
    return { kind: 'targets', count: WORDS[more[1].toLowerCase()] ?? 1, noun: noun.startsWith('dart') ? 'dart' : noun.startsWith('ray') ? 'ray' : noun.startsWith('bolt') ? 'bolt' : 'target' };
  }
  const area = higher.match(/(?:radius|Cube|size of the Cube)[^.]*?increases? by (\d+) feet for each spell slot level above/i);
  if (area) return { kind: 'area', feet: Number(area[1]) };
  return { kind: 'text' };
}

function parseCantrip(text: string): CantripScaling | undefined {
  const upgrade = text.match(/\*\*Cantrip Upgrade\.\*\*\s*([^\n]+)/)?.[1];
  if (!upgrade) return undefined;
  const dice = upgrade.match(new RegExp(`(?:damage|Radiant damage)[^.]*?levels 5 \\((${DICE})\\), 11 \\((${DICE})\\), and 17 \\((${DICE})\\)`, 'i'));
  if (dice) return { kind: 'dice', steps: [dice[1], dice[2], dice[3]] };
  const beams = upgrade.match(/(two|three) beams at level 5, (three|four) beams at level 11, and (four|five) beams at level 17/i);
  if (beams) return { kind: 'count', noun: 'beam', steps: [WORDS[beams[1]], WORDS[beams[2]], WORDS[beams[3]]] };
  return undefined;
}

/**
 * The facts of a spell: the stored facts of a campaign spell when it has
 * them (the area and cantrip growth still come from the text), otherwise
 * read from its English rules text; `read` are the facts the server already
 * read from that text, for pages without it
 */
export function spellFacts(text: string | undefined, stored?: SpellFactsData, read?: SpellFacts): SpellFacts {
  if (stored) {
    const parsed = read ?? spellFacts(text);
    return {
      ...(stored.attack ? { attack: stored.attack } : {}),
      ...(stored.save ? { save: stored.save.ability, half: stored.save.half } : {}),
      damage: (stored.damage ?? []).map((part) => ({ dice: part.dice, type: part.type })),
      ...(stored.heal ? { heal: { ...stored.heal } } : {}),
      ...(parsed.area ? { area: parsed.area } : {}),
      conditions: [...(stored.conditions ?? [])],
      ...(stored.higher ? { upcast: { kind: 'dice', dice: stored.higher.dice, target: stored.higher.target } } : {}),
      ...(parsed.cantrip ? { cantrip: parsed.cantrip } : {}),
    };
  }
  if (read) return read;
  const facts: SpellFacts = { damage: [], conditions: [] };
  if (!text) return facts;
  // The text before the upgrade paragraphs holds the base values
  const body = text.split(/\*\*(?:Using a Higher-Level Spell Slot|Cantrip Upgrade)\.\*\*/)[0];
  const attack = body.match(/\b(melee|ranged) spell attack/i);
  if (attack) facts.attack = attack[1].toLowerCase() as 'melee' | 'ranged';
  // "Advantage on Dexterity saving throws" (Haste) is a boon, no save
  const save = body.match(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw(?!s)/);
  if (save) facts.save = ABILITY_NAMES[save[1].toLowerCase()];
  const damageRe = new RegExp(`(${DICE}) (${DAMAGE_TYPES.map((type) => type[0].toUpperCase() + type.slice(1)).join('|')}) damage`, 'g');
  for (const match of body.matchAll(damageRe)) {
    const entry = { dice: match[1], type: match[2].toLowerCase() as DamageType };
    if (!facts.damage.some((other) => other.type === entry.type) && facts.damage.length < 2) facts.damage.push(entry);
  }
  // "Force damage equal to 1d8 plus your spellcasting ability modifier" (Spiritual Weapon)
  if (facts.damage.length === 0) {
    const equal = body.match(new RegExp(`(${DAMAGE_TYPES.map((type) => type[0].toUpperCase() + type.slice(1)).join('|')}) damage equal to (${DICE})( plus your spellcasting ability modifier)?`));
    if (equal) facts.damage.push({ dice: equal[2], type: equal[1].toLowerCase() as DamageType, ...(equal[3] ? { modifier: true } : {}) });
  }
  // Damage of a chosen type (Chromatic Orb: "3d8 damage of the type you chose")
  if (facts.damage.length === 0) {
    const untyped = body.match(new RegExp(`(${DICE}) damage`));
    if (untyped) facts.damage.push({ dice: untyped[1] });
  }
  const heal = body.match(new RegExp(`regains? (?:a number of )?Hit Points equal to (${DICE})( plus your spellcasting ability modifier)?`));
  if (heal) facts.heal = { dice: heal[1], modifier: Boolean(heal[2]) };
  // A fixed amount (Heal: 70 Hit Points)
  const fixed = !heal ? body.match(/(?:regains?|restoring) (\d+) Hit Points/) : null;
  if (fixed) facts.heal = { dice: fixed[1], modifier: false };
  const area = body.match(/(\d+)-foot(?:-(radius|long|high|tall))?(?:, (\d+)-foot-wide)? (Sphere|Cone|Cube|Line|Cylinder|Emanation)/);
  if (area) facts.area = { shape: area[4].toLowerCase() as AreaShape, size: Number(area[1]), ...(area[3] ? { width: Number(area[3]) } : {}) };
  const conditions = new Set<Condition>();
  for (const match of body.matchAll(/the (\w+) condition/g)) {
    const condition = match[1].toLowerCase() as Condition;
    if ((CONDITIONS as readonly string[]).includes(condition)) conditions.add(condition);
  }
  facts.conditions = [...conditions];
  const shots = body.match(/You (?:create|hurl) (two|three|four|five)(?: \w+)? (?:darts|rays)\b/);
  if (shots) facts.shots = WORDS[shots[1]];
  facts.upcast = parseUpcast(text);
  facts.cantrip = parseCantrip(text);
  return facts;
}

const HALF_DAMAGE = /half as much damage|Success:\*{0,2}\s*Half damage/i;

/** Half damage on a successful save: as the facts say, otherwise as the English text says */
export const halfOnSave = (facts: SpellFacts, text: string | undefined): boolean => facts.half ?? HALF_DAMAGE.test(text ?? '');

/** Everything read from an English rules text, for readers who don't get the text itself */
export function readSpellFacts(text: string | undefined): SpellFacts {
  const facts = spellFacts(text);
  return halfOnSave(facts, text) ? { ...facts, half: true } : facts;
}

/** The dice of a damage part with the caster's modifier where the spell adds it: "1d8 + 3" */
export const withModifier = ({ dice, modifier }: SpellDamage, value: number): string => (modifier && value !== 0 ? `${dice} ${value < 0 ? '-' : '+'} ${Math.abs(value)}` : dice);

/** "3d6" plus "2d6" is "5d6"; different dice are listed ("3d6 + 1d8") */
export function addDice(base: string, extra: string, times: number): string {
  if (times <= 0) return base;
  const parse = (value: string) => value.match(/^(\d+)d(\d+)( \+ \d+)?$/);
  const a = parse(base);
  const b = parse(extra);
  if (a && b && a[2] === b[2] && !b[3]) return `${Number(a[1]) + Number(b[1]) * times}d${a[2]}${a[3] ?? ''}`;
  if (b && !b[3]) return `${base} + ${Number(b[1]) * times}d${b[2]}`;
  return `${base} + ${times} x (${extra})`;
}

/** The dice of several darts that all hit, in one roll: three times "1d4 + 1" is "3d4 + 3" */
export function timesDice(dice: string, times: number): string {
  const parts = dice.match(/^(\d+)d(\d+)(?: \+ (\d+))?$/);
  if (!parts || times <= 1) return dice;
  return `${Number(parts[1]) * times}d${parts[2]}${parts[3] ? ` + ${Number(parts[3]) * times}` : ''}`;
}

const cantripStep = (characterLevel: number): number => (characterLevel >= 17 ? 3 : characterLevel >= 11 ? 2 : characterLevel >= 5 ? 1 : 0);

/** The values at a spell slot level (or the character level for cantrips) */
export interface SpellAtLevel {
  damage: SpellDamage[];
  heal?: { dice: string; modifier: boolean };
  /** Darts, rays or beams in all, each with the damage; absent for one */
  shots?: number;
  /** Targets, darts, rays, bolts or beams more than at the spell's own level */
  more?: { count: number; noun: 'target' | 'dart' | 'ray' | 'bolt' | 'beam' };
  area?: SpellFacts['area'];
  /** Hit Points or Temporary Hit Points more (Aid, False Life) */
  bonus?: { amount: number; target: 'hp' | 'temp' };
  /** The higher-level text applies (changes the facts don't capture) */
  text?: boolean;
}

export function spellAt(facts: SpellFacts, spellLevel: number, castLevel: number, characterLevel: number): SpellAtLevel {
  const result: SpellAtLevel = { damage: facts.damage.map((entry) => ({ ...entry })), ...(facts.heal ? { heal: { ...facts.heal } } : {}), ...(facts.area ? { area: { ...facts.area } } : {}), ...(facts.shots ? { shots: facts.shots } : {}) };
  if (spellLevel === 0) {
    const step = cantripStep(characterLevel);
    if (step > 0 && facts.cantrip?.kind === 'dice' && result.damage[0]) result.damage[0] = { ...result.damage[0], dice: facts.cantrip.steps[step - 1] };
    if (step > 0 && facts.cantrip?.kind === 'count') {
      result.shots = facts.cantrip.steps[step - 1];
      result.more = { count: result.shots - 1, noun: 'beam' };
    }
    return result;
  }
  const above = Math.max(0, castLevel - spellLevel);
  const rule = facts.upcast;
  if (above === 0 || !rule) return result;
  switch (rule.kind) {
    case 'dice':
      if (rule.target === 'healing' && result.heal) result.heal = { ...result.heal, dice: addDice(result.heal.dice, rule.dice, above) };
      else result.damage = result.damage.map((entry) => ({ ...entry, dice: addDice(entry.dice, rule.dice, above) }));
      break;
    case 'flat':
      if (rule.target === 'healing') {
        const base = result.heal?.dice ?? '0';
        result.heal = { dice: /^\d+$/.test(base) ? String(Number(base) + rule.amount * above) : `${base} + ${rule.amount * above}`, modifier: result.heal?.modifier ?? false };
      }
      else result.bonus = { amount: rule.amount * above, target: rule.target };
      break;
    case 'targets':
      result.more = { count: rule.count * above, noun: rule.noun };
      if (result.shots) result.shots += rule.count * above;
      break;
    case 'area':
      if (result.area) result.area = { ...result.area, size: result.area.size + rule.feet * above };
      break;
    case 'text':
      result.text = true;
      break;
  }
  return result;
}

