/**
 * Portraits a character draft no longer shows. Their files are deleted only
 * once the character is stored without them: until then the stored card still
 * names the old one, and a save that fails or never happens keeps it.
 */
export interface ReplacedPictures {
  /** The draft shows another picture or none now; `held` while the change can still be undone */
  replaced: (path: string, held?: boolean) => void;
  /** The change can't be undone any more */
  release: (path: string) => void;
  /** Undone: the draft shows the picture again; false when its file is deleted already */
  keep: (path: string) => boolean;
  /** The card is stored and names this picture, or none */
  stored: (path: string | null) => void;
}

export function replacedPictures(remove: (path: string) => void): ReplacedPictures {
  /** `unused`: the stored card doesn't name it any more */
  const waiting = new Map<string, { held: boolean; unused: boolean }>();
  const tidy = () => {
    for (const [path, { held, unused }] of waiting) {
      if (held || !unused) continue;
      waiting.delete(path);
      remove(path);
    }
  };
  return {
    replaced: (path, held = false) => void waiting.set(path, { held, unused: false }),
    release: (path) => {
      const picture = waiting.get(path);
      if (picture) picture.held = false;
      tidy();
    },
    keep: (path) => waiting.delete(path),
    stored: (kept) => {
      for (const [path, picture] of waiting) picture.unused = path !== kept;
      tidy();
    },
  };
}

/** For a wizard that stores no card: nothing stored names its portraits, so a file goes with its change */
export function unstoredPictures(remove: (path: string) => void): ReplacedPictures {
  const removed = new Set<string>();
  const release = (path: string) => {
    if (removed.has(path)) return;
    removed.add(path);
    remove(path);
  };
  return { replaced: (path, held) => (held ? undefined : release(path)), release, keep: (path) => !removed.has(path), stored: () => undefined };
}

/**
 * A removed portrait that can be undone for a moment. Leaving the page
 * (`pagehide` of `page`) ends that moment too, otherwise nobody would ever
 * delete the file. `undo` answers false when it came too late: a page brought
 * back by the browser's back button still shows the toast.
 */
export function removedPicture(pictures: ReplacedPictures, path: string, page: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): { undo: () => boolean; settle: () => void } {
  const settle = () => {
    page.removeEventListener('pagehide', settle);
    pictures.release(path);
  };
  pictures.replaced(path, true);
  page.addEventListener('pagehide', settle);
  return {
    undo: () => {
      page.removeEventListener('pagehide', settle);
      return pictures.keep(path);
    },
    settle,
  };
}
