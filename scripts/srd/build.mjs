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
 * hyphenation and emphasis are normalized). The build fails if a heading or
 * run-in paragraph cannot be found in either language.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentBlocks, findHeading, section, sectionRange } from './lib/sections.mjs';
import { CLASSES, classLevels } from './sources/classes.mjs';
import { itemSources } from './sources/items.mjs';
import { BACKGROUNDS, FEATS, LANGUAGES } from './sources/origins.mjs';
import { SPECIES } from './sources/species.mjs';
import { slugify } from './sources/common.mjs';
import { CLASS_GRANTS, FEAT_GRANTS, SPECIES_GRANTS } from './sources/grants.mjs';
import { matchSpells, parseSpells, spellParagraphs } from './lib/spells.mjs';
import { HEADING_FIXES, SPELL_MATCHES, SPELL_TABLES } from './sources/spells.mjs';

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
 * column break (starting with a lowercase letter) are joined to the previous.
 * @param {Block[]} blocks
 */
function paragraphs(blocks) {
  /** @type {string[]} */
  const out = [];
  for (const block of blocks) {
    if (block.role !== 'body') continue;
    if (out.length && startsLowercase(block.markdown)) out[out.length - 1] += ` ${block.markdown}`;
    else out.push(block.markdown);
  }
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

function buildClasses() {
  return CLASSES.map((source) => {
    const sections = perLangSections((lang) => section(lang, source.name[lang], { role: 'h2', within: chapterRange('classes', lang) }));
    const grants = grantsFor(CLASS_GRANTS, source.slug, source.features.map((f) => f.key));
    const features = source.features.map((feature) => {
      const description = perLang((lang) => {
        const heading = lang === 'en' ? `Level ${feature.level}: ${feature.name.en}` : `${feature.level}. Stufe: ${feature.name.de}`;
        const { blocks } = section(lang, heading, { role: 'h5', within: sections[lang].range });
        return paragraphs(blocks).join('\n\n');
      });
      return { key: feature.key, level: feature.level, name: feature.name, description, ...grants(feature.key) };
    });
    return {
      slug: source.slug,
      name: source.name,
      description: empty(),
      data: { ...source.data, levels: classLevels(source), features },
    };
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

// ---------------------------------------------------------------------------

for (const slug of Object.keys(FEAT_GRANTS)) if (!FEATS.some((f) => f.slug === slug)) throw new Error(`grants for unknown feat ${slug}`);
for (const slug of Object.keys(CLASS_GRANTS)) if (!CLASSES.some((c) => c.slug === slug)) throw new Error(`grants for unknown class ${slug}`);
for (const slug of Object.keys(SPECIES_GRANTS)) if (!SPECIES.some((s) => s.slug === slug)) throw new Error(`grants for unknown species ${slug}`);
convertPdfs();
mkdirSync(OUT, { recursive: true });
const outputs = {
  classes: buildClasses(),
  species: buildSpecies(),
  backgrounds: buildBackgrounds(),
  feats: buildFeats(),
  items: buildItems(),
  languages: buildLanguages(),
  spells: buildSpells(),
};
for (const [table, rows] of Object.entries(outputs)) {
  const path = join(OUT, `${table}.json`);
  writeFileSync(path, `${JSON.stringify(rows, null, 2)}\n`);
  console.log(`${table}: ${rows.length} entries -> ${path.slice(ROOT.length + 1)}`);
}
