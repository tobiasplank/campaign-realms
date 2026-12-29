/**
 * The numbers of a campaign spell read from a text its author wrote freely,
 * in German or English (session feedback of 2026-12-29): "Das Ziel muss einen
 * Rettungswurf auf Geschicklichkeit schaffen oder erleidet 3W6 Feuerschaden".
 * `spellFacts` knows only the fixed phrases of the English SRD, so such a
 * spell had no target and no damage in a fight. Used only for campaign spells
 * without stored facts; SRD spells keep the strict reading. What it finds is
 * a proposal of the text: stored facts always win.
 */
import { CONDITIONS, type Ability, type Condition, type DamageType } from '../../srd/schema.ts';
import { readSpellFacts, type SpellDamage, type SpellFacts } from './spellFacts.ts';

/** Beginnings of the words for a damage type, both languages */
const TYPES: Record<DamageType, string> = {
  acid: 'säure|acid',
  bludgeoning: 'wucht|bludgeoning',
  cold: 'kälte|frost|eis|cold',
  fire: 'feuer|fire',
  force: 'energie|kraft|force',
  lightning: 'blitz|lightning',
  necrotic: 'nekrotisch|necrotic',
  piercing: 'stich|piercing',
  poison: 'gift|poison',
  psychic: 'psychisch|psychic',
  radiant: 'gleißend|strahlend|radiant',
  slashing: 'hieb|slashing',
  thunder: 'schall|donner|thunder',
};

const ABILITY_WORDS: Record<Ability, string> = {
  str: 'stärke|strength|str|stä',
  dex: 'geschicklichkeit|dexterity|dex|ges|ge',
  con: 'konstitution|constitution|con|kon|ko',
  int: 'intelligenz|intelligence|int',
  wis: 'weisheit|wisdom|wis|wei',
  cha: 'charisma|cha',
};

const DICE = String.raw`(\d{1,2})\s?[wd]\s?(4|6|8|10|12|20)(?:\s?\+\s?(\d{1,2})(?!\s?[wd]?\d))?`;
const TYPE_WORD = `(${Object.values(TYPES).join('|')})`;
/** Up to a few words between two parts of a phrase, never across the end of a sentence */
const FEW = String.raw`(?:[^\s.;:]+\s+){0,3}`;
/** "+ your spellcasting ability modifier" between dice and type */
const MODIFIER = String.raw`(?:\s*(?:\+|plus)\s*(?:[\p{L}-]+\s+){0,4}?[\p{L}-]*modifi\p{L}*)?`;
const SAVE = String.raw`(?:rettungsw[uü]rf\w*|rw|sav(?:e|es|ing throws?))(?![\p{L}])`;
const UPGRADE = /(?:using a higher-level spell slot|at higher levels|cantrip upgrade|(?:zauberplätzen? )?(?:auf |in |mit )?höheren?r? (?:zauber)?grad|zaubertrick-aufwertung)/iu;

const CONDITION_WORDS: Record<Condition, string> = {
  blinded: 'blind|geblendet|blinded',
  charmed: 'bezaubert|charmed',
  deafened: 'taub|deafened',
  exhaustion: 'erschöpft|exhaustion',
  frightened: 'verängstigt|frightened',
  grappled: 'gepackt|grappled',
  incapacitated: 'kampfunfähig|incapacitated',
  invisible: 'unsichtbar|invisible',
  paralyzed: 'gelähmt|paralyzed',
  petrified: 'versteinert|petrified',
  poisoned: 'vergiftet|poisoned',
  prone: 'liegend|prone',
  restrained: 'festgesetzt|restrained',
  stunned: 'betäubt|stunned',
  unconscious: 'bewusstlos|unconscious',
};

const word = (text: string) => new RegExp(String.raw`(?<![\p{L}])(?:${text})(?![\p{L}])`, 'iu');
const diceOf = (count: string, die: string, more?: string) => `${Number(count)}d${die}${more ? ` + ${Number(more)}` : ''}`;
const typeOf = (text: string): DamageType | undefined => (Object.keys(TYPES) as DamageType[]).find((type) => new RegExp(`^(?:${TYPES[type]})`, 'iu').test(text));

