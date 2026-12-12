// @ts-check
/**
 * Monster stat blocks of the SRD 5.2.1 PDFs (chapters "Monsters A–Z" and
 * "Animals", German "Monster von A–Z" and "Tiere").
 *
 * Every stat block starts with an h3 title and is set in small type:
 *   italic type line   "Large Aberration, Lawful Evil"
 *   labeled lines      AC, Initiative, HP, Speed, Skills, ..., CR
 *   ability table      "MOD SAVE" header, then Str/Dex/Con and Int/Wis/Cha rows
 *   sections           Traits, Actions, Bonus Actions, Reactions,
 *                      Legendary Actions (h5plain headings), each with entries
 *                      that start with a bold-italic name.
 *
 * Works on positioned lines (pdfxml.readLines), not on blocks: the ability
 * table needs positions, and entries break at their bold-italic names.
 * The German PDF sorts monsters (and the entries of a section) by German
 * names, so both languages are parsed separately and matched afterwards.
 */
import { joinText, readLines, toMarkdown } from './pdfxml.mjs';

/** @typedef {'en'|'de'} Lang */
/** @typedef {import('./pdfxml.mjs').Line} Line */

export const SECTION_KEYS = /** @type {const} */ (['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions']);
/** @typedef {(typeof SECTION_KEYS)[number]} SectionKey */

export const DETAIL_KEYS = /** @type {const} */ (['skills', 'resistances', 'vulnerabilities', 'immunities', 'gear', 'senses', 'languages']);
/** @typedef {(typeof DETAIL_KEYS)[number]} DetailKey */

/**
 * @typedef {object} ParsedEntry
 * @property {string} name      without the final period or colon
 * @property {string} text      Markdown, paragraphs separated by blank lines
 */

/**
 * @typedef {object} ParsedSection
 * @property {string | null} intro
 * @property {ParsedEntry[]} entries
 */

/**
 * @typedef {object} ParsedMonster
 * @property {string} name
 * @property {number} page
 * @property {string} group          h2 heading the stat block belongs to
 * @property {string} typeLine
 * @property {number} ac
 * @property {string} acText         verbatim after the label ("17", "15 (natural armor)")
 * @property {number} initiative
 * @property {number} hp
 * @property {string | null} hpFormula  "20d10+40" (German W normalized to d)
 * @property {string} speed
 * @property {{ score: number, mod: number, save: number }[]} abilities  str, dex, con, int, wis, cha
 * @property {Partial<Record<DetailKey, string>>} details
 * @property {string} crText
 * @property {string} cr             "10", "1/4"
 * @property {number} xp
 * @property {number | null} xpLair
 * @property {number} pb
 * @property {Partial<Record<SectionKey, ParsedSection>>} sections
 */

const LABELS = {
  en: {
    ac: 'AC',
    initiative: 'Initiative',
    hp: 'HP',
    speed: 'Speed',
    skills: 'Skills',
    resistances: 'Resistances',
    vulnerabilities: 'Vulnerabilities',
    immunities: 'Immunities',
    gear: 'Gear',
    senses: 'Senses',
    languages: 'Languages',
    cr: 'CR',
  },
  de: {
    ac: 'RK',
    initiative: 'Initiative',
    hp: 'TP',
    speed: 'Bewegungsrate',
    skills: 'Fertigkeiten',
    resistances: 'Resistenzen',
    vulnerabilities: 'Anfälligkeiten',
    immunities: 'Immunitäten',
    gear: 'Ausrüstung',
    senses: 'Sinne',
    languages: 'Sprachen',
    cr: 'HG',
  },
};

const SECTION_TITLES = {
  en: { Traits: 'traits', Actions: 'actions', 'Bonus Actions': 'bonusActions', Reactions: 'reactions', 'Legendary Actions': 'legendaryActions' },
  de: { Merkmale: 'traits', Aktionen: 'actions', Bonusaktionen: 'bonusActions', Reaktionen: 'reactions', 'Legendäre Aktionen': 'legendaryActions' },
};

const CHAPTERS = {
  en: [['Monsters A–Z', 'Animals']],
  de: [['Monster von A–Z', 'Tiere']],
};

/** Minus signs of the PDFs */
const number = (/** @type {string} */ text) => Number(text.replace(/[−–]/g, '-').replace(/^\+/, ''));

const plain = (/** @type {Line} */ line) => line.text.replace(/\s+/g, ' ').trim();

