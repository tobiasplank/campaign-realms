/**
 * Packs the local assistant (MCP server, plan
 * documentation/20261215_plan_claude_mcp_server.md, D4) for download from
 * our own origin: the bundled Node file for Claude Code and other MCP
 * clients, and an MCP Bundle (.mcpb: a zip with manifest.json and the
 * server) that Claude Desktop installs with a double click and runs with
 * its own Node. Writes them with their SHA-256 sums to
 * dist/client/assistant/, which the server serves as static files.
 *
 * Run after `pnpm mcp:build` and `astro build` (`pnpm build` does both).
 * No zip dependency: the files are few and small, so a minimal writer
 * (deflate, no zip64) is enough.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildNumbers } from './versions/git.ts';

const root = new URL('../', import.meta.url);
const server = readFileSync(new URL('mcp/dist/realm-mcp.mjs', root));
// The same number the build baked into the server (mcp/vite.config.ts)
const { app, assistantPackage: version } = buildNumbers(fileURLToPath(root));
const out = new URL('dist/client/assistant/', root);
mkdirSync(out, { recursive: true });

const manifest = {
  manifest_version: '0.3',
  name: 'campaign-realms',
  display_name: 'Campaign Realms',
  version,
  description: 'Reads and writes your Campaign Realms campaigns with your own keys, on your device.',
  long_description:
    'Moves notes and documents into a campaign (places, journal entries, quests, planning, codex), extends notes and drafts characters. It signs in through a local page on this device; passwords and keys never pass through the model. It serves a campaign only while the owner switched the assistant on and every member agreed. Part of Campaign Realms ' +
    `${app}.`,
  author: { name: 'Campaign Realms' },
  homepage: 'https://campaign-realms.eu/assistant',
  privacy_policies: ['https://campaign-realms.eu/privacy#assistant'],
  server: {
    type: 'node',
    entry_point: 'server/realm-mcp.mjs',
    mcp_config: { command: 'node', args: ['${__dirname}/server/realm-mcp.mjs'], env: {} },
  },
  compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: '>=22.0.0' } },
};

/** A zip archive of the given files (deflated, with data descriptors left out) */
function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  // 1980-01-01 00:00: fixed, so the same input packs to the same bytes
  const time = 0;
  const date = (0 << 9) | (1 << 5) | 1;
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28);
    local.push(header, nameBytes, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += header.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

const bundle = zip([
  { name: 'manifest.json', data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) },
  { name: 'server/realm-mcp.mjs', data: server },
]);

const outputs = { 'campaign-realms-assistant.mcpb': bundle, 'campaign-realms-assistant.mjs': server };
const sums = [];
for (const [name, data] of Object.entries(outputs)) {
  writeFileSync(new URL(name, out), data);
  sums.push(`${createHash('sha256').update(data).digest('hex')}  ${name}`);
}
writeFileSync(new URL('SHA256SUMS', out), `${sums.join('\n')}\n`);
console.log(`Packed the assistant ${version} of ${app}: ${Object.keys(outputs).join(', ')}`);
