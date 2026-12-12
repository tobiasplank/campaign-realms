// @ts-check
/**
 * Spell descriptions of the SRD 5.2.1 PDFs (chapter "Spells" / "Zauber").
 *
 * Every spell starts with a heading, an italic line with level, school and
 * class lists ("*Level 2 Evocation (Wizard)*", "*Hervorrufungszauber 2.
 * Grades (Magier)*") and a stat box (casting time, range, components,
 * duration). Spells are found by that italic line, not by the heading style:
 * one English heading is set in small caps and arrives garbled.
 *
 * The German PDF sorts spells by their German names, so both languages are
 * parsed separately and matched afterwards (see matchSpells).
 */
import { joinText, toMarkdown } from './pdfxml.mjs';
import { parseTable, tableMarkdown } from './tables.mjs';
import { documentBlocks, findHeading, sectionRange } from './sections.mjs';

/** @typedef {'en'|'de'} Lang */
/** @typedef {import('./pdfxml.mjs').Block} Block */

/**
 * @typedef {object} ParsedSpell
 * @property {string} name
 * @property {number} level           0 = cantrip
 * @property {string} school
 * @property {string[]} classes       class slugs, sorted
 * @property {string} castingTime
 * @property {string} range
 * @property {string} components      verbatim ("V, S, M (a bell)")
 * @property {('V'|'S'|'M')[]} componentLetters
 * @property {string | null} material
 * @property {string} duration
 * @property {boolean} ritual
 * @property {boolean} concentration
 * @property {string[]} paragraphs    Markdown; tables as `{{table:N}}`
 * @property {Block[]} tables         raw table blocks, in order
 * @property {boolean} statBlock      contains a creature stat block (not imported)
 */

export const SPELL_SCHOOLS = /** @type {const} */ ([
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
]);

const EN_SCHOOLS = Object.fromEntries(SPELL_SCHOOLS.map((school) => [school[0].toUpperCase() + school.slice(1), school]));
/** German school names appear as "Bannzauber", "Hervorrufungszauber", "Zaubertrick der Hervorrufung", "des Banns" */
const DE_SCHOOLS = /** @type {const} */ ([
  ['Bann', 'abjuration'],
  ['Beschwörung', 'conjuration'],
  ['Erkenntnis', 'divination'],
  ['Verzauberung', 'enchantment'],
  ['Hervorrufung', 'evocation'],
  ['Illusion', 'illusion'],
  ['Nekromantie', 'necromancy'],
  ['Verwandlung', 'transmutation'],
]);

const CLASS_NAMES = {
  Bard: 'bard',
  Cleric: 'cleric',
  Druid: 'druid',
  Paladin: 'paladin',
  Ranger: 'ranger',
  Sorcerer: 'sorcerer',
  Warlock: 'warlock',
  Wizard: 'wizard',
  Barde: 'bard',
  Kleriker: 'cleric',
  Druide: 'druid',
  Waldläufer: 'ranger',
  Zauberer: 'sorcerer',
  Hexenmeister: 'warlock',
  Magier: 'wizard',
};

const HEADER = /^\*([^*]+) \(([^)]*)\)\*$/;
const TRAP = /^\*(Deadly|Nuisance) Trap|^\*(Tödliche|Lästige) Falle/;

const LABELS = {
  en: { castingTime: ['Casting Time'], range: ['Range'], components: ['Components', 'Component'], duration: ['Duration'] },
  de: { castingTime: ['Zeitaufwand'], range: ['Reichweite'], components: ['Komponenten', 'Komponente'], duration: ['Wirkungsdauer'] },
};

/** @param {Block | undefined} block */
const isSpellHeader = (block) => !!block && block.role === 'body' && HEADER.test(block.markdown) && !TRAP.test(block.markdown);

/**
 * @param {Lang} lang
 * @param {string} line
 */
