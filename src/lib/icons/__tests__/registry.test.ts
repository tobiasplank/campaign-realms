/** Which files the icons stand in: an island that shows one its page doesn't load would show nothing. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICONS as ALL } from '../all';
import { ICON_MANIFEST, MAP_ICONS, SERVER_ICONS } from '../manifest.mjs';
import { MAP_ICONS as MAPS } from '../maps.generated';
import { ICONS } from '../registry.generated';
import { SERVER_ICONS as SERVER } from '../server.generated';

const root = join(import.meta.dirname, '../../../..');
const sources = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((file) => `src/${file.replaceAll('\\', '/')}`)
  .filter((file) => /\.tsx?$/.test(file) && !/__tests__|^src\/i18n\/|^src\/lib\/icons\//.test(file));

/** Island code that shows icons and names one of the list as a word of its own */
function naming(icons: readonly string[], except: (file: string) => boolean): string[] {
  const word = new RegExp(`['"\`](${icons.join('|')})['"\`]`);
  return sources.filter((file) => !except(file)).filter((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    return /\bIcon(Name)?\b|\bicon\b/.test(text) && word.test(text);
  });
}

describe('icon files', () => {
  it('hold every icon of the manifest exactly once', () => {
    expect(Object.keys(ALL).sort()).toEqual(Object.keys(ICON_MANIFEST).sort());
    expect(Object.keys(MAPS)).toEqual([...MAP_ICONS].sort());
    expect(Object.keys(SERVER)).toEqual([...SERVER_ICONS].sort());
    expect(Object.keys(ICONS).length + MAP_ICONS.length + SERVER_ICONS.length).toBe(Object.keys(ICON_MANIFEST).length);
  });

  it('keep icons of the maps page in the parts of the maps page, which adds them', () => {
    expect(naming(MAP_ICONS, (file) => /^src\/(components|lib)\/maps\//.test(file))).toEqual([]);
    expect(readFileSync(join(root, 'src/components/maps/MapsApp.tsx'), 'utf8')).toContain("import '../../lib/icons/maps';");
  });

  it('keep icons only the server renders out of the islands', () => {
    // Read by OAuthButtons.astro only
    expect(naming(SERVER_ICONS, (file) => file === 'src/lib/auth/providers.ts')).toEqual([]);
    const importing = sources.filter((file) => /icons\/(all|server\.generated)'/.test(readFileSync(join(root, file), 'utf8')));
    expect(importing).toEqual(['src/lib/auth/providers.ts']);
  });
});