/** Bold label at the start of a stat line: "<b>AC </b>17" */
function labelOf(/** @type {Line} */ line) {
  const match = line.raw.trimStart().match(/^<b>([^<]+?)\s*<\/b>/);
  return match ? match[1].trim() : null;
}

/**
 * Lines of all stat blocks of a language, grouped per block.
 * @param {Lang} lang
 */
export function statBlockLines(lang) {
  const lines = readLines(new URL(`../.cache/${lang}.xml`, import.meta.url).pathname);
  const [first, second] = CHAPTERS[lang][0];
  const start = lines.findIndex((line) => line.role === 'chapter' && plain(line) === first);
  if (start === -1) throw new Error(`[${lang}] chapter ${first} not found`);
  /** @type {{ name: string, group: string, page: number, lines: Line[] }[]} */
  const blocks = [];
  let group = '';
  /** @type {{ name: string, group: string, page: number, lines: Line[] } | null} */
  let current = null;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.role === 'chapter') {
      const title = plain(line);
      if (title === first || title === second) continue;
      // A chapter heading after the animals ends the monsters.
      if (blocks.some((block) => block.group === second) || current?.group === second) break;
      continue;
    }
    if (line.role === 'h2') {
      // h2 titles may wrap over two lines
      const previous = lines[i - 1];
      if (previous?.role === 'h2' && previous.page === line.page && line.top - previous.top < 40) group = `${group} ${plain(line)}`;
      else group = plain(line);
      current = null;
      continue;
    }
    if (line.role === 'h3') {
      const previous = lines[i - 1];
      if (current && previous?.role === 'h3' && current.lines.length === 0) {
        current.name = `${current.name} ${plain(line)}`;
        continue;
      }
      current = { name: plain(line), group, page: line.page, lines: [] };
      blocks.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }
  return blocks;
}

/**
 * Reads the six ability rows. Each ability is a cluster of lines: two caps
 * label parts, then score, modifier and save in one or more lines.
 * @param {Line[]} lines
 * @param {string} context
 * @param {string[]} warnings
 */
function parseAbilities(lines, context, warnings) {
  // Group by row (top), then concatenate in left order.
  /** @type {Line[][]} */
  const rows = [];
  for (const line of [...lines].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rows.find((candidate) => Math.abs(candidate[0].top - line.top) <= 6);
    if (row) row.push(line);
    else rows.push([line]);
  }
  /** @type {{ score: number, mod: number, save: number }[]} */
  const abilities = [];
  for (const row of rows) {
    const text = row
      .sort((a, b) => a.left - b.left)
      .map((line) => (line.role === 'caps' ? line.text.trim() : ` ${line.text.trim()} `))
      .join('')
      .replace(/\s+/g, ' ');
    for (const match of text.matchAll(/[A-Za-zÄÖÜäöü]{3}\s*(\d+)\s*([+−–-]\s*\d+)\s*([+−–-]?\s*\d+)/g)) {
      const mod = number(match[2].replace(/\s/g, ''));
      let save = number(match[3].replace(/\s/g, ''));
      // A save printed without its sign (Young White Dragon, Int "2") equals the modifier.
      if (!/^[+−–-]/.test(match[3]) && save === Math.abs(mod)) {
        warnings.push(`${context}: save "${match[3]}" without sign, read as ${mod}`);
        save = mod;
      }
      abilities.push({ score: Number(match[1]), mod, save });
    }
  }
  if (abilities.length !== 6) throw new Error(`${context}: ${abilities.length} abilities`);
  for (const ability of abilities) {
    if (ability.mod !== Math.floor((ability.score - 10) / 2)) throw new Error(`${context}: modifier ${ability.mod} for score ${ability.score}`);
  }
  // The rows are Str Dex Con / Int Wis Cha: rows are sorted by top, entries by left.
  return abilities;
}

/** "1/4" -> 0.25 */
export const crValue = (/** @type {string} */ cr) => (cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr));

/**
 * @param {Lang} lang
 * @param {string} text  after the CR label: "10 (XP 5,900, or 7,200 in lair; PB +4)"
 * @param {string} context
 */
