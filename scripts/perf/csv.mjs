/**
 * Puts all results of the measuring scripts into one table (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * section 8), so that a repair can be compared with the value before it.
 *
 * Run: node scripts/perf/csv.mjs <target.csv> [--small=ms.json] (reads every result file in PERF_OUT;
 * results of pages.mjs with the small campaign are named with --small)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT } from './common.mjs';

const target = process.argv[2];
if (!target || target.startsWith('--')) throw new Error('Name the file to write');
const small = process.argv.find((arg) => arg.startsWith('--small='))?.slice(8).split(',') ?? [];
const read = (name) => (existsSync(join(OUT, name)) ? JSON.parse(readFileSync(join(OUT, name), 'utf8')) : null);
const rows = [['source', 'campaign', 'profile', 'subject', 'value', 'state', 'unit', 'median', 'worst']];
const round = (value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : '');
const UNITS = { cls: '', dom: 'elements', requests: 'count', api: 'count', bytes: 'B', js: 'B', css: 'B', font: 'B', image: 'B', html: 'B', apiBytes: 'B', heap: 'B' };

for (const name of readdirSync(OUT).filter((file) => file.endsWith('.json')).sort()) {
  const profiles = read(name)?.profiles;
  if (!profiles) continue;
  if (name === 'try.json') continue;
  for (const [profile, { pages }] of Object.entries(profiles)) {
    for (const [page, result] of Object.entries(pages)) {
      for (const state of ['first', 'again']) {
        for (const [value, { median, worst }] of Object.entries(result[state] ?? {})) rows.push(['pages', small.includes(name) ? 'small' : 'large', profile, page, value, state, UNITS[value] ?? 'ms', round(median), round(worst)]);
      }
    }
  }
}
for (const row of read('bench.json')?.rows ?? []) rows.push(['bench', 'large', 'desktop', row.name, 'time', '', 'ms', round(row.median), round(row.worst)]);
for (const row of read('server.json')?.rows ?? []) {
  rows.push(['server', 'large', '', row.target, 'time (worst: 95 of 100)', '', 'ms', round(row.median), round(row.p95)]);
  rows.push(['server', 'large', '', row.target, 'statements', '', 'count', round(row.statements), ''], ['server', 'large', '', row.target, 'database', '', 'ms', round(row.database), ''], ['server', 'large', '', row.target, 'answer', '', 'B', row.size, '']);
}
for (const profile of ['desktop', 'middle', 'weak']) {
  for (const [page, steps] of Object.entries(read(`interact-${profile}.json`) ?? {})) for (const [step, { median, worst }] of Object.entries(steps)) rows.push(['interact', 'large', profile, page, step, '', 'ms', round(median), round(worst)]);
}
const live = read('live.json');
if (live) {
  for (const [page, { median, worst }] of Object.entries(live.visible)) rows.push(['live', 'large', '', page, 'event visible', '', 'ms', median, worst]);
  for (const [page, { requests, kb }] of Object.entries(live.perEvent)) rows.push(['live', 'large', '', page, 'requests per event', '', 'count', round(requests), ''], ['live', 'large', '', page, 'loaded per event', '', 'KB', round(kb), '']);
  for (const [page, { perMinute }] of Object.entries(live.idle)) rows.push(['live', 'large', '', page, 'requests per minute, untouched', '', 'count', round(perMinute), '']);
  live.heap.forEach((step, index) => { for (const [page, bytes] of Object.entries(step)) rows.push(['live', 'large', '', page, 'memory', `${index * 25} events`, 'B', bytes, '']); });
}
const budgets = JSON.parse(readFileSync(new URL('./budgets.json', import.meta.url), 'utf8'));
for (const [page, { js, css }] of Object.entries(budgets.allowed)) rows.push(['bundle', '', '', page, 'script, gzip', '', 'KB', js, ''], ['bundle', '', '', page, 'styles, gzip', '', 'KB', css, '']);

const cell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
writeFileSync(target, `${rows.map((row) => row.map(cell).join(',')).join('\n')}\n`);
console.log(`[perf] ${rows.length - 1} values in ${target}`);
