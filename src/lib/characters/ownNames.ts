/**
 * Names of the member's own characters, opened by the character list of the
 * page after signing in and read by its other parts ("Needs you", the
 * campaigns), so every card is opened once. They stay in the tab's memory.
 */
let names: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

export const ownNames = (): ReadonlyMap<string, string> => names;

export function tellOwnName(characterId: string, name: string): void {
  if (names.get(characterId) === name) return;
  names = new Map(names).set(characterId, name);
  for (const listener of listeners) listener();
}

export function watchOwnNames(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
