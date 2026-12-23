/**
 * Shared parts of the measuring scripts (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phases P1 and P2). Only for a production build and a Supabase stack on this
 * device ([WORK-5]): every address must be loopback.
 *
 * Environment:
 *   PERF_URL        the local production server, default http://localhost:4330
 *   PERF_OUT        folder for results, outside the repository (required)
 *   PERF_PASSWORD, PERF_VAULT   passwords of the measuring accounts (required)
 *   PERF_DB_CONTAINER, CONTAINER_CLI   database container and docker or podman
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/** Stops the script unless the address is on this device */
export function loopback(name, value) {
  if (value && LOOPBACK.includes(new URL(value).hostname)) return value;
  console.error(`[perf] ${name} must point at a server on this device.`);
  process.exit(2);
}

export function need(name) {
  const value = process.env[name];
  if (value) return value;
  console.error(`[perf] Missing environment variable ${name}.`);
  process.exit(2);
}

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const BASE = loopback('PERF_URL', process.env.PERF_URL ?? 'http://localhost:4330');
export const OUT = need('PERF_OUT');
mkdirSync(OUT, { recursive: true });

/** The measuring accounts: one Dungeon Master and six players */
export const DM = 'perf-dm';
export const PLAYERS = ['perf-p1', 'perf-p2', 'perf-p3', 'perf-p4', 'perf-p5', 'perf-p6'];
export const mailOf = (name) => `${name}@example.test`;

const statePath = join(OUT, 'state.json');
export const readState = () => JSON.parse(readFileSync(statePath, 'utf8'));
export const writeState = (state) => writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
export const writeResult = (name, value) => writeFileSync(join(OUT, name), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);

/** Runs SQL in the local database container and returns its lines */
export function sql(text) {
  const cli = process.env.CONTAINER_CLI ?? 'podman';
  const container = process.env.PERF_DB_CONTAINER ?? 'supabase_db_supabase_campaign-realms';
  const result = spawnSync(cli, ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], { input: text, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`SQL failed: ${result.stderr.slice(0, 500)}`);
  return result.stdout.split('\n').filter(Boolean);
}

/** A value as an SQL literal; only text, numbers and null of our own */
export const literal = (value) => (value === null ? 'null' : typeof value === 'number' ? String(value) : `'${String(value).replaceAll("'", "''")}'`);

/** Seeded random numbers, so two runs build the same data (mulberry32) */
export function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
