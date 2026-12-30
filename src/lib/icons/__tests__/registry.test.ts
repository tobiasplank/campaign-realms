/** Which files the icons stand in: an island that brought all of them along would make every page larger. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICONS as ALL } from '../all';
import { ICON_MANIFEST, MAP_ICONS, SERVER_ICONS } from '../manifest.mjs';
import { iconOf } from '../known';
import { mapIcon } from '../maps';
import { MAP_ICONS as MAPS } from '../maps.generated';
import { ICONS } from '../registry.generated';
import { SERVER_ICONS as SERVER } from '../server.generated';

const root = join(import.meta.dirname, '../../../..');
const sources = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((file) => `src/${file.replaceAll('\\', '/')}`)
  .filter((file) => /\.tsx?$/.test(file) && !/__tests__|^src\/i18n\/|^src\/lib\/icons\//.test(file));

/** Files outside the icons that import one of these */
const importing = (files: string) => sources.filter((file) => new RegExp(`icons/(${files})'`).test(readFileSync(join(root, file), 'utf8')));

describe('icon files', () => {
  it('hold every icon of the manifest exactly once', () => {
    expect(Object.keys(ALL).sort()).toEqual(Object.keys(ICON_MANIFEST).sort());
    expect(Object.keys(MAPS)).toEqual([...MAP_ICONS].sort());
    expect(Object.keys(SERVER)).toEqual([...SERVER_ICONS].sort());
    expect(Object.keys(ICONS).length + MAP_ICONS.length + SERVER_ICONS.length).toBe(Object.keys(ICON_MANIFEST).length);
  });

  // `IconName` knows neither of these lists, so `pnpm check` finds a name in the wrong place
  it('keep those of the maps page in its parts', () => {
    expect(importing('maps|maps\\.generated').filter((file) => !/^src\/(components|lib)\/maps\//.test(file))).toEqual([]);
    expect(iconOf(mapIcon('ruler'))).toEqual(MAPS.ruler);
  });

  it('keep those only the server renders out of the islands', () => {
    // Read by OAuthButtons.astro and admin.astro only
    expect(importing('all|server\\.generated')).toEqual(['src/lib/admin/areas.ts', 'src/lib/auth/providers.ts']);
  });
});