function attackIn(body: string): SpellFacts['attack'] {
  if (/nahkampf-?\s?zauberangriff|melee spell attack/iu.test(body)) return 'melee';
  return /zauberangriff|spell attack|(?<!\p{L})(?:führe|mache|make) [^.]{0,30}(?:angriffswurf|attack roll)/iu.test(body) ? 'ranged' : undefined;
}

/** A save somebody has to make; "advantage on Wisdom saving throws" is none */
function saveIn(sentences: readonly string[]): Ability | undefined {
  for (const sentence of sentences) {
    const boon = /vorteil|nachteil|bonus|malus|advantage/iu.test(sentence);
    if (boon && !/muss|müssen|führ|misslingt|bestehen|must|make|fail/iu.test(sentence)) continue;
    const found = (Object.keys(ABILITY_WORDS) as Ability[])
      .map((ability) => {
        const names = ABILITY_WORDS[ability];
        const before = new RegExp(String.raw`(?<![\p{L}])(?:${names})(?:s)?[-\s]?${SAVE}`, 'iu').exec(sentence);
        const after = new RegExp(String.raw`${SAVE}[\s:(]+(?:(?:auf|gegen|mit|on|of)\s+)?(?:${names})(?![\p{L}])`, 'iu').exec(sentence);
        return { ability, at: Math.min(before?.index ?? Infinity, after?.index ?? Infinity) };
      })
      .filter(({ at }) => at < Infinity)
      .sort((a, b) => a.at - b.at)[0];
    if (found) return found.ability;
  }
  return undefined;
}

function damageIn(sentences: readonly string[]): SpellDamage[] {
  const damage: SpellDamage[] = [];
  const typed = new RegExp(String.raw`(?<!\d)${DICE}${MODIFIER}\s+(?:(?:punkte?n?|points? of|an)\s+)?${TYPE_WORD}\p{L}*(?:-?\s?(?:schaden|damage))?`, 'giu');
  const fixed = new RegExp(String.raw`(?<![\dwd+])(\d{1,3})\s+(?:(?:punkte?n?|points? of)\s+)?${TYPE_WORD}\p{L}*-?\s?(?:schaden|damage)`, 'giu');
  const add = (dice: string, sentence: string, type?: DamageType) => {
    // "1W8 plus deinem Zauberwirken-Attributsmodifikator" counts for the first dice of the sentence
    const modifier = damage.length === 0 && /(?:\+|plus|zuzüglich)[^.;,]*modifi/iu.test(sentence);
    if (damage.length < 2 && !damage.some((other) => other.type === type)) damage.push({ dice, ...(type ? { type } : {}), ...(modifier ? { modifier: true } : {}) });
  };
  for (const sentence of sentences) for (const match of sentence.matchAll(typed)) add(diceOf(match[1], match[2], match[3]), sentence, typeOf(match[4]));
  if (damage.length > 0) return damage;
  const plain = [new RegExp(String.raw`(?<!\d)${DICE}\s+${FEW}(?:schadens?|schadenspunkte?|damage)`, 'iu'), new RegExp(String.raw`(?:schaden|damage)(?:\s?:|\s+${FEW})\s*${DICE}`, 'iu')];
  // "Verringert den Schaden um 1W4" deals none
  for (const sentence of sentences.filter((entry) => !/verringer|reduzier|abzieh|zieht? [^.]*(?<!\p{L})ab(?!\p{L})|reduce|subtract/iu.test(entry))) {
    for (const match of sentence.matchAll(fixed)) add(match[1], sentence, typeOf(match[2]));
    if (damage.length > 0) return damage;
    const match = plain.map((pattern) => pattern.exec(sentence)).find(Boolean);
    const type = match ? new RegExp(String.raw`(?<![\p{L}])${TYPE_WORD}\p{L}*-?\s?(?:schaden|damage)`, 'iu').exec(sentence)?.[1] : undefined;
    if (match) {
      add(diceOf(match[1], match[2], match[3]), sentence, type ? typeOf(type) : undefined);
      return damage;
    }
  }
  return damage;
}