function parseCr(lang, text, context) {
  // A few blocks write "700 XP" or use a comma before PB.
  const match =
    lang === 'en'
      ? text.match(/^(\d+(?:\/\d+)?) \((?:XP ([\d,]+)|([\d,]+) XP)(?:, or ([\d,]+) in lair)?[;,] PB \+(\d+)\)$/)
      : text.match(/^(\d+(?:\/\d+)?) \((?:EP ([\d.]+)|([\d.]+) EP)(?:,? oder ([\d.]+) im Hort)?[;,] ÜB \+(\d+)\)$/);
  if (!match) throw new Error(`${context}: CR "${text}"`);
  const digits = (/** @type {string} */ value) => Number(value.replace(/[.,]/g, ''));
  return { cr: match[1], xp: digits(match[2] ?? match[3]), xpLair: match[4] ? digits(match[4]) : null, pb: Number(match[5]) };
}

/** Spell list labels inside a Spellcasting entry */
const SPELL_LIST_LABEL = /^\s*(?:<i>)?<b>\s*(?:<i>)?\s*(?:At Will|\d+\/Day(?: Each)?|Beliebig oft|(?:Je )?\d+-mal täglich)\s*[:.]?/i;

/**
 * Entries of one section. An entry starts at a line whose text begins with
 * a bold-italic name; indented lines start a new paragraph of the entry.
 * Italic lines before the first entry are the section intro (legendary
 * action uses).
 * @param {Line[]} lines
 * @param {string} context
 * @returns {ParsedSection}
 */
function parseSection(lines, context) {
  /** @type {{ raw: string, paragraphs: string[] }[]} */
  const entries = [];
  let intro = '';
  for (const line of lines) {
    const startsEntry = /^\s*(<i>)?<b>/.test(line.raw);
    const last = entries[entries.length - 1];
    const continuesName = !!last && last.paragraphs.length === 0 && nameOpen(last.raw);
    // A bold cross reference wrapped to the start of a line ("... into two new" + "**Ochre Jellies**")
    // (entry names end with "." or ":", cross references don't)
    const firstBold = line.raw.match(/<b>([\s\S]*?)<\/b>/)?.[1] ?? '';
    const midSentence = !!last && !/[.:]\s*$/.test(firstBold) && /[\p{L}\d,]$/u.test(last.raw.replace(/<\/?[bi]>/g, '').trim());
    // Spell lists of a Spellcasting entry ("**At Will:** ...") stay in that entry
    const listLine = SPELL_LIST_LABEL.test(line.raw);
    if (startsEntry && !continuesName && !midSentence && !listLine) {
      entries.push({ raw: line.raw.trim(), paragraphs: [] });
      continue;
    }
    if (entries.length === 0) {
      intro = joinText(intro, line.raw);
      continue;
    }
    const entry = entries[entries.length - 1];
    if (line.indent || listLine) {
      entry.paragraphs.push(entry.raw);
      entry.raw = line.raw.trim();
    } else {
      entry.raw = joinText(entry.raw, line.raw);
    }
  }
  return {
    intro: intro.trim() ? toMarkdown(intro) : null,
    entries: entries.map(({ raw, paragraphs }) => {
      const [first, ...more] = [...paragraphs, raw];
      const { name, rest } = splitName(first);
      if (!name) throw new Error(`${context}: entry without name: ${first.slice(0, 80)}`);
      const text = [rest, ...more].map(toMarkdown).join('\n\n').trim();
      return { name, text };
    }),
  };
}

/**
 * Splits the bold (often bold-italic) name off the start of an entry. Names
 * may span several bold runs ("Legendäre Resistenz (3-mal täglich, im Hort
 * 4-mal" + "täglich):"); an italic run opened before the name and still open
 * after it ("<i><b>Tentacle. </b>Melee Attack Roll: </i>") stays open.
 * @param {string} raw
 */
export function splitName(raw) {
  let rest = raw;
  let name = '';
  let italic = 0;
  for (;;) {
    const match = rest.match(/^\s*((?:<\/?i>\s*)*)<b>([\s\S]*?)<\/b>/);
    if (!match) break;
    italic += (match[1].match(/<i>/g) ?? []).length - (match[1].match(/<\/i>/g) ?? []).length;
    name += ` ${match[2]}`;
    rest = rest.slice(match[0].length);
    if (/[.:]\s*$/.test(match[2])) break;
  }
  const closing = rest.match(/^\s*<\/i>/);
  if (closing && italic > 0) {
    italic -= 1;
    rest = rest.slice(closing[0].length);
  }
  // "<i><b>Lightning Absorption</b></i>. Whenever ..." puts the period outside the bold run
  if (!/[.:]\s*$/.test(name)) rest = rest.replace(/^\s*[.:]/, '');
  if (italic > 0) rest = `<i>${rest.trimStart()}`;
  return {
    name: name.replace(/<\/?[bi]>/g, '').replace(/\s+/g, ' ').trim().replace(/[.:]$/, '').trim(),
    rest: rest.trim(),
  };
}

