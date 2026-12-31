import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = readdirSync('src/components', { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx') && !name.includes('__tests__'));
const read = (name: string) => readFileSync(join('src/components', name), 'utf8');

describe('the main action of an area on phones', () => {
  it('stands in every area through the shared button', () => {
    const areas = ['quests/QuestsApp', 'world/WorldApp', 'codex/CodexApp', 'journal/JournalApp', 'planning/PlanningApp', 'documents/DocumentsApp', 'maps/MapOverview', 'presentation/PicturesApp', 'encounters/DmEncounters', 'shops/ShopDesk', 'content/LibraryTab', 'content/NotesTab', 'campaign/players/CharacterOverview', 'campaign/players/NpcOverview', 'campaign/players/MembersPanel', 'campaign/distribution/DistributionTab'];
    expect(areas.filter((area) => !read(`${area}.tsx`).includes('<ModuleNew>'))).toEqual([]);
  });

  it('is built nowhere else', () => {
    // The calendar's button only looks like it: it completes a choice and never goes away
    expect(files.filter((name) => /className="[^"]*\brealm-module-new\b/.test(read(name))).sort()).toEqual(['base/ModuleNew.tsx', 'calendar/CalendarPanel.tsx']);
  });
});
