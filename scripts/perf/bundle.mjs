/**
 * Size of every page after a build (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase L, section 5): the scripts a page loads by itself (islands with
 * everything they import, the interface runtime and their texts in the larger language)
 * and its stylesheets with the largest frame drawings, compressed. CI runs it with `--check` after
 * `pnpm build` and fails when a page is above its budget.
 *
 * Pages that were above the budget when the check was added keep the size
 * they had as their limit (`allowed` in budgets.json): they may shrink but
 * not grow, and a repair lowers the number with `--accept`, which never
 * raises one. Islands that load when they come into view (`client:visible`)
 * and parts behind `import()` don't count; islands a page shows only to some
 * members do, so the number is the most a page loads. An island that loads
 * the view of its reader's role on its own names these views in `ROLE_VIEWS`:
 * the largest of them counts, because every reader loads one at once. What
 * such a page loads right after that has a limit of its own (`views`): the
 * page with every view its reader really gets within the visit. When this
 * second number was added (2026-12-24) it stood at 531 KB for the fight page
 * beside 426 KB; the page had not grown, these views had not been counted
 * before. Like the first it only goes down.
 *
 * Run: node scripts/perf/bundle.mjs [--check] [--accept] [--files=<page>]
 */
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLIENT = join(ROOT, 'dist/client');
const BUDGETS = new URL('budgets.json', import.meta.url);
/** A limit above the budget leaves this much room, so a shifted chunk alone fails nothing */
const ROOM = 1.02;
const KB = 1024;

const args = process.argv.slice(2);
const budgets = JSON.parse(readFileSync(BUDGETS, 'utf8'));
const entryPath = join(ROOT, 'dist/server/entry.mjs');
if (!existsSync(entryPath)) {
  console.error('[bundle] No build found, run pnpm build first.');
  process.exit(2);
}

/** The JSON value behind `"name":` in the server's manifest */
function manifestPart(text, name) {
  const start = text.indexOf(`"${name}":`) + name.length + 3;
  if (start < name.length + 3) throw new Error(`The build has no "${name}"; did Astro change its manifest?`);
  let depth = 0;
  let quoted = false;
  for (let at = start; at < text.length; at++) {
    const char = text[at];
    if (quoted) {
      if (char === '\\') at++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) return JSON.parse(text.slice(start, at + 1));
  }
  throw new Error(`"${name}" in the manifest does not end`);
}
const entry = readFileSync(entryPath, 'utf8');
const routes = manifestPart(entry, 'routes');
const modules = new Map(Object.entries(manifestPart(entry, 'entryModules')).map(([path, file]) => [path.replace(ROOT, ''), file]));

const sizes = new Map();
const sizeOf = (file) => {
  if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(join(CLIENT, file)), { level: 9 }).length);
  return sizes.get(file);
};

/** Files a script loads at once: its imports and theirs, without `import()`; the first import may stand right behind the comment Vite leaves for removed styles */
const STATIC = /(?:^|[;}\s]|\*\/)(?:import|export)\s*(?:[^"'();]*?from\s*)?["'](\.{1,2}\/[^"']+\.js)["']/g;
const imports = new Map();
function closure(file, seen) {
  if (seen.has(file)) return;
  seen.add(file);
  if (!imports.has(file)) imports.set(file, [...readFileSync(join(CLIENT, file), 'utf8').matchAll(STATIC)].map((match) => posix.join(posix.dirname(file), match[1])));
  for (const next of imports.get(file)) closure(next, seen);
}

/** The islands and page scripts an .astro file brings, with those of the files it uses */
const parsed = new Map();
function partsOf(file, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  if (!parsed.has(file)) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    const names = new Map(
      [...text.matchAll(/import\s+(\w+|\{[^}]*\})\s+from\s+['"](\.[^'"]+)['"]/g)].flatMap((match) =>
        match[1]
          .replace(/[{}]/g, '')
          .split(',')
          .map((name) => name.trim())
          .filter((name) => /^[A-Z]\w*$/.test(name))
          .map((name) => [name, posix.join(posix.dirname(file), match[2])]),
      ),
    );
    const own = [];
    for (const [name, path] of names) {
      const target = ['', '.tsx', '.astro'].map((end) => path + end).find((candidate) => /\.(tsx|astro)$/.test(candidate) && existsSync(join(ROOT, candidate)));
      if (!target) continue;
      if (target.endsWith('.astro')) own.push({ use: target });
      else {
        const directives = [...text.matchAll(new RegExp(`<${name}\\b[^]*?client:(only|load|idle|visible|media)`, 'g'))].map((match) => match[1]);
        if (directives.length > 0) own.push({ from: file, island: target, visible: directives.every((directive) => directive === 'visible') });
      }
    }
    for (const [path, chunk] of modules) if (path.startsWith(`${file}?`)) own.push({ script: chunk });
    parsed.set(file, own);
  }
  return parsed.get(file).flatMap((part) => (part.use ? partsOf(part.use, seen) : [part]));
}

