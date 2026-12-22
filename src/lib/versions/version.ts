/**
 * Version numbers of the application and its parts (plan
 * 20261221_plan_next_stage/01_versioning.md, section 3): parsing, writing,
 * comparing and raising them. Pure and without imports, because the build
 * scripts load this folder directly with Node.
 *
 * The number starts again with every stage (0.0.1-beta follows
 * 0.30.0-alpha), so the usual comparison would call the beta older. Ours
 * looks at the stage first; it is the only one to use for our versions.
 */

/** Stages in their order; a release carries no suffix */
export const STAGES = ['alpha', 'beta', 'release'] as const;
export type Stage = (typeof STAGES)[number];

export interface Version {
  major: number;
  minor: number;
  patch: number;
  stage: Stage;
}

/** What a change means to members: `none` changes no number */
export const STEPS = ['none', 'patch', 'minor', 'major'] as const;
export type Step = (typeof STEPS)[number];

const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-(alpha|beta))?$/;

/** `0.30.0-alpha`, or null; a build mark such as `+dev` is not part of a version */
export function parseVersion(text: unknown): Version | null {
  const match = typeof text === 'string' ? VERSION.exec(text) : null;
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    stage: match[4] === 'alpha' || match[4] === 'beta' ? match[4] : 'release',
  };
}

export const formatVersion = ({ major, minor, patch, stage }: Version): string =>
  `${major}.${minor}.${patch}${stage === 'release' ? '' : `-${stage}`}`;

/** Negative when `a` is older than `b`: stage first, then the number */
export const compareVersions = (a: Version, b: Version): number =>
  STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || a.major - b.major || a.minor - b.minor || a.patch - b.patch;

/** The version as plain numbers with the stage in front (`0.0.30.0`), for shell scripts that order with `sort -V` */
export const versionOrder = (version: Version): string => [STAGES.indexOf(version.stage), version.major, version.minor, version.patch].join('.');

/** The first version of a stage: for everything when the stage begins, and for a part that is new in it */
export const firstOf = (stage: Stage): Version =>
  stage === 'release' ? { major: 1, minor: 0, patch: 0, stage } : { major: 0, minor: 0, patch: 1, stage };

/** The strongest step of a list */
export const highestStep = (steps: readonly Step[]): Step => steps.reduce<Step>((top, step) => (STEPS.indexOf(step) > STEPS.indexOf(top) ? step : top), 'none');

/** While the first number is 0, a major step raises the minor number */
export function raise(version: Version, step: Step): Version {
  const { major, minor, patch, stage } = version;
  if (step === 'none') return version;
  if (step === 'patch') return { major, minor, patch: patch + 1, stage };
  if (step === 'minor' || major === 0) return { major, minor: minor + 1, patch: 0, stage };
  return { major: major + 1, minor: 0, patch: 0, stage };
}