/** The bold name of an entry is still open when no bold run ended with "." or ":" yet */
function nameOpen(/** @type {string} */ raw) {
  const bold = [...raw.matchAll(/<b>([\s\S]*?)<\/b>/g)].map((m) => m[1]).join('');
  return !/[.:]\s*$/.test(bold.trim()) && !/<\/b>[^<]*[^\s<]/.test(raw.replace(/<\/?i>/g, ''));
}

/**
 * All stat blocks of one language, in PDF order.
 * @param {Lang} lang
 * @param {string[]} [warnings]  collects oddities of the PDFs that are kept
 * @returns {ParsedMonster[]}
 */
export function parseMonsters(lang, warnings = []) {
  const labels = LABELS[lang];
  /** @type {Record<string, string>} */
  const byLabel = Object.fromEntries(Object.entries(labels).map(([key, label]) => [label, key]));
  const titles = /** @type {Record<string, SectionKey>} */ (SECTION_TITLES[lang]);

  return statBlockLines(lang).map((block) => {
    const context = `[${lang}] ${block.name}`;
    let header = '';
    /** @type {Line[]} */
    const abilityLines = [];
    /** @type {Partial<Record<SectionKey, Line[]>>} */
    const sectionLines = {};
    /** @type {SectionKey | null} */
    let section = null;
    let inAbilities = false;
    for (const line of block.lines) {
      const text = plain(line);
      if (line.role === 'h5plain' && titles[text]) {
        section = titles[text];
        sectionLines[section] = [];
        continue;
      }
      if (section) {
        if (line.role === 'body' || line.role === 'h4' || line.role === 'h5') throw new Error(`${context}: ${line.role} line in a section: ${text}`);
        /** @type {Line[]} */ (sectionLines[section]).push(line);
        continue;
      }
      if (/^MOD (SAVE|RW)/.test(text)) {
        inAbilities = true;
        continue;
      }
      if (inAbilities && !byLabel[labelOf(line) ?? ""]) {
        abilityLines.push(line);
        continue;
      }
      inAbilities = false;
      header = joinText(header, line.raw);
    }

    // Split the header at its bold labels; the text before the first is the type line.
    const parts = header.replace(/<b>(\s*)<\/b>/g, "$1").split(/<b>\s*([^<]+?)\s*<\/b>/);
    const typeLine = parts[0].replace(/<\/?[bi]>/g, '').replace(/\s+/g, ' ').trim();
    /** @type {Record<string, string>} */
    const fields = {};
    for (let index = 1; index < parts.length; index += 2) {
      const key = byLabel[parts[index]];
      if (!key) throw new Error(`${context}: unknown label "${parts[index]}"`);
      if (fields[key] !== undefined) throw new Error(`${context}: label "${parts[index]}" twice`);
      fields[key] = parts[index + 1].replace(/<\/?[bi]>/g, '').replace(/\s+/g, ' ').trim();
    }

    for (const key of ['ac', 'initiative', 'hp', 'speed', 'senses', 'languages', 'cr']) {
      if (fields[key] === undefined) throw new Error(`${context}: no ${key}`);
    }
    const ac = fields.ac.match(/^(\d+)/);
    const initiative = fields.initiative.match(/^([+−–-]\d+) \((\d+)\)$/);
    const hp = fields.hp.match(/^(\d+)(?: \((.+)\))?$/);
    if (!ac || !initiative || !hp) throw new Error(`${context}: AC "${fields.ac}", initiative "${fields.initiative}" or HP "${fields.hp}"`);
    if (number(initiative[1]) + 10 !== Number(initiative[2])) warnings.push(`${context}: initiative ${fields.initiative} (the bonus is kept)`);
    const hpFormula = hp[2] ? hp[2].replace(/\s+/g, '').replace(/W/g, 'd').replace(/[−–]/g, '-') : null;
    if (hpFormula && !/^\d+d\d+([+-]\d+)?$/.test(hpFormula)) throw new Error(`${context}: HP formula ${hp[2]}`);

    /** @type {Partial<Record<DetailKey, string>>} */
    const details = {};
    for (const key of DETAIL_KEYS) if (fields[key] !== undefined) details[key] = fields[key];

    /** @type {Partial<Record<SectionKey, ParsedSection>>} */
    const sections = {};
    for (const key of SECTION_KEYS) {
      const list = sectionLines[key];
      if (list) sections[key] = parseSection(list, `${context} ${key}`);
    }
    if (!typeLine) throw new Error(`${context}: no type line`);

    return {
      name: block.name,
      page: block.page,
      group: block.group,
      typeLine: typeLine.trim(),
      ac: Number(ac[1]),
      acText: fields.ac.trim(),
      initiative: number(initiative[1]),
      hp: Number(hp[1]),
      hpFormula,
      speed: fields.speed.trim(),
      abilities: parseAbilities(abilityLines, context, warnings),
      details,
      crText: fields.cr.trim(),
      ...parseCr(lang, fields.cr.trim(), context),
      sections,
    };
  });
}