const runtime = [...modules].filter(([path]) => /@astrojs\/react(-renderer)?\/.*client/.test(path)).map(([, file]) => file);
/** The parts of the dictionary (src/i18n/load.ts) with the larger of their languages, by the names a script loads them with */
const texts = [...modules].flatMap(([path, file]) => {
  const part = /^src\/i18n\/de\/(\w+)\.ts$/.exec(path)?.[1];
  const english = modules.get(`src/i18n/en/${part}.ts`);
  return part && english ? [{ name: posix.basename(file), file: sizeOf(english) > sizeOf(file) ? english : file }] : [];
});
if (texts.length === 0) throw new Error('The build has no texts of src/i18n/de/; did the dictionary move?');
/** The texts the scripts of a page wait for */
const textsOf = (files) => {
  const sources = [...files].map((file) => readFileSync(join(CLIENT, file), 'utf8'));
  return texts.filter(({ name }) => sources.some((source) => source.includes(name))).map(({ file }) => file);
};
/** Pages only signed-out visitors open; the islands every page gets for its member don't load there */
const GUESTS = ['/login', '/login/forgot', '/login/reset', '/register', '/register/check-email'];
const MEMBER_PARTS = ['src/layouts/BaseDocument.astro', 'src/components/navigation/ProfileDropdown.astro', 'src/components/settings/'];
/** The frame drawings a page loads beside its styles (src/lib/frameFiles.ts): the largest of each kind */
const drawings = readdirSync(join(CLIENT, '_astro')).filter((file) => file.endsWith('.css'));
const frames = ['small', 'large', 'set'].reduce((sum, kind) => sum + Math.max(0, ...drawings.filter((file) => file.startsWith(`${kind}-`)).map((file) => sizeOf(`_astro/${file}`))), 0);
/**
 * The views of an island that loads one of them on its own, by its reader's role
 * (src/components/encounters/laterViews.ts). `first` holds the page's place
 * at once and counts as part of the page; `soon` follows within the same
 * visit, as soon as the data is there or the page is quiet, and has a limit
 * of its own together with the page (`views` in budgets.json).
 */
