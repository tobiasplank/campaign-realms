/**
 * A view that loads again while it is open keeps what it shows when that
 * fails: with the message in its place, an open form and its text would be
 * gone. It asks for what is loaded, too (`failed && !loaded`); views that
 * show the message alone stand here with the reason why nothing is lost.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = join(import.meta.dirname, '../..');

/** `useCampaignKeys` reports a failure only while there are no keys at all */
const KEYS_ONLY = ['calendar/CalendarApp.tsx', 'campaign/cockpit/CockpitWhereabouts.tsx', 'world/WorldApp.tsx'];
/** The message stands inside the case that nothing is loaded */
const NOTHING_LOADED = ['maps/MapsApp.tsx', 'presentation/PicturesApp.tsx', 'presentation/TableApp.tsx'];
/** Load once, or once more after their own save */
const LOADED_ONCE = [
  'campaign/conditions/ConditionEditor.tsx',
  'campaign/currency/CurrencyEditor.tsx',
  'campaign/distribution/PlunderPapers.tsx',
  'campaign/players/NpcBlockEditor.tsx',
  'shops/ShopPapersField.tsx',
];
/** Nobody types in them */
const ONLY_SHOWS = [
  'admin/AdminClosing.tsx',
  'campaign/workspace/CampaignKeyStatus.tsx',
  'campaign/workspace/KeyFingerprints.tsx',
  'codex/WikiOrigin.tsx',
  'content/EntryDetail.tsx',
  'encounters/ParticipantDetails.tsx',
];

const ALONE = /if \((?:[^&()]+\|\| )?(?:\w+\.)?failed\) (?:return [^;\n]|\{)/;

describe('views that load again', () => {
  it('keep their forms when loading again fails', () => {
    const found = readdirSync(COMPONENTS, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && ALONE.test(readFileSync(join(COMPONENTS, file), 'utf8')))
      .sort();
    expect(found).toEqual([...KEYS_ONLY, ...NOTHING_LOADED, ...LOADED_ONCE, ...ONLY_SHOWS].sort());
  });
});