// ---------------------------------------------------------------------------
// Matching English and German stat blocks
// ---------------------------------------------------------------------------

/** Mechanics both languages share; the HP formula differs in two blocks (PDF errors) */
const monsterKey = (/** @type {ParsedMonster} */ m) =>
  [m.cr, m.ac, m.hp, m.initiative, m.abilities.map((a) => `${a.score}/${a.save}`).join(',')].join('|');

/**
 * Pairs every English stat block with its German counterpart by challenge
 * rating, AC, HP, initiative and ability scores with saves. `overrides`
 * (English name -> German name) settles what the data can't.
 * @param {ParsedMonster[]} en
 * @param {ParsedMonster[]} de
 * @param {Record<string, string>} overrides
 */
export function matchMonsters(en, de, overrides) {
  /** @type {{ en: ParsedMonster, de: ParsedMonster }[]} */
  const pairs = [];
  /** @type {string[]} */
  const problems = [];
  const used = new Set();
  for (const [enName, deName] of Object.entries(overrides)) {
    const a = en.find((m) => m.name === enName);
    const b = de.find((m) => m.name === deName);
    if (!a || !b) throw new Error(`monster override ${enName} -> ${deName}: not found`);
    pairs.push({ en: a, de: b });
    used.add(b);
  }
  /** @type {Map<string, ParsedMonster[]>} */
  const byKey = new Map();
  for (const m of de) if (!used.has(m)) byKey.set(monsterKey(m), [...(byKey.get(monsterKey(m)) ?? []), m]);
  for (const m of en) {
    if (m.name in overrides) continue;
    const candidates = byKey.get(monsterKey(m)) ?? [];
    if (candidates.length !== 1) problems.push(`${m.name}: ${candidates.length} candidates (${candidates.map((c) => c.name).join(', ')})`);
    else pairs.push({ en: m, de: candidates[0] });
  }
  if (problems.length) throw new Error(`monsters could not be matched:\n  ${problems.join('\n  ')}`);
  if (new Set(pairs.map((p) => p.de)).size !== pairs.length) throw new Error('a German stat block was matched twice');
  return pairs;
}

/** Game terms per language, so entries without numbers can still be paired */
const TERMS = [
  ['Acid', 'Säure'], ['Bludgeoning', 'Wucht'], ['Cold', 'Kälte'], ['Fire', 'Feuer'], ['Force', 'Energie'],
  ['Lightning', 'Blitz'], ['Necrotic', 'nekrotisch'], ['Piercing', 'Stich'], ['Poison', 'Gift'], ['Psychic', 'psychisch'],
  ['Radiant', 'gleißend'], ['Slashing', 'Hieb'], ['Thunder', 'Schall'],
  ['Blinded', 'blind'], ['Charmed', 'bezaubert'], ['Deafened', 'taub'], ['Frightened', 'verängstigt'], ['Grappled', 'gepackt'],
  ['Incapacitated', 'kampfunfähig'], ['Invisible', 'unsichtbar'], ['Paralyzed', 'gelähmt'], ['Petrified', 'versteinert'],
  ['Poisoned', 'vergiftet'], ['Prone', 'liegend'], ['Restrained', 'festgesetzt'], ['Stunned', 'betäubt'], ['Unconscious', 'bewusstlos'],
  ['Strength', 'Stärke'], ['Dexterity', 'Geschicklichkeit'], ['Constitution', 'Konstitution'], ['Intelligence', 'Intelligenz'],
  ['Wisdom', 'Weisheit'], ['Charisma', 'Charisma'], ['Melee', 'Nahkampf'], ['Ranged', 'Fernkampf'], ['Recharge', 'Aufladung'],
  ['Multiattack', 'Mehrfachangriff'], ['Spellcasting', 'Zauberwirken'], ['Legendary Resistance', 'Legendäre Resistenz'],
  ['Amphibious', 'Amphibisch'], ['Magic Resistance', 'Magieresistenz'], ['Pack Tactics', 'Rudeltaktik'], ['Spider Climb', 'Spinnenklettern'],
  ['Sunlight', 'Sonnenlicht'], ['Teleport', 'Teleport'], ['Hit Points', 'Trefferpunkte'], ['Emanation', 'Ausströmung'],
  ['Cone', 'Kegel'], ['Line', 'Linie'], ['Sphere', 'Kugel'], ['Cube', 'Würfel'], ['Cylinder', 'Zylinder'],
];

