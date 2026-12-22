/** Every module, area and file has exactly one part (plan 01, phase 1) */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';
import { AVAILABLE_CAMPAIGN_MODULES } from '../../campaign/modules';
import { ownerOf, MODULE_PARTS, PART_GROUPS, PART_IDS, PARTS, SHARED_PATHS } from '../parts';

const SKIPPED = new Set(['node_modules', 'dist']);

function files(dir: string): string[] {
  return readdirSync(join(process.cwd(), dir)).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (SKIPPED.has(name)) return [];
    return statSync(join(process.cwd(), path)).isDirectory() ? files(path) : [path];
  });
}

const listed = [...PART_IDS.flatMap((id) => [...PARTS[id].paths]), ...SHARED_PATHS];

describe('versioned parts', () => {
  it('cover every file of the application', () => {
    // A new file or folder belongs in src/lib/versions/parts.ts, to a part or to the shared files
    expect(['src', 'mcp', 'public'].flatMap(files).filter((file) => ownerOf(file) === null)).toEqual([]);
  });

  it('list paths that exist, each once', () => {
    expect(listed.filter((path) => !existsSync(join(process.cwd(), path)))).toEqual([]);
    expect(listed.filter((path) => path.endsWith('/') !== statSync(join(process.cwd(), path)).isDirectory())).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('give a file to the part with the longest path', () => {
    expect(ownerOf('src/components/character/CharacterHeader.tsx')).toBe('character-sheet');
    expect(ownerOf('src/components/character/wizard/New.tsx')).toBe('character-wizard');
    expect(ownerOf('src/components/character/useItemCare.ts')).toBe('inventory');
    expect(ownerOf('src/i18n/en.ts')).toBe('shared');
    expect(ownerOf('supabase/migrations/1.sql')).toBeNull();
    // A folder with the same beginning is another folder
    expect(ownerOf('src/lib/questsOld/a.ts')).toBeNull();
  });

  it('exist for every module members can use', () => {
    expect(AVAILABLE_CAMPAIGN_MODULES.filter(({ id }) => MODULE_PARTS[id] === null)).toEqual([]);
  });

  it('have a known group and a name in both languages', () => {
    for (const id of PART_IDS) {
      expect(PART_GROUPS).toContain(PARTS[id].group);
      expect(PARTS[id].nameKey).toBe(`versions.parts.${id}`);
    }
    expect(Object.keys(en.versions.parts).sort()).toEqual([...PART_IDS].sort());
    expect(Object.keys(de.versions.parts).sort()).toEqual([...PART_IDS].sort());
  });
});