/** "3. Grad" and "z. B." end no sentence */
const sentencesOf = (text: string): string[] => text.split(/(?<=\p{L}{2}[.!?])\s+|\n+/u).filter(Boolean);

/** "At the start of its next turn", but not "until the start of its next turn" */
const LATER = /(?<!(?:bis|until)\s+(?:zum?|the)?\s*)(?:(?:zu|am)\s+(?:beginn|anfang|ende)|at the (?:start|beginning|end))(?=[^.;]*(?<!\p{L})(?:zug|züge|runde|turn|round))/iu;
/** "Whenever it starts its turn there" */
const EACH_TURN = /(?<!\p{L})(?:zug|züge|turns?)(?!\p{L})[^.;,]*(?:beginnt|beginnen|beendet|beenden|startet)|(?:starts?|ends?|begins?) (?:its|their|his|her|a|the) turn/iu;
const FOREIGN_ATTACK = /(?<!\p{L})(?:die|deine?|der|the|your|this|diese)\s+(?:\p{L}+\s+)?(?:waffe|weapon)|(?<!\p{L})(?:deine?|seine?|ihre?|eure|your|its|their|jede[rsmn]?|nächste[rsmn]?|each|every|next)\s+(?:\p{L}+\s+)?(?:nahkampf|fernkampf)?(?:angriff|attack)/iu;

/** What of a sentence the spell deals or heals at once: neither at a later turn nor through other attacks it only strengthens */
function atOnce(sentence: string, ownAttack: boolean): string {
  if (EACH_TURN.test(sentence)) return '';
  if (FOREIGN_ATTACK.test(sentence) && /verursach|zusätzlich|deals?(?!\p{L})|extra|additional/iu.test(sentence) && !/zauberangriff|spell attack/iu.test(sentence) && (!ownAttack || /zusätzlich|extra|additional/iu.test(sentence))) return '';
  const later = LATER.exec(sentence);
  if (!later) return sentence;
  // "takes 2d6 Fire damage and 1d6 at the end of its turn": what stands before another part of the sentence counts
  const head = sentence.slice(0, later.index);
  const dice = [...head.matchAll(new RegExp(DICE, 'giu'))];
  const joint = [...head.matchAll(/[,;:]|(?<!\p{L})(?:und|and|dann|then|sowie|plus)(?!\p{L})/giu)].map((match) => match.index).filter((at) => dice[0] && at > dice[0].index).at(-1);
  return joint === undefined ? '' : head.slice(0, joint);
}

