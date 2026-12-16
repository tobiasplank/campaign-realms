// @ts-check
/**
 * Builds the SRD 5.2.1 content files in src/data/srd/5.2.1/ from the
 * hand-authored sources (scripts/srd/sources/) and the texts of the English
 * and German SRD PDFs.
 *
 * Usage: pnpm srd:build [--pdf-dir <dir>]
 *
 * The PDFs are converted once with `pdftohtml -xml -i` (poppler-utils) into
 * scripts/srd/.cache/. They default to documentation/SRD_CC_v5.2.1.pdf and
 * documentation/DE_SRD_CC_v5.2.1.pdf. The generated JSON files are committed,
 * so the PDFs are only needed to rebuild them.
 *
 * Every description is taken verbatim from the PDFs (only line breaks,
 * hyphenation and emphasis are normalized). Exception: the few SRD 5.1
 * creatures in sources/monsters51.mjs (English from the SRD 5.1, German our
 * own translation; `edition: '5.1'`). The build fails if a heading or
 * run-in paragraph cannot be found in either language.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentBlocks, findHeading, section, sectionRange } from './lib/sections.mjs';
import { CLASSES, featureKeyAt } from './sources/classes.mjs';
import { SUBCLASSES } from './sources/subclasses.mjs';
import { CLASS_OPTIONS, OPTION_GRANTS } from './sources/classoptions.mjs';
import { parseClassTable } from './lib/classtable.mjs';
import { readLines } from './lib/pdfxml.mjs';
import { proficiencyBonus } from './sources/common.mjs';
import { itemSources } from './sources/items.mjs';
import { BACKGROUNDS, FEATS, LANGUAGES } from './sources/origins.mjs';
import { SPECIES } from './sources/species.mjs';
import { slugify, t } from './sources/common.mjs';
import { CLASS_GRANTS, FEAT_GRANTS, SPECIES_GRANTS, SUBCLASS_GRANTS } from './sources/grants.mjs';
import { matchSpells, parseSpells, spellParagraphs } from './lib/spells.mjs';
import { HEADING_FIXES, SPELL_MATCHES, SPELL_TABLES } from './sources/spells.mjs';
import { FEATURE_TABLES, SPELL_ALIASES } from './sources/featuretables.mjs';
import { parseSpellTables, spellTableMarkdown } from './lib/spelltable.mjs';
import { parseTable, tableMarkdown } from './lib/tables.mjs';
import { MONSTERS_51 } from './sources/monsters51.mjs';
import { crValue, DETAIL_KEYS, matchEntries, matchMonsters, parseMonsters, parseSpeed, parseTypeLine, passivePerception, SECTION_KEYS } from './lib/monsters.mjs';

/** @typedef {'en'|'de'} Lang */
/** @typedef {import('./lib/pdfxml.mjs').Block} Block */
/** @typedef {import('./sources/common.mjs').Text} Text */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = join(ROOT, 'scripts/srd/.cache');
const OUT = join(ROOT, 'src/data/srd/5.2.1');
/** @type {Lang[]} */
const LANGS = ['en', 'de'];
const PDF_NAMES = { en: 'SRD_CC_v5.2.1.pdf', de: 'DE_SRD_CC_v5.2.1.pdf' };

// ---------------------------------------------------------------------------
// PDF conversion
// ---------------------------------------------------------------------------

