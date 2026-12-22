import { describe, expect, it } from 'vitest';
import { DEFAULT_SERVER, GUIDE_CLIENTS, GUIDE_SYSTEMS, guideWays, systemOf } from '../assistantGuide';

const paths = { unix: '/path/to/file.mjs', windows: 'C:\\path\\file.mjs' };

describe('ways through the guide of the assistant', () => {
  it('has exactly one way for every client on every system', () => {
    const ways = guideWays(DEFAULT_SERVER, paths);
    for (const client of GUIDE_CLIENTS) {
      for (const system of GUIDE_SYSTEMS) expect(ways.filter((way) => way.client === client && (way.system === null || way.system === system))).toHaveLength(1);
    }
  });

  it('ends every setup and every update with signing in', () => {
    for (const way of guideWays(DEFAULT_SERVER, paths)) {
      expect(way.setup.at(-1)?.id).toBe('connect');
      expect(way.update.at(-1)?.id).toBe('reconnect');
    }
  });

  it('names the server only when it is not the default one', () => {
    const commands = (origin: string) => guideWays(origin, paths).flatMap((way) => way.setup.map((step) => step.command ?? '')).join('\n');
    expect(commands(DEFAULT_SERVER)).not.toContain('REALM_URL');
    expect(commands('http://localhost:4321')).toContain('-e REALM_URL=http://localhost:4321');
    expect(commands('http://localhost:4321')).toContain('"REALM_URL": "http://localhost:4321"');
  });

  it('opens with the system of the browser', () => {
    expect(systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('mac');
    expect(systemOf('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(systemOf(null)).toBe('linux');
  });
});