function parseHeader(lang, line) {
  const match = line.match(HEADER);
  if (!match) throw new Error(`[${lang}] not a spell header: ${line}`);
  const [, head, list] = match;
  const classes = list.split(/,\s*/).map((name) => {
    const slug = CLASS_NAMES[/** @type {keyof typeof CLASS_NAMES} */ (name.trim())];
    if (!slug) throw new Error(`[${lang}] unknown class "${name}" in ${line}`);
    return slug;
  });
  /** @type {number} */
  let level;
  /** @type {string | undefined} */
  let school;
  if (lang === 'en') {
    const leveled = head.match(/^Level (\d) (\w+)$/);
    const cantrip = head.match(/^(\w+) Cantrip$/);
    level = leveled ? Number(leveled[1]) : 0;
    school = EN_SCHOOLS[(leveled ?? cantrip)?.[leveled ? 2 : 1] ?? ''];
  } else {
    const leveled = head.match(/^(\S+?)zauber (\d)\. Grades$/);
    const cantrip = head.match(/^Zaubertrick de[rs] (\S+)$/);
    level = leveled ? Number(leveled[2]) : 0;
    const word = (leveled ?? cantrip)?.[1] ?? '';
    school = DE_SCHOOLS.find(([prefix]) => word.startsWith(prefix))?.[1];
  }
  if (!school) throw new Error(`[${lang}] unknown school in ${line}`);
  return { level, school, classes: classes.sort() };
}

/**
 * Reads the stat box fields from the small blocks of a spell.
 * @param {Lang} lang
 * @param {string} text
 * @param {string} context
 */
function parseStats(lang, text, context) {
  /** @type {Record<string, string>} */
  const values = {};
  for (const match of text.matchAll(/\*\*([^*]+?):\*\*\s*([\s\S]*?)(?=\s*\*\*[^*]+?:\*\*|$)/g)) {
    values[match[1].trim()] = match[2].trim();
  }
  /** @param {keyof typeof LABELS.en} field */
  const take = (field) => {
    const label = LABELS[lang][field].find((candidate) => values[candidate] !== undefined);
    if (!label) throw new Error(`${context}: no ${field} in "${text}"`);
    return values[label];
  };
  const components = take('components');
  const letters = components
    .replace(/\(.*\)/s, '')
    .split(/,\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part === 'G' ? 'S' : part));
  for (const letter of letters) if (!['V', 'S', 'M'].includes(letter)) throw new Error(`${context}: component "${letter}"`);
  const open = components.indexOf('(');
  const material = open >= 0 ? components.slice(open + 1, components.lastIndexOf(')')).trim() : null;
  const castingTime = take('castingTime');
  const duration = take('duration');
  return {
    castingTime,
    range: take('range'),
    components,
    componentLetters: /** @type {('V'|'S'|'M')[]} */ (letters),
    material,
    duration,
    ritual: /\bRitual\b/.test(castingTime),
    concentration: /^(Concentration|Konzentration)\b/.test(duration),
  };
}

const startsLowercase = (/** @type {string} */ text) => /^[a-zäöüß]/.test(text.replace(/^[*_]+/, ''));
const STAT_LABEL = /^\*\*(Casting Time|Range|Components?|Duration|Zeitaufwand|Reichweite|Komponenten?|Wirkungsdauer):\*\*/;

/**
 * All spells of one language, in PDF order.
 * @param {Lang} lang
 * @returns {ParsedSpell[]}
 */
