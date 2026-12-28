/**
 * The icons only the maps page shows. `IconName` doesn't know them, so the
 * type check finds one that is named without `mapIcon`; importing it brings
 * the icons along.
 */
import { addIcons } from './known';
import { MAP_ICONS } from './maps.generated';
import type { IconName } from './registry.generated';

addIcons(MAP_ICONS);

/** One of them for the shared components, which find it as soon as this file is loaded */
export const mapIcon = (name: keyof typeof MAP_ICONS): IconName => name as string as IconName;