/** Numbers that mean the same in both languages: dice, DCs, bonuses, uses, recharge ranges */
export function entrySignature(/** @type {ParsedEntry} */ entry) {
  // "2d6 + 5" and "2W6+5" alike
  const text = `${entry.name} ${entry.text}`.replace(/(\d)\s*([+−-])\s*(\d)/g, '$1$2$3');
  return [...text.matchAll(/\d+[dW]\d+|(?:DC|SG) \d+|\+\d+|\d+\/(?:Day|Tag)|\d+-mal|\d+[–-]\d+(?=\))/g)]
    .map((m) => m[0].replace(/(\d)W(\d)/, '$1d$2').replace('SG', 'DC').replace(/^(\d+)-mal$/, '$1/Day').replace('/Tag', '/Day').replace('–', '-'))
    .sort();
}

/** @param {Lang} lang @param {ParsedEntry} entry */
const entryTerms = (lang, entry) => {
  const text = `${entry.name} ${entry.text}`.toLowerCase();
  return TERMS.filter((pair) => text.includes(pair[lang === 'en' ? 0 : 1].toLowerCase())).map((pair) => pair[0]);
};

/**
 * Validation of a pair, tolerant to how the two PDFs phrase the same entry:
 * the German text often names a save DC once where the English repeats it
 * (or leaves it to the context), and attack and damage modifiers are
 * printed inconsistently. Dice, recharge ranges and uses per day must agree.
 * @param {string[]} a English signature
 * @param {string[]} b German signature
 */
function signaturesAgree(a, b) {
  const core = (/** @type {string[]} */ tokens) => [...new Set(tokens.filter((t) => !t.startsWith('+') && !t.startsWith('DC ')))].sort().join(',');
  const dcs = (/** @type {string[]} */ tokens) => new Set(tokens.filter((t) => t.startsWith('DC ')));
  const dcA = dcs(a);
  return core(a) === core(b) && [...dcs(b)].every((dc) => dcA.has(dc));
}

/** Size of the multiset intersection */
function overlap(/** @type {string[]} */ a, /** @type {string[]} */ b) {
  const rest = [...b];
  let count = 0;
  for (const item of a) {
    const index = rest.indexOf(item);
    if (index >= 0) {
      count++;
      rest.splice(index, 1);
    }
  }
  return count;
}

/**
 * Pairs the entries of one section. The German PDF keeps the order of
 * actions but sorts traits alphabetically, so pairs are chosen greedily by
 * shared numbers, then shared game terms, then position. Every pair must
 * end up with identical numbers; `fixed` lists German names per English
 * entry name for pairs the data can't settle.
 * @param {ParsedEntry[]} en
 * @param {ParsedEntry[]} de
 * @param {Record<string, string>} fixed
 * @param {string} context
 * @returns {[ParsedEntry, ParsedEntry][]}
 */