const DENIED = /(?<!\p{L})(?:nicht|kein\p{L}*|nie(?:mals)?|not|cannot|never|immun\p{L}*|befrei\p{L}*|beende(?:st|t|n)?\s+(?:den|einen|the))(?!\p{L})(?!\s+(?:besteht|schafft|gelingt|succeed))|n['’]t(?!\p{L})/iu;

/** "Can't be Charmed" and "immune to Poison" name a condition nobody gets */
function gives(condition: Condition, body: string): boolean {
  const named = word(CONDITION_WORDS[condition]);
  return body.split(/[.,;\n]|\s(?:und|and)\s+(?=(?:ist|sind|wird|werden|gilt|is|are|becomes?|has|hat)(?!\p{L}))/iu).some((clause) => {
    const at = named.exec(clause)?.index;
    return at !== undefined && !DENIED.test(clause.slice(0, at)) && !/(?<!\p{L})immun/iu.test(clause);
  });
}

/** A text without what happens later or through other attacks */
const nowOnly = (text: string): string => {
  const clean = text.replaceAll('*', '');
  return sentencesOf(clean).map((sentence) => atOnce(sentence, attackIn(clean) !== undefined)).filter(Boolean).join(' ');
};

function healingIn(sentences: readonly string[]): SpellFacts['heal'] {
  for (const sentence of sentences) {
    if (/tempor/iu.test(sentence) || !/trefferpunkt|(?<!\p{L})tp(?!\p{L})|hit points?|(?<!\p{L})hp(?!\p{L})|lebenspunkt/iu.test(sentence)) continue;
    if (!/heil|zurück|heal|regain|restor/iu.test(sentence)) continue;
    const modifier = /modifi/iu.test(sentence);
    const dice = new RegExp(`(?<!\\d)${DICE}`, 'iu').exec(sentence);
    if (dice) return { dice: diceOf(dice[1], dice[2], dice[3]), modifier };
    const fixed = /(?<![\d,])(\d{1,3})\s+(?:trefferpunkte?n?|tp|hit points?|hp|lebenspunkte?n?)(?!\p{L})/iu.exec(sentence);
    if (fixed && Number(fixed[1]) > 0) return { dice: fixed[1], modifier };
  }
  return undefined;
}

/** The facts a freely written spell text names */
export function freeSpellFacts(text: string | undefined): SpellFacts {
  const facts: SpellFacts = { damage: [], conditions: [] };
  if (!text) return facts;
  const clean = text.replaceAll('*', '').replaceAll('_', '');
  const upgradeAt = clean.search(UPGRADE);
  const body = upgradeAt > 0 ? clean.slice(0, upgradeAt) : clean;
  const more = upgradeAt > 0 ? clean.slice(upgradeAt) : '';
  const sentences = sentencesOf(body);
  const attack = attackIn(body);
  if (attack) facts.attack = attack;
  const save = saveIn(sentences);
  if (save) facts.save = save;
  const now = sentences.map((sentence) => atOnce(sentence, attack !== undefined));
  facts.damage = damageIn(now);
  const heal = healingIn(now.filter((_, index) => damageIn([sentences[index]]).length === 0));
  if (heal) facts.heal = heal;
  if (save && facts.damage.length > 0 && /halb|hälfte|half/iu.test(body.replace(/(?:inner|außer|ober|unter)halb/giu, ''))) facts.half = true;
  facts.conditions = CONDITIONS.filter((condition) => gives(condition, body));
  const steps = [...more.matchAll(new RegExp(String.raw`\(\s?${DICE}\s?\)`, 'giu'))].map((match) => diceOf(match[1], match[2], match[3]));
  const extra = new RegExp(`(?<!\\d)${DICE}`, 'iu').exec(more);
  if (steps.length === 3) facts.cantrip = { kind: 'dice', steps: [steps[0], steps[1], steps[2]] };
  else if (extra) facts.upcast = { kind: 'dice', dice: diceOf(extra[1], extra[2]), target: heal && facts.damage.length === 0 ? 'healing' : 'damage' };
  else if (more) facts.upcast = { kind: 'text' };
  return facts;
}

/** The strict reading takes every die of the text, also those of a later turn */
function strictDamage(text: string, free: SpellDamage[]): SpellDamage[] {
  const now = readSpellFacts(nowOnly(text)).damage;
  return now.length > 0 ? now : free;
}

/** The facts of a campaign spell without stored ones: the fixed phrases of the SRD first, then what the free reading adds */
export function campaignSpellFacts(text: string | undefined): SpellFacts {
  const strict = readSpellFacts(text);
  const free = freeSpellFacts(text);
  const upcast = strict.upcast && strict.upcast.kind !== 'text' ? strict.upcast : (free.upcast ?? strict.upcast);
  return {
    ...free,
    ...strict,
    damage: strict.damage.length > 0 && text ? strictDamage(text, free.damage) : free.damage,
    // The strict reading looks for names only, also in "immune to"
    conditions: strict.conditions.some((condition) => free.conditions.includes(condition)) ? strict.conditions.filter((condition) => free.conditions.includes(condition)) : free.conditions,
    ...(strict.attack ?? free.attack ? { attack: strict.attack ?? free.attack } : {}),
    ...(strict.save ?? free.save ? { save: strict.save ?? free.save } : {}),
    ...(strict.heal ?? free.heal ? { heal: strict.heal ?? free.heal } : {}),
    ...(strict.half || free.half ? { half: true } : {}),
    ...(strict.cantrip ?? free.cantrip ? { cantrip: strict.cantrip ?? free.cantrip } : {}),
    ...(upcast ? { upcast } : {}),
  };
}
