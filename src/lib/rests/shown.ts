/** The rest whose result this member last saw on this device; without storage it shows once more. */
const keyOf = (userId: string) => `realm-rest-shown:${userId}`;

export function wasShown(userId: string, restId: string): boolean {
  try {
    return window.localStorage.getItem(keyOf(userId)) === restId;
  } catch {
    return false;
  }
}

export function rememberRest(userId: string, restId: string): void {
  try {
    window.localStorage.setItem(keyOf(userId), restId);
  } catch {
    // Nothing is lost
  }
}
