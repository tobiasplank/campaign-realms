/**
 * Adding several pictures at once (plan 20261229_plan_picture_albums.md): one
 * after another, can be stopped, and what failed is named so it can be tried
 * again. What is stored stays.
 */
import { clip } from '../validate';
import { WikiImageError } from '../wiki/images';
import { PICTURE_LIMITS } from './piece';

/** At most this many files at once */
export const FILES_AT_ONCE = 50;
/** So many wait before the album is written; a page that closes loses their place, never the pictures */
const PER_WRITE = 5;

export interface FailedFile {
  file: File;
  /** `space` ends the run: every other file would fail as well */
  reason: 'space' | 'unreadable' | 'failed';
}

export interface AddingSteps {
  store: (file: File) => Promise<string>;
  /** Puts stored pictures into the album they were dropped on */
  place: (ids: string[]) => Promise<void>;
  progress: (done: number) => void;
  stopped: () => boolean;
}

export interface Added {
  ids: string[];
  failed: FailedFile[];
  /** Not tried: someone stopped it, or there was no room any more */
  left: File[];
  /** Stored, but they stand without an album */
  unplaced: string[];
}

/** The name of a file without its ending, with spaces for underscores */
export function nameOf(file: Pick<File, 'name'>): string | undefined {
  const plain = file.name.replace(/\.[^.\s]{1,5}$/, '').replace(/[_\s]+/g, ' ').trim();
  return plain ? clip(plain, PICTURE_LIMITS.name) : undefined;
}

const reasonOf = (err: unknown): FailedFile['reason'] => {
  if (err instanceof WikiImageError && err.status === 413) return 'space';
  // What `createImageBitmap` says about a file that is no picture
  return err instanceof DOMException && (err.name === 'InvalidStateError' || err.name === 'EncodingError') ? 'unreadable' : 'failed';
};

export async function addPictures(files: readonly File[], { store, place, progress, stopped }: AddingSteps): Promise<Added> {
  const result: Added = { ids: [], failed: [], left: [], unplaced: [] };
  let waiting: string[] = [];
  const write = async () => {
    const ids = waiting;
    waiting = [];
    if (ids.length > 0) await place(ids).catch(() => result.unplaced.push(...ids));
  };
  for (const [index, file] of files.entries()) {
    if (stopped()) {
      result.left = files.slice(index);
      break;
    }
    try {
      const id = await store(file);
      result.ids.push(id);
      waiting.push(id);
      if (waiting.length >= PER_WRITE) await write();
    } catch (err) {
      const reason = reasonOf(err);
      result.failed.push({ file, reason });
      if (reason === 'space') {
        result.left = files.slice(index + 1);
        break;
      }
    }
    progress(index + 1);
  }
  await write();
  return result;
}
