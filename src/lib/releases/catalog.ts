/**
 * The release notes shipped with this build (phase 7): every file in
 * src/data/releases/, parsed strictly. A file that doesn't parse is left out
 * and logged by name; the catalog test fails on it before a merge.
 */
import { parseReleaseNote, type ReleaseNote } from './notes';

const files = import.meta.glob<unknown>('../../data/releases/*.json', { eager: true, import: 'default' });

/** File path to note id: `../../data/releases/20261220-slug.json` gives `20261220-slug` */
export const noteIdOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, '');

function load(): { notes: ReleaseNote[]; invalid: string[] } {
  const notes: ReleaseNote[] = [];
  const invalid: string[] = [];
  for (const [path, value] of Object.entries(files)) {
    const note = parseReleaseNote(noteIdOf(path), value);
    if (note) notes.push(note);
    else invalid.push(noteIdOf(path));
  }
  return { notes, invalid };
}

const loaded = load();
for (const id of loaded.invalid) console.error('[releases] Note file does not parse:', id);

export const RELEASE_NOTES: readonly ReleaseNote[] = loaded.notes;
export const INVALID_RELEASE_FILES: readonly string[] = loaded.invalid;