export function matchEntries(en, de, fixed, context) {
  if (en.length !== de.length) throw new Error(`${context}: ${en.length} English and ${de.length} German entries`);
  /** @type {[ParsedEntry, ParsedEntry][]} */
  const pairs = [];
  const freeEn = new Set(en);
  const freeDe = new Set(de);
  for (const a of en) {
    const target = fixed[a.name];
    if (target === undefined) continue;
    const b = de.find((entry) => entry.name === target);
    if (!b) throw new Error(`${context}: fixed entry ${a.name} -> ${target} not found`);
    pairs.push([a, b]);
    freeEn.delete(a);
    freeDe.delete(b);
  }
  /** @type {Map<ParsedEntry, string[]>} */
  const signatures = new Map([...en, ...de].map((e) => [e, entrySignature(e)]));
  /** @type {{ a: ParsedEntry, b: ParsedEntry, score: number }[]} */
  const candidates = [];
  for (const a of freeEn) {
    for (const b of freeDe) {
      const sa = /** @type {string[]} */ (signatures.get(a));
      const sb = /** @type {string[]} */ (signatures.get(b));
      const shared = overlap(sa, sb);
      const differing = sa.length + sb.length - 2 * shared;
      const terms = overlap(entryTerms('en', a), entryTerms('de', b));
      const position = en.indexOf(a) === de.indexOf(b) ? 0.5 : 0;
      candidates.push({ a, b, score: shared * 4 - differing * 4 + terms + position });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  for (const { a, b } of candidates) {
    if (!freeEn.has(a) || !freeDe.has(b)) continue;
    pairs.push([a, b]);
    freeEn.delete(a);
    freeDe.delete(b);
  }
  /** @type {string[]} */
  const problems = [];
  for (const [a, b] of pairs) {
    if (fixed[a.name] !== undefined) continue;
    const sa = /** @type {string[]} */ (signatures.get(a));
    const sb = /** @type {string[]} */ (signatures.get(b));
    if (!signaturesAgree(sa, sb)) problems.push(`${a.name} -> ${b.name}: ${sa.join(',')} vs ${sb.join(',')}`);
  }
  if (problems.length) throw new Error(`${context}: entries differ\n    ${problems.join('\n    ')}`);
  return en.map((a) => /** @type {[ParsedEntry, ParsedEntry]} */ (pairs.find((pair) => pair[0] === a)));
}

const SIZE_WORDS = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
const TYPE_LINE = new RegExp(
  `^(${SIZE_WORDS.join('|')})(?: or (${SIZE_WORDS.join('|')}))? (?:Swarm of (${SIZE_WORDS.join('|')}) )?([A-Za-z]+?)s?(?: \\(([^)]+)\\))?, ([A-Za-z ]+)$`,
);

/**
 * Sizes, creature type and alignment from the English type line
 * ("Medium or Small Humanoid (Wizard), Neutral", "Large Swarm of Tiny Beasts, Unaligned").
 * @param {string} line
 */
export function parseTypeLine(line) {
  const match = line.match(TYPE_LINE);
  if (!match) throw new Error(`type line not understood: ${line}`);
  const [, size, other, swarm, type, , alignment] = match;
  return {
    sizes: [size, ...(other ? [other] : [])].map((s) => s.toLowerCase()),
    creatureType: type.toLowerCase(),
    ...(swarm ? { swarmOf: swarm.toLowerCase() } : {}),
    alignment: alignment.toLowerCase().replace(/ /g, '-').replace('neutral-neutral', 'neutral'),
  };
}

/**
 * Walking speed and the other movement modes from the English speed line
 * ("40 ft., Fly 80 ft. (hover), Swim 40 ft."). Conditional speeds ("40 ft.
 * (bear form only)") stay in the printed text only.
 * @param {string} line
 */
export function parseSpeed(line) {
  const walk = line.match(/^(\d+) ft\./);
  if (!walk) throw new Error(`speed line not understood: ${line}`);
  /** @type {Record<string, number | boolean>} */
  const speed = { walk: Number(walk[1]) };
  for (const part of line.split(/,\s*/).slice(1)) {
    const mode = part.match(/^(Burrow|Climb|Fly|Swim)(?: or (Burrow|Climb|Fly|Swim))? (\d+) ft\.(.*)$/);
    if (!mode) continue;
    if (/form only/.test(mode[4])) continue;
    for (const name of [mode[1], mode[2]].filter(Boolean)) speed[name.toLowerCase()] = Number(mode[3]);
    if (/hover/.test(mode[4])) speed.hover = true;
  }
  return speed;
}

/** Passive Perception from the English senses line */
export function passivePerception(/** @type {string} */ senses) {
  const match = senses.match(/Passive Perception (\d+)/);
  if (!match) throw new Error(`no Passive Perception in: ${senses}`);
  return Number(match[1]);
}