const encounters = (...names) => names.map((name) => `src/components/encounters/${name}.tsx`);
const ROLE_VIEWS = {
  '/campaigns/[publicId]/encounters': [
    { first: encounters('DmEncounters'), soon: encounters('EncounterList', 'EncounterSummary') },
    { first: encounters('PlayerEncounters'), soon: encounters('EncounterSummary') },
  ],
  '/campaigns/[publicId]/fight': [
    { first: encounters('DmEncounters'), soon: encounters('EncounterRun', 'EncounterSummary') },
    { first: encounters('PlayerEncounters'), soon: encounters('EncounterRun', 'EncounterSummary') },
  ],
  '/campaigns/[publicId]/encounters/history': [{ first: encounters('HistoryEncounters'), soon: encounters('FightHistory') }],
  // One of the two editors, by the kind of values the NPC has
  '/campaigns/[publicId]/players/npcs/[npcId]/edit': ['NpcClassEditor', 'NpcBlockEditor'].map((name) => ({ first: [`src/components/campaign/players/${name}.tsx`], soon: [] })),
};
const total = (files) => [...files].reduce((sum, file) => sum + sizeOf(file), 0);
/** A page's files with these views */
function withViews(route, files, views) {
  const all = new Set(files);
  for (const view of views) {
    const chunk = modules.get(view);
    if (!chunk) throw new Error(`The build has no ${view} of its own, which ${route} loads by role`);
    closure(chunk, all);
  }
  for (const file of textsOf(all)) closure(file, all);
  return all;
}
const largest = (choices, files) => choices.reduce((most, choice) => (total(choice) > total(most) ? choice : most), files);
const pages = [];
for (const { routeData, styles } of routes) {
  if (routeData.type !== 'page' || !routeData.component.startsWith('src/pages/') || routeData.component.startsWith('src/pages/dev/')) continue;
  const parts = partsOf(routeData.component);
  let files = new Set();
  let islands = 0;
  for (const part of parts) {
    // Astro writes small scripts into the page itself; those have no file
    if (part.script && existsSync(join(CLIENT, part.script))) closure(part.script, files);
    if (!part.island || part.visible || (MEMBER_PARTS.some((path) => part.from.startsWith(path)) && GUESTS.includes(routeData.route))) continue;
    islands++;
    const chunk = modules.get(part.island);
    if (chunk) closure(chunk, files);
  }
  if (islands > 0) for (const file of runtime) closure(file, files);
  for (const file of textsOf(files)) closure(file, files);
  const roles = ROLE_VIEWS[routeData.route] ?? [];
  const page = files;
  files = largest(roles.map(({ first }) => withViews(routeData.route, page, first)), page);
  const views = roles.length === 0 ? null : total(largest(roles.map(({ first, soon }) => withViews(routeData.route, page, [...first, ...soon])), page));
  const css = styles.reduce((sum, style) => sum + (style.type === 'external' ? sizeOf(style.src.replace(/^\//, '')) : gzipSync(style.content ?? '').length), frames);
  pages.push({ page: routeData.route, islands, js: total(files), views, css, files: [...files] });
}
pages.sort((a, b) => b.js - a.js);

const isModule = (page) => /^\/(campaigns\/\[publicId\]|characters\/)/.test(page);
const problems = [];
const lines = ['| Page | Script | Budget | Limit | With its views | Styles |', '|---|---|---|---|---|---|'];
const kb = (bytes) => `${Math.round(bytes / KB)} KB`;
for (const entry of pages) {
  const budget = (isModule(entry.page) ? budgets.modulePage : budgets.startPage) * KB;
  const allowed = budgets.allowed[entry.page] ?? {};
  const limit = Math.max(budget, (allowed.js ?? 0) * KB * ROOM);
  const styleLimit = Math.max(budgets.styles * KB, (allowed.css ?? 0) * KB * ROOM);
  if (entry.js > limit) problems.push(`${entry.page} loads ${kb(entry.js)} of script, the limit is ${kb(limit)}`);
  if (entry.css > styleLimit) problems.push(`${entry.page} loads ${kb(entry.css)} of styles, the limit is ${kb(styleLimit)}`);
  // Pages with such views name their limit; none is held to a budget it never had
  if (entry.views !== null) {
    if (allowed.views === undefined) problems.push(`${entry.page} has no limit for its views in budgets.json ("views")`);
    else if (entry.views > allowed.views * KB * ROOM) problems.push(`${entry.page} loads ${kb(entry.views)} of script with its views, the limit is ${kb(allowed.views * KB * ROOM)}`);
  }
  lines.push(`| \`${entry.page}\` | ${kb(entry.js)}${entry.js > budget ? ' (above)' : ''} | ${kb(budget)} | ${kb(limit)} | ${entry.views === null ? '' : kb(entry.views)} | ${kb(entry.css)} |`);
}

// Astro deletes small style files it wrote into the pages, also one a script loads by its address (src/lib/ui/lateStyles.ts)
for (const file of readdirSync(join(CLIENT, '_astro')).filter((name) => name.endsWith('.js'))) {
  for (const [address] of readFileSync(join(CLIENT, '_astro', file), 'utf8').matchAll(/_astro\/[\w.-]+\.css/g)) {
    if (!existsSync(join(CLIENT, address))) problems.push(`${file} loads ${address}, which is not in the build: name it <area>.late.css`);
  }
}

const wanted = args.find((arg) => arg.startsWith('--files='))?.slice(8);
if (wanted) {
  const page = pages.find((entry) => entry.page === wanted);
  console.log(page ? [...page.files].sort((a, b) => sizeOf(b) - sizeOf(a)).map((file) => `${kb(sizeOf(file)).padStart(7)}  ${file}`).join('\n') : `No page ${wanted}`);
  process.exit(0);
}

if (args.includes('--accept')) {
  // Limits only go down; a page within its budget needs none
  const first = Object.keys(budgets.allowed).length === 0;
  const allowed = {};
  for (const entry of pages) {
    const before = budgets.allowed[entry.page];
    const keep = (bytes, budget, old) => (bytes <= budget * KB || (!first && old === undefined) ? undefined : Math.min(Math.ceil(bytes / KB), old ?? Infinity));
    const js = keep(entry.js, isModule(entry.page) ? budgets.modulePage : budgets.startPage, before?.js);
    const css = keep(entry.css, budgets.styles, before?.css);
    const views = entry.views === null ? undefined : Math.min(Math.ceil(entry.views / KB), before?.views ?? Infinity);
    const limits = Object.entries({ js, views, css }).filter(([, value]) => value !== undefined);
    if (limits.length > 0) allowed[entry.page] = Object.fromEntries(limits);
  }
  writeFileSync(BUDGETS, `${JSON.stringify({ ...budgets, allowed: Object.fromEntries(Object.entries(allowed).sort(([a], [b]) => a.localeCompare(b))) }, null, 2)}\n`);
  console.log(`[bundle] ${Object.keys(allowed).length} pages keep a limit above the budget.`);
  process.exit(0);
}

console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Page sizes (compressed)\n\n${lines.join('\n')}\n`);
if (args.includes('--check')) {
  for (const problem of problems) console.error(`[bundle] ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log('[bundle] Every page is within its limit.');
}
