/**
 * The version this code was built as (plan
 * 20261221_plan_next_stage/01_versioning.md, section 4). The build computes it
 * from the change entries and bakes it in with Vite's `define`, like the build
 * id. Tests run without `define`, so it is read lazily.
 */

/** For example `0.30.1-alpha`; builds outside the deploy end with `+dev` */
export const ownVersion = (): string => (typeof __REALM_VERSION__ === 'string' ? __REALM_VERSION__ : '0.0.0+test');
