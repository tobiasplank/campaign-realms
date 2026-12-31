/**
 * Time of the server and the database (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P2): calls every page and every reading route of the large measuring
 * campaign several times, one after the other, and reads from
 * `pg_stat_statements` how many statements one call needs and how long they
 * run. The statistics are compared before and after, never reset.
 *
 * Run: node scripts/perf/server.mjs [--runs=40] (after seed.mjs)
 */
/* global fetch, performance */
import { createMembers, installRuntime, openApp } from './app.mjs';
import { DM, median, need, readState, sql, writeResult } from './common.mjs';

const runs = Number(process.argv.find((arg) => arg.startsWith('--runs='))?.slice(7) ?? 40);
const { large } = readState();
const app = await openApp();
const runtime = installRuntime(app.version);
const [identityLib, vaultLib, memory, keysLib] = await Promise.all(['src/lib/crypto/identity.ts', 'src/lib/crypto/vaultActions.ts', 'src/lib/crypto/memoryStore.ts', 'src/lib/campaign/keys.ts'].map(app.load));
const { act } = createMembers({ runtime, identityLib, vaultLib, memory, keysLib, password: need('PERF_PASSWORD'), vault: need('PERF_VAULT') });

const statistics = () => {
  const rows = sql(`select json_build_object('id', queryid::text, 'calls', calls, 'ms', total_exec_time, 'rows', rows, 'blocks', shared_blks_hit + shared_blks_read, 'query', left(regexp_replace(query, '\\s+', ' ', 'g'), 400)) from pg_stat_statements where dbid = (select oid from pg_database where datname = 'postgres') and query not like '%pg_stat_statements%'`);
  return new Map(rows.map((row) => JSON.parse(row)).map((row) => [row.id, row]));
};
/** What ran between two readings, largest share of time first */
const between = (before, after) =>
  [...after.values()].flatMap((row) => {
    const old = before.get(row.id);
    const calls = row.calls - (old?.calls ?? 0);
    return calls > 0 ? [{ query: row.query, calls, ms: row.ms - (old?.ms ?? 0), rows: row.rows - (old?.rows ?? 0), blocks: row.blocks - (old?.blocks ?? 0) }] : [];
  }).sort((a, b) => b.ms - a.ms);

try {
  await act(DM);
  const id = large.id;
  const page = `/campaigns/${large.publicId}`;
  const top = large.heroes.find((hero) => hero.level === 20);
  const heroes = large.heroes.map((hero) => hero.id).join(',');
  const api = `/api/campaigns/${id}`;
  const targets = [
    '/dashboard', page, `${page}/quests`, `${page}/codex`, `${page}/world`, `${page}/journal`, `${page}/planning`, `${page}/shops`, `${page}/logs`, `${page}/encounters`, `${page}/fight`, `${page}/players`, `${page}/settings`, `${page}/content`, `${page}/characters/${top.publicId}/edit`, '/catalog', '/characters/new', '/versions',
    `${api}/keys`, `${api}/content`, `${api}/content?kind=wiki,wiki_fragment`, `${api}/content?kind=quest,quest_secret,quest_veil,quest_settings`, `${api}/content?kind=world`, `${api}/content?kind=party`, `${api}/content?kind=shop,shop_secret`, `${api}/encounters`, `${api}/encounters?titles=1`, `${api}/encounters?history=1`, `${api}/inventory?characters=${top.id}`, `${api}/inventory?characters=${heroes}`, `${api}/inventory?pending=1`, `${api}/inventory?checks=1`, `${api}/inventory?dmStale=1`,
    `${api}/dashboard`, `${api}/parties`, `${api}/roster`, `${api}/sessions`, `${api}/journal`, `${api}/logs`, `${api}/messages?type=chat`, `${api}/messages?type=roll`, `${api}/npcs`, `${api}/quest-acceptances`, `${api}/unlock-recipients`, `${api}/characters`, `${api}/wiki-reads`, `${api}/assistant`, '/api/notifications',
  ];
  const rows = [];
  const all = new Map();
  for (const target of targets) {
    await fetch(target).then((response) => response.arrayBuffer());
    const before = statistics();
    const times = [];
    let size = 0;
    let status = 0;
    for (let run = 0; run < runs; run++) {
      const start = performance.now();
      const response = await fetch(target);
      size = (await response.arrayBuffer()).byteLength;
      status = response.status;
      times.push(performance.now() - start);
    }
    const ran = between(before, statistics());
    for (const row of ran) {
      const sum = all.get(row.query) ?? { query: row.query, calls: 0, ms: 0, rows: 0, blocks: 0 };
      for (const key of ['calls', 'ms', 'rows', 'blocks']) sum[key] += row[key];
      all.set(row.query, sum);
    }
    const sorted = [...times].sort((a, b) => a - b);
    const name = target.replaceAll(id, '<id>').replaceAll(large.publicId, '<id>').replaceAll(top.publicId, '<hero>').replaceAll(heroes, '<six>').replaceAll(top.id, '<one>');
    const row = { target: name, status, median: median(times), p95: sorted[Math.floor(sorted.length * 0.95)], size, statements: ran.reduce((sum, item) => sum + item.calls, 0) / runs, database: ran.reduce((sum, item) => sum + item.ms, 0) / runs };
    rows.push(row);
    console.log(`[perf] ${name}: ${status}, ${row.median.toFixed(0)} ms (95 % ${row.p95.toFixed(0)}), ${Math.round(size / 1024)} KB, ${row.statements.toFixed(0)} statements, ${row.database.toFixed(1)} ms in the database`);
  }
  writeResult('server.json', { runs, rows, statements: [...all.values()].sort((a, b) => b.ms / b.calls - a.ms / a.calls).slice(0, 60), busiest: [...all.values()].sort((a, b) => b.ms - a.ms).slice(0, 40) });
} finally {
  await app.close();
}
// The session keeps timers that would hold the process
process.exit();
