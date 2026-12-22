/**
 * The release notes shipped with this build, parsed strictly: the proposals
 * for the admin console (src/data/releases/) and the notes that were online
 * before it existed (src/data/releases/online/). A file that doesn't parse is
 * left out and logged by name; the catalog test fails on it before a merge.
 */
import { builtReleases } from '../versions/current';
import { isReleaseId, parseNoteContent, parseOnlineNote, type NoteContent, type ReleaseNote } from './notes';

const proposalFiles = import.meta.glob<unknown>('../../data/releases/*.json', { eager: true, import: 'default' });
const onlineFiles = import.meta.glob<unknown>('../../data/releases/online/*.json', { eager: true, import: 'default' });

/** Every note from before the admin console belongs to this version */
export const ONLINE_VERSION = '0.30.0-alpha';

/** File path to note id: `../../data/releases/20261220-slug.json` gives `20261220-slug` */
export const noteIdOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, '');

const invalid: string[] = [];

function read<T>(files: Record<string, unknown>, parse: (id: string, value: unknown) => T | null): Map<string, T> {
  const parsed = new Map<string, T>();
  for (const [path, value] of Object.entries(files)) {
    const id = noteIdOf(path);
    const note = parse(id, value);
    if (note) parsed.set(id, note);
    else invalid.push(id);
  }
  return parsed;
}

export const ONLINE_NOTES: ReadonlyMap<string, ReleaseNote> = read(onlineFiles, (id, value) => parseOnlineNote(id, value, ONLINE_VERSION));

/** A proposal takes its version from the change entry that names it */
const versionOf = (id: string): string | null => builtReleases().find((release) => release.notes.includes(id))?.version ?? ONLINE_NOTES.get(id)?.version ?? null;

export const RELEASE_PROPOSALS: ReadonlyMap<string, NoteContent> = read(proposalFiles, (id, value) => {
  const content = isReleaseId(id) ? parseNoteContent(value) : null;
  return content && { ...content, version: content.version ?? versionOf(id) };
});

for (const id of invalid) console.error('[releases] Note file does not parse:', id);
export const INVALID_RELEASE_FILES: readonly string[] = invalid;