export function parseSpells(lang) {
  const blocks = documentBlocks(lang);
  const heading = findHeading(blocks, lang === 'en' ? 'Spell Descriptions' : 'Beschreibungen der Zauber', { role: 'h2' });
  if (heading === -1) throw new Error(`[${lang}] spell descriptions not found`);
  const [start, end] = sectionRange(blocks, heading);

  /** @type {number[]} */
  const headers = [];
  for (let i = start; i < end; i++) if (isSpellHeader(blocks[i])) headers.push(i);

  return headers.map((index, n) => {
    const stop = n + 1 < headers.length ? headers[n + 1] - 1 : end;
    const name = blocks[index - 1].text.trim();
    const context = `[${lang}] ${name}`;
    const header = parseHeader(lang, blocks[index].markdown);

    let statText = '';
    /** @type {string[]} */
    const paragraphs = [];
    /** @type {Block[]} */
    const tables = [];
    let statBlock = false;
    for (let i = index + 1; i < stop; i++) {
      const block = blocks[i];
      // A creature stat block (h3 title) runs to the end of the spell.
      if (block.role === 'h3') {
        statBlock = true;
        break;
      }
      if (block.role === 'small' && (STAT_LABEL.test(block.markdown) || (!paragraphs.length && !tables.length && statText))) {
        statText += ` ${block.markdown}`;
        continue;
      }
      if (block.role === 'small') {
        if (block.markdown === '-') continue;
        paragraphs.push(`{{table:${tables.length}}}`);
        tables.push(block);
        continue;
      }
      if (block.role !== 'body') continue;
      // Stat lines set in body type (Chill Touch): only the first line is the
      // value, the rest of the block is the description.
      if (STAT_LABEL.test(block.markdown) && !paragraphs.length) {
        statText += ` ${toMarkdown(block.lines[0].raw)}`;
        const rest = block.lines.slice(1).reduce((text, line) => joinText(text, line.raw), '');
        if (rest.trim()) paragraphs.push(toMarkdown(rest));
        continue;
      }
      const previous = paragraphs[paragraphs.length - 1];
      if (previous && !previous.startsWith('{{') && startsLowercase(block.markdown)) paragraphs[paragraphs.length - 1] += ` ${block.markdown}`;
      else paragraphs.push(block.markdown);
    }
    return { name, ...header, ...parseStats(lang, statText, context), paragraphs, tables, statBlock };
  });
}

// ---------------------------------------------------------------------------
// Matching English and German spells
// ---------------------------------------------------------------------------

/** Feet in the English PDF, meters in the German one (30 feet = 9 Meter) */
function rangeKey(/** @type {Lang} */ lang, /** @type {string} */ range) {
  const text = range.toLowerCase();
  if (/^(self|selbst)/.test(text)) return `self:${distanceKey(lang, text)}`;
  if (/^(touch|berührung)/.test(text)) return 'touch';
  if (/^(sight|sicht)/.test(text)) return 'sight';
  if (/^(unlimited|unbegrenzt)/.test(text)) return 'unlimited';
  if (/^(special|speziell)/.test(text)) return 'special';
  return distanceKey(lang, text);
}

/** Distances normalized to feet; miles and kilometers as miles */
function distanceKey(/** @type {Lang} */ lang, /** @type {string} */ text) {
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*-?\s*(feet|foot|fuß|meter|metern|m\b|miles?|meilen?|kilometer|kilometern|km\b)/);
  if (!match) return '';
  const value = Number(match[1].replace(',', '.'));
  const unit = match[2];
  if (/mile|meile/.test(unit)) return `${value}mi`;
  if (/kilometer|km/.test(unit)) return `${Math.round(value / 1.6)}mi`;
  if (lang === 'de' && /^m/.test(unit)) return `${Math.round(value / 0.3)}ft`;
  return `${value}ft`;
}

const dice = (/** @type {ParsedSpell} */ spell) =>
  (spell.paragraphs.join(' ').match(/\d+[dW]\d+/g) ?? [])
    .map((d) => d.replace('W', 'd'))
    .sort()
    .join(',');

const durationNumber = (/** @type {string} */ text) => text.match(/\d+/)?.[0] ?? (/(instant|unmittelbar)/i.test(text) ? 'i' : '');

/** Mechanics both languages share */
const groupKey = (/** @type {ParsedSpell} */ s) =>
  [s.level, s.school, s.classes.join('+'), s.ritual, s.concentration, s.componentLetters.join('')].join('|');

/**
 * Pairs every English spell with its German counterpart. Spells are grouped
 * by level, school, classes, ritual, concentration and components; within a
 * group, range, duration and dice decide. `overrides` (English name ->
 * German name) settles what the data can't: the build fails on any group it
 * can't resolve unambiguously.
 * @param {ParsedSpell[]} en
 * @param {ParsedSpell[]} de
 * @param {Record<string, string>} overrides
 * @returns {{ en: ParsedSpell, de: ParsedSpell }[]}
 */
