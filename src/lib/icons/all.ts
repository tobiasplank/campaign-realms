/** Every icon, for what the server renders (Icon.astro). Never import it from an island: it would bring all of them along. */
import { MAP_ICONS } from './maps.generated';
import { ICONS as SHARED_ICONS } from './registry.generated';
import { SERVER_ICONS } from './server.generated';

export const ICONS = { ...SHARED_ICONS, ...MAP_ICONS, ...SERVER_ICONS };
export type IconName = keyof typeof ICONS;
