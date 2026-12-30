/**
 * The areas a release note is filed under (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3): the parts members know
 * (decision D9) and a few words for the rest, which has no part they would
 * recognize.
 */
import type { Translator } from '../../i18n';
import { versionLabel } from '../versions/display';
import { PART_IDS, PARTS, type PartId } from '../versions/parts';

const MEMBER_GROUPS: readonly string[] = ['modules', 'areas', 'characters'];
export const isMemberPart = (part: PartId): boolean => MEMBER_GROUPS.includes(PARTS[part].group);

const OTHER_AREAS = ['account', 'design', 'assistant', 'app'] as const;
type OtherArea = (typeof OTHER_AREAS)[number];
export type ReleaseArea = PartId | OtherArea;

export const RELEASE_AREAS: readonly ReleaseArea[] = [...PART_IDS.filter(isMemberPart), ...OTHER_AREAS];

const isOther = (area: ReleaseArea): area is OtherArea => OTHER_AREAS.some((other) => other === area);

/** i18n key of an area's name */
export const areaKey = (area: ReleaseArea): string => (isOther(area) ? `versions.areas.${area}` : PARTS[area].nameKey);

/** Where a note belongs: "Maps, Alpha 0.14.0", or the area alone while nobody named a version */
export const placeLabel = (area: ReleaseArea, version: string | null, t: Translator): string => [t(areaKey(area)), version && versionLabel(version, t)].filter(Boolean).join(', ');
