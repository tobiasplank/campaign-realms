/**
 * Compares lists the code and the database both keep, after all migrations:
 *
 *   node scripts/db-lists.mjs <container of the database>
 *
 * Migrations that replace a whole check constraint lose what another package
 * added to it, and git reports nothing, because the files differ. CI runs this
 * in the job "database". It only reads. `CONTAINER_CLI=podman` for Podman.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const LISTS = [
  { file: 'src/types/database.types.ts', name: 'CAMPAIGN_CONTENT_KINDS', table: 'campaign_content', constraint: 'campaign_content_kind_check' },
  { file: 'src/lib/campaign/logs.ts', name: 'LOG_EVENTS', table: 'campaign_logs', constraint: 'campaign_logs_event_check' },
];

const container = process.argv[2];
if (!container) {
  console.error('usage: node scripts/db-lists.mjs <container of the database>');
  process.exit(2);
}

const stringsIn = (/** @type {string} */ text) => [...text.matchAll(/'([a-z_.]+)'/g)].map((match) => match[1]);

/** The strings of `export const <name> = [...]`; read as text, because plain Node can't load every module */
function listInCode({ file, name }) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const start = text.indexOf(`export const ${name} = [`);
  const end = text.indexOf(']', start);
  if (start < 0 || end < 0) throw new Error(`${name} not found in ${file}`);
  return stringsIn(text.slice(start, end).replace(/\/\/.*$/gm, ''));
}

function listInDatabase({ table, constraint }) {
  const sql = `select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.${table}'::regclass and conname = '${constraint}'`;
  return stringsIn(execFileSync(process.env.CONTAINER_CLI ?? 'docker', ['exec', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8' }));
}

let wrong = false;
for (const list of LISTS) {
  const [code, database] = [listInCode(list), listInDatabase(list)];
  if (code.length === 0 || database.length === 0) throw new Error(`${list.name}: nothing to compare`);
  const missing = code.filter((entry) => !database.includes(entry));
  const unknown = database.filter((entry) => !code.includes(entry));
  if (missing.length > 0) console.error(`${list.constraint} lacks: ${missing.join(', ')}`);
  if (unknown.length > 0) console.error(`${list.name} in ${list.file} lacks: ${unknown.join(', ')}`);
  wrong ||= missing.length + unknown.length > 0;
  if (missing.length + unknown.length === 0) console.log(`${list.name}: ${code.length} entries, the same in both`);
}
process.exit(wrong ? 1 : 0);
