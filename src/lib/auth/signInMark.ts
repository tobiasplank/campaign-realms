/**
 * What this browser remembers of its sign-in, so a page the browser kept
 * (somebody goes back) knows without asking the server that the sign-in it
 * was opened with has ended. `<id>.<who>`: signing out draws a new id and
 * leaves `who` open, the next signed-in page fills it in; another account
 * draws a new id as well. A page remembers the id it was last left with. `who`
 * is a short digest mixed with the id: it only compares, it names nobody.
 */
export const SIGN_IN_MARK_KEY = 'realm:sign-in';
const OUT = 'out';

/** FNV-1a: has to answer before the page is shown, which crypto.subtle can't */
function digest(text: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  return hash.toString(36);
}

const whoOf = (id: string, account: string): string => digest(`${id}:${account}`);
const newId = (): string => crypto.getRandomValues(new Uint32Array(2)).join('-');

function read(): { id: string; who: string } | null {
  try {
    const [, id, who] = /^([0-9-]{3,21})\.([0-9a-z]{1,7})$/.exec(localStorage.getItem(SIGN_IN_MARK_KEY) ?? '') ?? [];
    return id && who ? { id, who } : null;
  } catch {
    // Storage unavailable: only the server can tell
    return null;
  }
}

function write(id: string, who: string): void {
  try {
    localStorage.setItem(SIGN_IN_MARK_KEY, `${id}.${who}`);
  } catch {
    // Storage unavailable: only the server can tell
  }
}

/** Somebody signed out in this browser, or a page heard that the sign-in has ended */
export function markSignedOut(): void {
  if (read()?.who !== OUT) write(newId(), OUT);
}

/** Whether nobody signed in since the last sign-out */
export const isMarkedOut = (): boolean => read()?.who === OUT;

export interface SignInWatch {
  /** Whether the sign-in the page belongs to has ended; without a mark nobody knows, and the page stays */
  isOver: () => boolean;
  /** The page is left, still signed in as far as it knows */
  leave: () => void;
}

/**
 * Called once per page of a signed-in account. `fromHistory`: the browser may
 * have taken the page from its cache, so it says nothing about who is signed
 * in now.
 */
export function rememberSignIn(account: string, fromHistory: boolean): SignInWatch {
  const fits = (mark: { id: string; who: string }) => mark.who === whoOf(mark.id, account);
  if (!fromHistory) {
    const mark = read();
    if (!mark || (mark.who !== OUT && !fits(mark))) {
      const id = newId();
      write(id, whoOf(id, account));
    } else if (mark.who === OUT) write(mark.id, whoOf(mark.id, account));
  }
  let known = read()?.id;
  return {
    isOver: () => {
      const mark = read();
      return mark !== null && (!fits(mark) || (known !== undefined && mark.id !== known));
    },
    // The browser's storage may have been emptied while the page was open. The next page would draw
    // a new id, and this one would pass for signed out on the way back: it lost what was typed.
    leave: () => {
      const mark = read();
      if (mark && fits(mark)) known = mark.id;
      else if (!mark && known !== undefined) write(known, whoOf(known, account));
    },
  };
}