export function matchSpells(en, de, overrides) {
  /** @type {{ en: ParsedSpell, de: ParsedSpell }[]} */
  const pairs = [];
  const usedDe = new Set();
  const byName = new Map(de.map((spell) => [spell.name, spell]));
  for (const [enName, deName] of Object.entries(overrides)) {
    const enSpell = en.find((spell) => spell.name === enName);
    const deSpell = byName.get(deName);
    if (!enSpell || !deSpell) throw new Error(`spell override ${enName} -> ${deName}: not found`);
    // Overrides may settle differences between the PDFs (components), but
    // never level, school or class lists.
    const core = (/** @type {ParsedSpell} */ s) => [s.level, s.school, s.classes.join('+')].join('|');
    if (core(enSpell) !== core(deSpell)) throw new Error(`spell override ${enName} -> ${deName}: level, school or classes differ`);
    pairs.push({ en: enSpell, de: deSpell });
    usedDe.add(deSpell);
  }

  /** @type {Map<string, { en: ParsedSpell[], de: ParsedSpell[] }>} */
  const groups = new Map();
  const group = (/** @type {string} */ key) => groups.get(key) ?? groups.set(key, { en: [], de: [] }).get(key);
  for (const spell of en) if (!(spell.name in overrides)) group(groupKey(spell))?.en.push(spell);
  for (const spell of de) if (!usedDe.has(spell)) group(groupKey(spell))?.de.push(spell);

  /** @type {string[]} */
  const problems = [];
  const score = (/** @type {ParsedSpell} */ a, /** @type {ParsedSpell} */ b) =>
    (rangeKey('en', a.range) === rangeKey('de', b.range) ? 4 : 0) +
    (durationNumber(a.duration) === durationNumber(b.duration) ? 2 : 0) +
    (dice(a) === dice(b) ? 2 : 0) +
    (a.paragraphs.length === b.paragraphs.length ? 1 : 0);
  for (const [key, { en: enList, de: deList }] of groups) {
    if (enList.length !== deList.length) {
      problems.push(`${key}: EN [${enList.map((s) => s.name).join(', ')}] vs DE [${deList.map((s) => s.name).join(', ')}]`);
      continue;
    }
    const remaining = [...deList];
    for (const enSpell of enList) {
      const ranked = remaining.map((deSpell) => ({ deSpell, value: score(enSpell, deSpell) })).sort((a, b) => b.value - a.value);
      if (ranked.length > 1 && ranked[0].value === ranked[1].value) {
        problems.push(`${enSpell.name}: tie between ${ranked.filter((r) => r.value === ranked[0].value).map((r) => r.deSpell.name).join(', ')}`);
        continue;
      }
      pairs.push({ en: enSpell, de: ranked[0].deSpell });
      remaining.splice(remaining.indexOf(ranked[0].deSpell), 1);
    }
  }
  if (problems.length) throw new Error(`spells could not be matched:\n  ${problems.join('\n  ')}`);
  return pairs;
}

/**
 * Paragraphs of a spell with its tables rebuilt as Markdown. A table that
 * continues the previous one (split across columns or pages) is merged into
 * it.
 * @param {ParsedSpell} spell
 * @param {import('./tables.mjs').TableConfig[]} configs
 * @param {string} context
 */
export function spellParagraphs(spell, configs, context) {
  if (configs.length !== spell.tables.length) {
    throw new Error(`${context}: ${spell.tables.length} table block(s), ${configs.length} configured`);
  }
  /** @type {{ built: import('./tables.mjs').BuiltTable, config: import('./tables.mjs').TableConfig }[]} */
  const tables = [];
  /** @type {Map<number, number>} block index -> merged table index, or -1 when merged away */
  const placement = new Map();
  spell.tables.forEach((block, i) => {
    const config = configs[i];
    const built = parseTable(block.lines, config, `${context} table ${i}`);
    if (config.continues) {
      const previous = tables[tables.length - 1];
      if (!previous) throw new Error(`${context}: table ${i} continues nothing`);
      const target = previous.built.tables[previous.built.tables.length - 1];
      for (const table of built.tables) target.rows.push(...table.rows);
      placement.set(i, -1);
      return;
    }
    placement.set(i, tables.length);
    tables.push({ built, config });
  });
  return spell.paragraphs
    .map((paragraph) => {
      const match = paragraph.match(/^\{\{table:(\d+)\}\}$/);
      if (!match) return paragraph;
      const index = placement.get(Number(match[1])) ?? -1;
      return index === -1 ? null : tableMarkdown(tables[index].built, tables[index].config);
    })
    .filter((paragraph) => paragraph !== null);
}
