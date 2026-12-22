/**
 * The version this code was built as (plan
 * 20261221_plan_next_stage/01_versioning.md, section 4). The build computes it
 * from the change entries and bakes it in with Vite's `define`, like the build
 * id. Tests run without `define`, so it is read lazily.
 */
import type { ServerVersions } from './client';
import type { PartId } from './parts';

/** For example `0.30.1-alpha`; builds outside the deploy end with `+dev` */
export const ownVersion = (): string => (typeof __REALM_VERSION__ === 'string' ? __REALM_VERSION__ : '0.0.0+test');

/** What the server measures pages against (section 6) */
export const serverVersions = (): ServerVersions => ({ version: ownVersion(), minClient: typeof __REALM_MIN_CLIENT__ === 'string' ? __REALM_MIN_CLIENT__ : null });

/** The parts with their versions, without build mark; parts that can't be used yet are missing */
export const partVersions = (): Partial<Record<PartId, string>> => (typeof __REALM_PARTS__ === 'object' ? __REALM_PARTS__ : {});

/** `<time stamp>_<topic>` of the newest migration the build brings */
export const buildMigration = (): string | null => (typeof __REALM_MIGRATION__ === 'string' ? __REALM_MIGRATION__ : null);

/** A version since change entries exist, with the release notes its entries name */
export interface BuiltRelease {
  version: string;
  /** `YYYY-MM-DD` */
  date: string;
  notes: string[];
}

/** Every version since the history file ends, oldest first; the last one is this build */
export const builtReleases = (): readonly BuiltRelease[] => (typeof __REALM_RELEASES__ === 'object' ? __REALM_RELEASES__ : []);
