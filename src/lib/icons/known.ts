/** The icons the islands of this page can show: the shared ones, and what a part of the application adds (maps.ts). */
import { ICONS, type IconDefinition, type IconName } from './registry.generated';

const known: Record<string, IconDefinition | undefined> = { ...ICONS };

export const addIcons = (icons: Readonly<Record<string, IconDefinition>>): void => void Object.assign(known, icons);

/** Null only for a name that no list has */
export function iconOf(name: IconName): IconDefinition | null {
  const icon = known[name];
  if (!icon && import.meta.env.DEV) throw new Error(`Icon "${name}" is not loaded: import the file that adds it (src/lib/icons/manifest.mjs)`);
  return icon ?? null;
}
