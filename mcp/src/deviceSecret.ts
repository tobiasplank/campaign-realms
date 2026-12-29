/**
 * "Remember this device for 30 days" for the assistant: the secret the
 * campaign server gave out, one for each server, in a file only the user may
 * read. It spares the code, never the password or the vault password, and the
 * server decides whether it still counts (src/lib/auth/trustedDevices.ts).
 * The only thing the assistant ever writes to disk.
 */
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { hasOnly, isObject } from '../../src/lib/validate';

const SECRET = /^[A-Za-z0-9_-]{43}$/;

/** `%APPDATA%` on Windows, `XDG_CONFIG_HOME` or `~/.config` elsewhere */
export const deviceFile = (env: NodeJS.ProcessEnv = process.env, home = homedir()): string =>
  join(env.APPDATA || env.XDG_CONFIG_HOME || join(home, '.config'), 'campaign-realms', 'device.json');

export interface DeviceSecret {
  read(): Promise<string>;
  /** Null forgets it */
  write(secret: string | null): Promise<void>;
}

export function deviceSecret(origin: string, file = deviceFile()): DeviceSecret {
  const load = async (): Promise<Record<string, string>> => {
    try {
      const value: unknown = JSON.parse(await readFile(file, 'utf8'));
      if (!isObject(value) || !hasOnly(value, ['v', 'servers']) || value.v !== 1 || !isObject(value.servers)) return {};
      return Object.fromEntries(Object.entries(value.servers).flatMap(([server, secret]) => (typeof secret === 'string' && SECRET.test(secret) ? [[server, secret]] : [])));
    } catch {
      return {};
    }
  };
  return {
    read: async () => (await load())[origin] ?? '',
    async write(secret) {
      const servers = await load();
      if (!secret && !(origin in servers)) return;
      const { [origin]: _old, ...others } = servers;
      const next = secret ? { ...others, [origin]: secret } : others;
      if (Object.keys(next).length === 0) return rm(file, { force: true });
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      // Beside it and then in its place, so it never stands there half written or readable for others
      const draft = `${file}.${process.pid}`;
      await writeFile(draft, JSON.stringify({ v: 1, servers: next }), { mode: 0o600 });
      await chmod(draft, 0o600);
      await rename(draft, file);
    },
  };
}
