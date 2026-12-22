/**
 * How versions read in the interface (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3): the stage as a word in
 * front of the number ("Alpha 0.30.1"). The build mark of builds outside the
 * deploy (`+dev`) stays visible, so nobody takes one for a release.
 */
import type { Translator } from '../../i18n';
import { parseVersion } from './version';

/** `0.30.1-alpha` as "0.30.1": the number alone, where the stage is clear */
export const versionNumber = (version: string): string => version.replace(/-(?:alpha|beta)(?=$|\+)/, '');

/** `0.30.1-alpha` as "Alpha 0.30.1"; text that is no version stays as it is */
export function versionLabel(version: string, t: Translator): string {
  const parsed = parseVersion(version.split('+', 1)[0]);
  return parsed ? t(`versions.stages.${parsed.stage}`, { number: versionNumber(version) }) : version;
}
