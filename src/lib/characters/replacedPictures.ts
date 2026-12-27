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
  /** Undone: the draft shows the picture again */
  keep: (path: string) => void;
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
    keep: (path) => void waiting.delete(path),
    stored: (kept) => {
      for (const [path, picture] of waiting) picture.unused = path !== kept;
      tidy();
    },
  };
}