function convertPdfs() {
  const flag = process.argv.indexOf('--pdf-dir');
  const pdfDir = flag > 0 ? resolve(process.argv[flag + 1]) : join(ROOT, 'documentation');
  mkdirSync(CACHE, { recursive: true });
  for (const lang of LANGS) {
    if (existsSync(join(CACHE, `${lang}.xml`))) continue;
    const pdf = join(pdfDir, PDF_NAMES[lang]);
    if (!existsSync(pdf)) throw new Error(`missing ${pdf} (pass --pdf-dir)`);
    console.log(`Converting ${pdf}`);
    execFileSync('pdftohtml', ['-xml', '-i', '-q', '-nodrm', pdf, join(CACHE, lang)]);
  }
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

/** @param {(lang: Lang) => string} fn @returns {Text} */
const perLang = (fn) => ({ en: fn('en'), de: fn('de') });

const startsLowercase = (/** @type {string} */ text) => /^[a-zäöüß]/.test(text.replace(/^[*_]+/, ''));

/**
 * Body paragraphs as Markdown. Paragraphs that continue after a table or
 * column break (starting with a lowercase letter, or following a paragraph
 * without final punctuation) are joined to the previous. `tableFor` renders
 * non-body blocks that are tables; they are placed after the paragraph they
 * interrupt.
 * @param {Block[]} blocks
 */
function paragraphs(blocks, tableFor = (/** @type {Block} */ _block) => /** @type {string | null} */ (null)) {
  /** @type {string[]} */
  const out = [];
  // Tables follow the paragraph they interrupt.
  /** @type {string[]} */
  let pending = [];
  for (const block of blocks) {
    if (block.role !== 'body') {
      const table = tableFor(block);
      if (table) pending.push(table);
      continue;
    }
    // German nouns start uppercase: an unfinished previous paragraph continues too.
    const last = out[out.length - 1];
    const unfinished = last !== undefined && !/[.:!?)“”"*|]$/.test(last) && !block.markdown.startsWith('- ');
    if (last !== undefined && (startsLowercase(block.markdown) || unfinished)) out[out.length - 1] += ` ${block.markdown}`;
    else {
      out.push(...pending, block.markdown);
      pending = [];
    }
  }
  out.push(...pending);
  return out;
}

const RUN_IN = /^\*\*(.+?)[.:]\*\*\s*/;

/**
 * Splits body blocks into run-in groups: "**Darkvision.** You have ..." starts
 * a group named "Darkvision"; following paragraphs without a run-in belong to
 * it. Text before the first run-in is returned as `intro`.
 * @param {Block[]} blocks
 */
function runInGroups(blocks) {
  /** @type {{ name: string, paragraphs: string[] }[]} */
  const groups = [];
  /** @type {string[]} */
  const intro = [];
  for (const text of paragraphs(blocks)) {
    const match = text.match(RUN_IN);
    if (match) groups.push({ name: match[1].trim(), paragraphs: [text.slice(match[0].length)] });
    else if (groups.length) groups[groups.length - 1].paragraphs.push(text);
    else intro.push(text);
  }
  return { intro, groups };
}

const normalize = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * @param {{ name: string, paragraphs: string[] }[]} groups
 * @param {string} name
 * @param {string} context
 */
function takeGroup(groups, name, context) {
  const group = groups.find((g) => normalize(g.name) === normalize(name));
  if (!group) throw new Error(`${context}: run-in "${name}" not found (have: ${groups.map((g) => g.name).join(', ')})`);
  return group.paragraphs.join('\n\n');
}

const empty = () => ({ en: '', de: '' });

/**
 * Grants of one entry by key; fails on keys that match no feature, so a typo
 * in sources/grants.mjs cannot silently drop mechanics.
 * @param {Record<string, Record<string, unknown[]>>} table
 * @param {string} slug
 * @param {string[]} keys
 */
function grantsFor(table, slug, keys) {
  const entry = table[slug] ?? {};
  for (const key of Object.keys(entry)) if (!keys.includes(key)) throw new Error(`grants for unknown ${slug}.${key}`);
  return (/** @type {string} */ key) => (entry[key] ? { grants: entry[key] } : {});
}

// ---------------------------------------------------------------------------
// Chapters
// ---------------------------------------------------------------------------

const CHAPTERS = {
  classes: { en: 'Classes', de: 'Klassen' },
  origins: { en: 'Character Origins', de: 'Charakterherkunft' },
  feats: { en: 'Feats', de: 'Talente' },
  equipment: { en: 'Equipment', de: 'Ausrüstung' },
};

/** @param {keyof typeof CHAPTERS} chapter @param {Lang} lang */
function chapterRange(chapter, lang) {
  const blocks = documentBlocks(lang);
  const index = findHeading(blocks, CHAPTERS[chapter][lang], { role: 'chapter' });
  if (index === -1) throw new Error(`[${lang}] chapter not found: ${CHAPTERS[chapter][lang]}`);
  return sectionRange(blocks, index);
}

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

/** Feature heading of a class or subclass feature */
const featureHeading = (/** @type {Lang} */ lang, /** @type {{ level: number, name: Text }} */ feature) =>
  lang === 'en' ? `Level ${feature.level}: ${feature.name.en}` : `${feature.level}. Stufe: ${feature.name.de}`;

/** Spell slugs by name in one language (built after the spells) */
const spellSlugs = (/** @type {Lang} */ lang) =>
  new Map([...spellRows.map((row) => /** @type {[string, string]} */ ([row.name[lang], row.slug])), ...Object.entries(SPELL_ALIASES[lang])]);

/**
 * Description of a class or subclass feature, searched within the class
 * section, with the tables configured in sources/featuretables.mjs.
 * Returns the spell tables too (for `prepared-spells` grants).
 * @param {Record<Lang, { range: readonly [number, number] }>} sections
 * @param {{ key: string, level: number, name: Text }} feature
 * @param {string} owner  class or subclass slug
 */
function featureDescription(sections, feature, owner) {
  const config = FEATURE_TABLES[`${owner}/${feature.key}`];
  usedFeatureTables.add(`${owner}/${feature.key}`);
  /** @type {Record<Lang, import('./lib/spelltable.mjs').SpellTable[]>} */
  const spellTables = { en: [], de: [] };
  const description = perLang((lang) => {
    const { blocks } = section(lang, featureHeading(lang, feature), { role: 'h5', within: sections[lang].range });
    const tableBlocks = blocks.filter((block) => block.role !== 'body');
    if (config && config[lang].length !== tableBlocks.length) {
      throw new Error(`[${lang}] ${owner}/${feature.key}: ${tableBlocks.length} table blocks, ${config[lang].length} configured`);
    }
    const context = `[${lang}] ${owner}/${feature.key}`;
    return paragraphs(blocks, (block) => {
      const entry = config?.[lang][tableBlocks.indexOf(block)];
      if (!entry) return null;
      if ('table' in entry) return tableMarkdown(parseTable(block.lines, entry.table, context), entry.table);
      const tables = parseSpellTables(block.lines, entry.spells, spellSlugs(lang), context);
      spellTables[lang].push(...tables);
      return tables.map((table) => spellTableMarkdown(table, entry.spells)).join('\n\n');
    }).join('\n\n');
  });
  return { description, grants: spellGrants(spellTables, config?.options, `${owner}/${feature.key}`) };
}

/**
 * `prepared-spells` grants from the spell tables of a feature; with options,
 * a choice with one option per table. English and German tables must list
 * the same spells.
 * @param {Record<Lang, import('./lib/spelltable.mjs').SpellTable[]>} tables
 * @param {Record<string, string> | undefined} options  English title -> option key
 * @param {string} context
 */
function spellGrants(tables, options, context) {
  if (!tables.en.length && !tables.de.length) return [];
  const spellsOf = (/** @type {import('./lib/spelltable.mjs').SpellTable} */ table) =>
    table.rows.flatMap((row) => row.spells.map((spell) => ({ level: row.level, spell })));
  const signature = (/** @type {import('./lib/spelltable.mjs').SpellTable} */ table) =>
    JSON.stringify(spellsOf(table).map(({ level, spell }) => `${level}:${spell}`).sort());
  if (tables.en.length !== tables.de.length) throw new Error(`${context}: spell tables differ between languages`);
  const pairs = tables.en.map((en) => {
    const de = tables.de.find((candidate) => signature(candidate) === signature(en));
    if (!de) throw new Error(`${context}: no German table with the spells of "${en.title}"`);
    return { en, de };
  });
  if (!options) {
    if (pairs.length !== 1) throw new Error(`${context}: ${pairs.length} spell tables without options`);
    return [{ type: 'prepared-spells', spells: spellsOf(pairs[0].en) }];
  }
  return [
    {
      type: 'choice',
      key: 'spells',
      choose: 'option',
      count: 1,
      options: pairs.map(({ en, de }) => {
        const key = options[en.title];
        if (!key) throw new Error(`${context}: no option key for "${en.title}"`);
        return { key, name: { en: en.title, de: de.title }, grants: [{ type: 'prepared-spells', spells: spellsOf(en) }] };
      }),
    },
  ];
}

/** Class sections (h2) per language, by class slug */
const classSections = (/** @type {import('./sources/classes.mjs').ClassSource} */ source) =>
  perLangSections((lang) => section(lang, source.name[lang], { role: 'h2', within: chapterRange('classes', lang) }));

/** Class levels that grant subclass features, by class slug (from the class tables) */
const subclassLevels = new Map();

function buildClasses() {
  const englishLines = readLines(join(CACHE, 'en.xml'));
  return CLASSES.map((source) => {
    const sections = classSections(source);
    const grants = grantsFor(CLASS_GRANTS, source.slug, source.features.map((f) => f.key));
    const features = source.features.map((feature) => {
      const { description } = featureDescription(sections, feature, source.slug);
      return { key: feature.key, level: feature.level, name: feature.name, description, ...grants(feature.key) };
    });

    const rows = parseClassTable(englishLines, `${source.name.en} Features`, source.table);
    /** @type {number[]} */
    const subclassAt = [];
    const levels = rows.map(({ features: printed, counters, ...row }) => {
      if (row.proficiencyBonus !== proficiencyBonus(row.level)) throw new Error(`${source.slug} level ${row.level}: proficiency bonus`);
      const keys = [];
      for (const name of printed) {
        if (name === 'Subclass feature') subclassAt.push(row.level);
        else keys.push(featureKeyAt(source, name, row.level));
      }
      return { ...row, features: keys, ...(Object.keys(counters).length ? { counters } : {}) };
    });
    // Every feature heading must be listed in the table at its level.
    for (const feature of source.features) {
      if (!levels[feature.level - 1].features.includes(feature.key)) {
        throw new Error(`${source.slug}: ${feature.key} missing from the table at level ${feature.level}`);
      }
    }
    subclassLevels.set(source.slug, [source.data.subclassLevel, ...subclassAt]);
    return {
      slug: source.slug,
      name: source.name,
      description: empty(),
      data: {
        ...source.data,
        subclassFeatureLevels: [source.data.subclassLevel, ...subclassAt],
        levels,
        features,
        ...(CLASS_OPTIONS[source.slug] ? { optionLists: buildOptionLists(source, sections) } : {}),
      },
    };
  });
}

const OPTION_META = /^\*(Prerequisite|Voraussetzung|Cost|Kosten): ([^*]+)\*\s*/;

/**
 * Prerequisite of an option, parsed per language: minimum class level and a
 * required option ("Pact of the Blade Invocation" / "Anrufung Pakt der Klinge").
 * @param {Lang} lang
 * @param {string} text
 * @param {Map<string, string>} keysByName  option name in this language -> key
 * @param {string} context
 */
function parsePrerequisite(lang, text, keysByName, context) {
  /** @type {{ level?: number, option?: string }} */
  const parsed = {};
  for (const part of text.split(/,\s*/)) {
    const level = lang === 'en' ? part.match(/^Level (\d+)\+ \w+$/) : part.match(/^Ab (\d+)\. \w+stufe$/);
    const option = lang === 'en' ? part.match(/^(.+) Invocation$/) : part.match(/^Anrufung (.+)$/);
    if (level) parsed.level = Number(level[1]);
    else if (option) {
      const key = keysByName.get(option[1]);
      if (!key) throw new Error(`${context}: unknown option in prerequisite "${part}"`);
      parsed.option = key;
    }
  }
  return parsed;
}

/**
 * Option lists of a class (Eldritch Invocations, Metamagic).
 * @param {import('./sources/classes.mjs').ClassSource} source
 * @param {Record<Lang, { range: readonly [number, number] }>} sections
 */
function buildOptionLists(source, sections) {
  return (CLASS_OPTIONS[source.slug] ?? []).map((list) => {
    if (!source.features.some((f) => f.key === list.feature)) throw new Error(`${source.slug}: options for unknown feature ${list.feature}`);
    const lists = perLangSections((lang) => section(lang, list.heading[lang], { role: 'h4', within: sections[lang].range }));
    const intro = perLang((lang) => {
      const end = lists[lang].blocks.findIndex((block) => block.role === 'h5');
      return paragraphs(lists[lang].blocks.slice(0, end)).join('\n\n');
    });
    const slugOf = (/** @type {string} */ en) => slugify(en);
    const keysByName = perLangSections((lang) => new Map(list.options.map(([en, de]) => [lang === 'en' ? en : de, slugOf(en)])));
    const grants = /** @type {Record<string, Record<string, unknown[]>>} */ (OPTION_GRANTS)[list.key] ?? {};
    const options = list.options.map(([en, de]) => {
      const key = slugOf(en);
      const context = `${source.slug}/${list.key}/${key}`;
      /** @type {Record<Lang, string>} */
      const meta = { en: '', de: '' };
      const description = perLang((lang) => {
        const { blocks } = section(lang, lang === 'en' ? en : de, { role: 'h5', within: lists[lang].range });
        const parts = paragraphs(blocks);
        const match = parts[0]?.match(OPTION_META);
        if (match) {
          meta[lang] = match[2].trim();
          parts[0] = parts[0].slice(match[0].length);
        }
        return parts.join('\n\n');
      });
      /** @type {Record<string, unknown>} */
      const entry = { key, name: t(en, de), description };
      if (list.key === 'metamagic') {
        const cost = perLang((lang) => meta[lang].match(/^(\d+) /)?.[1] ?? '');
        if (!cost.en || cost.en !== cost.de) throw new Error(`${context}: cost "${meta.en}" / "${meta.de}"`);
        entry.cost = Number(cost.en);
      } else if (meta.en || meta.de) {
        const en = parsePrerequisite('en', meta.en, keysByName.en, context);
        const de = parsePrerequisite('de', meta.de, keysByName.de, context);
        if (JSON.stringify(en) !== JSON.stringify(de)) throw new Error(`${context}: prerequisites differ (${JSON.stringify(en)} / ${JSON.stringify(de)})`);
        entry.prerequisite = { ...en, text: { en: meta.en, de: meta.de } };
      }
      if (/more than once/i.test(description.en)) entry.repeatable = true;
      if (grants[key]) entry.grants = grants[key];
      return entry;
    });
    for (const key of Object.keys(grants)) if (!options.some((o) => o.key === key)) throw new Error(`grants for unknown option ${key}`);
    return { key: list.key, feature: list.feature, ...(list.count ? { count: list.count } : {}), name: list.heading, description: intro, options };
  });
}

/** Subclass name from its heading ("Barbarian Subclass: Path of the Berserker") */
const subclassHeading = (/** @type {Lang} */ lang, /** @type {import('./sources/classes.mjs').ClassSource} */ cls, /** @type {Text} */ name) =>
  lang === 'en' ? `${cls.name.en} Subclass: ${name.en}` : `${SUBCLASS_PREFIX[cls.slug]}-Unterklasse: ${name.de}`;

/** German compound prefix of "<Klasse>-Unterklasse" per class */
const SUBCLASS_PREFIX = /** @type {Record<string, string>} */ ({
  barbarian: 'Barbaren', bard: 'Barden', cleric: 'Kleriker', druid: 'Druiden', fighter: 'Kämpfer', monk: 'Mönch',
  paladin: 'Paladin', ranger: 'Waldläufer', rogue: 'Schurken', sorcerer: 'Zauberer', warlock: 'Hexenmeister', wizard: 'Magier',
});

function buildSubclasses() {
  return SUBCLASSES.map((source) => {
    const cls = CLASSES.find((c) => c.slug === source.class);
    if (!cls) throw new Error(`subclass ${source.slug}: unknown class ${source.class}`);
    const sections = classSections(cls);
    const description = perLang((lang) => {
      const { blocks } = section(lang, subclassHeading(lang, cls, source.name), { role: 'h4', within: sections[lang].range });
      // Intro: the paragraphs before the first feature heading
      const end = blocks.findIndex((block) => block.role === 'h5');
      return paragraphs(end === -1 ? blocks : blocks.slice(0, end)).join('\n\n');
    });
    const levels = [...new Set(source.features.map((feature) => feature.level))];
    const expected = subclassLevels.get(cls.slug);
    if (JSON.stringify(levels) !== JSON.stringify(expected)) {
      throw new Error(`subclass ${source.slug}: feature levels ${levels} don't match the class table (${expected})`);
    }
    const fixed = grantsFor(SUBCLASS_GRANTS, source.slug, source.features.map((f) => f.key));
    const features = source.features.map((feature) => {
      const { description, grants } = featureDescription(sections, feature, source.slug);
      const all = [...(fixed(feature.key).grants ?? []), ...grants];
      return { key: feature.key, level: feature.level, name: feature.name, description, ...(all.length ? { grants: all } : {}) };
    });
    return { slug: source.slug, name: source.name, description, data: { class: cls.slug, features, ...(source.restSwaps ? { restSwaps: source.restSwaps } : {}) } };
  });
}

/**
 * @template T
 * @param {(lang: Lang) => T} fn
 * @returns {Record<Lang, T>}
 */
function perLangSections(fn) {
  return { en: fn('en'), de: fn('de') };
}

function buildSpecies() {
  const lists = perLangSections((lang) =>
    section(lang, lang === 'en' ? 'Species Descriptions' : 'Beschreibungen der Spezies', {
      role: 'h4',
      within: chapterRange('origins', lang),
    }),
  );
  return SPECIES.map((source) => {
    const groups = perLangSections((lang) => {
      const { blocks } = section(lang, source.name[lang], { role: 'h5', within: lists[lang].range });
      return runInGroups(blocks).groups;
    });
    const context = (/** @type {Lang} */ lang) => `[${lang}] ${source.slug}`;
    const grants = grantsFor(SPECIES_GRANTS, source.slug, source.traits.map((t) => t.key));
    const traits = source.traits.map((trait) => ({
      key: trait.key,
      level: trait.level ?? 1,
      name: trait.name,
      description: perLang((lang) => takeGroup(groups[lang], trait.name[lang], context(lang))),
      ...grants(trait.key),
    }));
    /** @type {Record<string, unknown[]>} */
    const options = {};
    for (const [traitKey, list] of Object.entries(source.options ?? {})) {
      options[traitKey] = list.map((option) => ({
        key: option.key,
        name: option.name,
        ...(option.description
          ? { description: option.description }
          : option.runIn || ['gnomish-lineage'].includes(traitKey)
            ? {
                description: perLang((lang) =>
                  takeGroup(groups[lang], (option.runIn ?? option.name)[lang], context(lang)),
                ),
              }
            : {}),
        ...option.data,
      }));
    }
    return {
      slug: source.slug,
      name: source.name,
      description: empty(),
      data: { ...source.data, traits, ...(source.options ? { options } : {}) },
    };
  });
}

function buildBackgrounds() {
  return BACKGROUNDS.map((source) => ({ slug: source.slug, name: source.name, description: empty(), data: source.data }));
}

const CATEGORY_LINE = /^\*[^*]+\*\s*/;

function buildFeats() {
  return FEATS.map((source) => {
    const parsed = perLangSections((lang) => {
      const { blocks } = section(lang, source.name[lang], { role: 'h5', within: chapterRange('feats', lang) });
      const body = blocks.filter((b) => b.role === 'body');
      if (!body.length || !CATEGORY_LINE.test(body[0].markdown)) throw new Error(`[${lang}] ${source.slug}: no category line`);
      const first = { ...body[0], markdown: body[0].markdown.replace(CATEGORY_LINE, '') };
      const rest = [first, ...body.slice(1)].filter((b) => b.markdown);
      return { text: paragraphs(rest), groups: runInGroups(rest).groups };
    });
    if (parsed.en.groups.length !== parsed.de.groups.length) {
      throw new Error(`${source.slug}: ${parsed.en.groups.length} EN benefits but ${parsed.de.groups.length} DE benefits`);
    }
    const benefits = parsed.en.groups.map((group, i) => ({
      key: slugify(group.name),
      level: 1,
      name: { en: group.name, de: parsed.de.groups[i].name },
      description: { en: group.paragraphs.join('\n\n'), de: parsed.de.groups[i].paragraphs.join('\n\n') },
    }));
    return {
      slug: source.slug,
      category: source.category,
      name: source.name,
      description: perLang((lang) => parsed[lang].text.join('\n\n')),
      data: { ...source.data, benefits, ...(FEAT_GRANTS[/** @type {keyof typeof FEAT_GRANTS} */ (source.slug)] ? { grants: FEAT_GRANTS[/** @type {keyof typeof FEAT_GRANTS} */ (source.slug)] } : {}) },
    };
  });
}

/**
 * Tool stat boxes: "**Ability:** ... **Weight:** ... **Utilize:** ... **Craft:** ...".
 * Keeps Ability, Utilize and Craft as separate lines; Weight and Variants are
 * mechanics stored in `data`.
 * @param {Block[]} blocks
 */
function toolDescription(blocks) {
  const text = blocks
    .filter((b) => b.role === 'small')
    .map((b) => b.markdown)
    .join(' ')
    .replace(/(\p{L})- (\p{Ll})/gu, '$1$2');
  const parts = text.split(/(?=\*\*[^*]+:\*\*)/).map((p) => p.trim());
  const dropped = /^\*\*(Weight|Gewicht|Variants|Varianten):\*\*/;
  return parts.filter((p) => p && !dropped.test(p)).join('\n\n');
}

function buildItems() {
  const ranges = perLangSections((lang) => chapterRange('equipment', lang));
  return itemSources().map((source) => {
    const description = source.heading
      ? perLang((lang) => {
          const { blocks } = section(lang, /** @type {Text} */ (source.heading)[lang], {
            role: 'h5',
            within: ranges[lang],
            withPrice: true,
          });
          return source.descriptionStyle === 'tool' ? toolDescription(blocks) : paragraphs(blocks).join('\n\n');
        })
      : empty();
    return { slug: source.slug, category: source.category, name: source.name, description, data: source.data };
  });
}

function buildLanguages() {
  return LANGUAGES.map((source) => ({
    slug: source.slug,
    name: source.name,
    description: source.description ?? empty(),
    data: source.data,
  }));
}

/**
 * Spells: parsed from both PDFs and matched by mechanics (lib/spells.mjs).
 * Level, school, class lists and flags come from the English PDF; where the
 * German one differs (components of Hypnotic Pattern), English wins.
 */
function buildSpells() {
  const fix = (/** @type {Lang} */ lang) => (/** @type {import('./lib/spells.mjs').ParsedSpell} */ spell) => ({
    ...spell,
    name: /** @type {Record<string, string>} */ (HEADING_FIXES[lang])[spell.name] ?? spell.name,
  });
  const pairs = matchSpells(parseSpells('en').map(fix('en')), parseSpells('de').map(fix('de')), SPELL_MATCHES);
  for (const name of Object.keys(SPELL_TABLES)) if (!pairs.some((pair) => pair.en.name === name)) throw new Error(`tables for unknown spell ${name}`);
  return pairs
    .map(({ en, de }) => {
      const slug = slugify(en.name);
      const tables = SPELL_TABLES[en.name] ?? { en: [], de: [] };
      const description = {
        en: spellParagraphs(en, tables.en, `[en] ${en.name}`).join('\n\n'),
        de: spellParagraphs(de, tables.de, `[de] ${de.name}`).join('\n\n'),
      };
      if (en.material !== null && de.material === null) throw new Error(`${slug}: material only in English`);
      const data = {
        level: en.level,
        school: en.school,
        classes: en.classes,
        castingTime: { en: en.castingTime, de: de.castingTime },
        ritual: en.ritual,
        range: { en: en.range, de: de.range },
        components: en.componentLetters,
        ...(en.material !== null ? { material: { en: en.material, de: /** @type {string} */ (de.material) } } : {}),
        concentration: en.concentration,
        duration: { en: en.duration, de: de.duration },
      };
      return { slug, level: en.level, school: en.school, name: { en: en.name, de: de.name }, description, data };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

/**
 * Monsters and animals: stat blocks parsed from both PDFs, paired by their
 * numbers, their entries paired by mechanics (lib/monsters.mjs). Numbers come
 * from the English PDF (both agree; the match key compares them); sizes,
 * type, alignment and movement modes from the English text lines.
 */
function buildMonsters() {
  const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const pairs = matchMonsters(parseMonsters('en'), parseMonsters('de'), {});
  const parsed = pairs
    .map(({ en, de }) => {
      const context = `monster ${en.name}`;
      /** @type {Record<string, unknown>} */
      const sections = {};
      for (const key of SECTION_KEYS) {
        const a = en.sections[key];
        const b = de.sections[key];
        if (!a && !b) continue;
        if (!a || !b) throw new Error(`${context}: ${key} only in one language`);
        if (!a.intro !== !b.intro) throw new Error(`${context}: ${key} intro only in one language`);
        const entries = matchEntries(a.entries, b.entries, {}, `${context} ${key}`).map(([x, y]) => ({
          name: t(x.name, y.name),
          text: t(x.text, y.text),
        }));
        sections[key] = { ...(a.intro && b.intro ? { intro: t(a.intro, b.intro) } : {}), entries };
      }
      /** @type {Record<string, unknown>} */
      const details = {};
      for (const key of DETAIL_KEYS) {
        const a = en.details[key];
        const b = de.details[key];
        if (a === undefined && b === undefined) continue;
        if (a === undefined || b === undefined) throw new Error(`${context}: ${key} only in one language`);
        details[key] = t(a, b);
      }
      const data = {
        ...parseTypeLine(en.typeLine),
        typeLine: t(en.typeLine, de.typeLine),
        armorClass: en.ac,
        initiative: en.initiative,
        hitPoints: { average: en.hp, formula: en.hpFormula },
        speed: parseSpeed(en.speed),
        speedText: t(en.speed, de.speed),
        abilities: Object.fromEntries(ABILITY_KEYS.map((key, i) => [key, { score: en.abilities[i].score, save: en.abilities[i].save }])),
        details,
        passivePerception: passivePerception(en.details.senses ?? ''),
        challengeRating: crValue(en.cr),
        xp: en.xp,
        ...(en.xpLair !== null && en.xpLair !== undefined ? { xpLair: en.xpLair } : {}),
        proficiencyBonus: en.pb,
        sections,
      };
      return { slug: slugify(en.name), challenge_rating: crValue(en.cr), name: t(en.name, de.name), description: empty(), data };
    });
  // SRD 5.1 creatures without a 5.2.1 counterpart (S6), from their own source
  return [...parsed, ...MONSTERS_51].sort((a, b) => a.slug.localeCompare(b.slug));
}

// ---------------------------------------------------------------------------

for (const slug of Object.keys(FEAT_GRANTS)) if (!FEATS.some((f) => f.slug === slug)) throw new Error(`grants for unknown feat ${slug}`);
for (const slug of Object.keys(CLASS_GRANTS)) if (!CLASSES.some((c) => c.slug === slug)) throw new Error(`grants for unknown class ${slug}`);
for (const slug of Object.keys(SUBCLASS_GRANTS)) if (!SUBCLASSES.some((s) => s.slug === slug)) throw new Error(`grants for unknown subclass ${slug}`);
for (const slug of Object.keys(SPECIES_GRANTS)) if (!SPECIES.some((s) => s.slug === slug)) throw new Error(`grants for unknown species ${slug}`);
convertPdfs();
mkdirSync(OUT, { recursive: true });
const spellRows = buildSpells();
/** Feature table configs that were used, to catch typos in their keys */
const usedFeatureTables = new Set();
const outputs = {
  classes: buildClasses(),
  subclasses: buildSubclasses(),
  species: buildSpecies(),
  backgrounds: buildBackgrounds(),
  feats: buildFeats(),
  items: buildItems(),
  languages: buildLanguages(),
  spells: spellRows,
  monsters: buildMonsters(),
};
for (const key of Object.keys(FEATURE_TABLES)) if (!usedFeatureTables.has(key)) throw new Error(`feature tables for unknown ${key}`);
for (const [table, rows] of Object.entries(outputs)) {
  const path = join(OUT, `${table}.json`);
  writeFileSync(path, `${JSON.stringify(rows, null, 2)}\n`);
  console.log(`${table}: ${rows.length} entries -> ${path.slice(ROOT.length + 1)}`);
}
