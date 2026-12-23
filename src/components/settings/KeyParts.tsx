/**
 * The parts of the key vault settings that work with the member's keys. The
 * settings dialog is on every page, so they load only once they are seen
 * (`client:visible`; fix plan documentation/20261223_audit_2a_fixplan.md, S8).
 */
import { later } from '../base/Later';

export const OwnFingerprint = later(() => import('./OwnFingerprint'), { spinner: true });
export const RecoverySeedRenewal = later(() => import('./RecoverySeedRenewal'), { spinner: true });
