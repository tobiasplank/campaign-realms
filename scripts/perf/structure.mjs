/**
 * How the parts of the application depend on each other (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase M): reads every import below `src/`, joins them by library area and
 * by part (`src/lib/versions/parts.ts`), and lists pairs that import each
 * other, circles between files, large files and which files outside a module
 * use it. Reads only; prints a summary and writes structure.json.
 *
 * Run: PERF_OUT=<folder> node scripts/perf/structure.mjs
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { ownerOf } from '../../src/lib/versions/parts.ts';
import { ROOT, writeResult } from './common.mjs';

const files = [];
const walk = (folder) => {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') walk(path);
    } else if (/\.(ts|tsx|astro)$/.test(name)) files.push(relative(ROOT, path));
  }
};
walk(join(ROOT, 'src'));

const resolve = (from, spec) => {
  const base = join(dirname(join(ROOT, from)), spec);
  for (const end of ['', '.ts', '.tsx', '.astro', '/index.ts', '/index.tsx']) if (existsSync(base + end) && statSync(base + end).isFile()) return relative(ROOT, base + end);
  return null;
};

const IMPORT = /(?:^|\n)\s*(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g;
const edges = [];
for (const file of files) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  for (const match of text.matchAll(IMPORT)) {
    const to = resolve(file, match[4] ?? match[5]);
    if (!to) continue;
    const names = (match[3] ?? '').replace(/[{}]/g, ' ').split(',').map((name) => name.trim()).filter(Boolean);
    const typeOnly = Boolean(match[2]) || (names.length > 0 && names.every((name) => name.startsWith('type ')));
    edges.push({ from: file, to, names: names.map((name) => name.replace(/^type /, '').split(' as ')[0]), typeOnly, lazy: Boolean(match[5]) });
  }
}

const areaOf = (file) => /^src\/lib\/([^/]+)\//.exec(file)?.[1] ?? null;
const between = (group) => {
  const table = new Map();
  for (const edge of edges) {
    const [a, b] = [group(edge.from), group(edge.to)];
    if (!a || !b || a === b) continue;
    const key = `${a} > ${b}`;
    if (!table.has(key)) table.set(key, []);
    table.get(key).push(edge);
  }
  return table;
};
const mutual = (table) => {
  const pairs = [];
  for (const [key, list] of table) {
    const [a, b] = key.split(' > ');
    const back = table.get(`${b} > ${a}`);
    if (a < b && back) pairs.push({ a, b, there: list, back });
  }
  return pairs.sort((x, y) => Math.min(x.there.length, x.back.length) - Math.min(y.there.length, y.back.length));
};
const count = (list) => `${list.length} (${list.filter((edge) => !edge.typeOnly).length} with code)`;

// Circles between files that load code (Tarjan)
const next = new Map();
for (const edge of edges) if (!edge.typeOnly && !edge.lazy) next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);
const index = new Map();
const low = new Map();
const stack = [];
const circles = [];
const visit = (node) => {
  index.set(node, index.size);
  low.set(node, index.get(node));
  stack.push(node);
  for (const to of next.get(node) ?? []) {
    if (!index.has(to)) {
      visit(to);
      low.set(node, Math.min(low.get(node), low.get(to)));
    } else if (stack.includes(to)) low.set(node, Math.min(low.get(node), index.get(to)));
  }
  if (low.get(node) === index.get(node)) {
    const circle = stack.splice(stack.indexOf(node));
    if (circle.length > 1) circles.push(circle);
  }
};
for (const file of files) if (!index.has(file)) visit(file);

const areas = between(areaOf);
const parts = between((file) => ownerOf(file));
const pairs = mutual(areas);
const large = files.map((file) => ({ file, lines: readFileSync(join(ROOT, file), 'utf8').split('\n').length })).filter((entry) => entry.lines > 600).sort((a, b) => b.lines - a.lines);
const users = {};
for (const module of ['codex', 'encounters', 'journal', 'planning', 'quests', 'shops']) {
  const list = edges.filter((edge) => ownerOf(edge.to) === module && ownerOf(edge.from) !== module);
  users[module] = { files: new Set(list.map((edge) => edge.from)).size, imports: list.map(({ from, to, names, typeOnly }) => ({ from, to, names, typeOnly })) };
}

const short = (edge) => `${edge.from.replace('src/lib/', '')} -> ${edge.to.replace('src/lib/', '')}${edge.typeOnly ? ' [type]' : ''}${edge.lazy ? ' [lazy]' : ''}: ${edge.names.join(', ')}`;
console.log(`[perf] ${files.length} files, ${edges.length} imports, ${pairs.length} pairs of library areas that import each other`);
for (const { a, b, there, back } of pairs) console.log(`  ${a} > ${b} ${count(there)}, ${b} > ${a} ${count(back)}`);
console.log(`[perf] ${mutual(parts).length} pairs of parts, ${circles.length} circles of files that load code (${circles.map((circle) => circle.length).join(', ')} files)`);
console.log(`[perf] ${large.length} files above 600 lines`);
for (const [module, { files: used }] of Object.entries(users)) console.log(`  ${module}: used by ${used} files of other parts`);
writeResult('structure.json', {
  pairs: pairs.map(({ a, b, there, back }) => ({ a, b, there: there.map(short), back: back.map(short) })),
  parts: mutual(parts).map(({ a, b, there, back }) => ({ a, b, there: there.length, back: back.length })), circles, large, users,
});
