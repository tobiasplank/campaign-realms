/**
 * The parts of the session cockpit, each loaded once its place is seen (fix
 * plan documentation/20261223_audit_2a_fixplan.md, S8): on phones and beside
 * a collapsed cockpit nothing of it loads until the member opens it.
 */
import { later } from '../../base/Later';
import { OPEN_COCKPIT_EVENT } from '../../../lib/ui/cockpit';

export const CockpitPlan = later(() => import('./CockpitPlan'), { start: 'seen' });
export const CockpitWhereabouts = later(() => import('./CockpitWhereabouts'), { start: 'seen' });
export const CockpitChat = later(() => import('./CockpitChat'), { start: 'seen', event: OPEN_COCKPIT_EVENT, spinner: true });
export const CockpitNotes = later(() => import('./CockpitNotes'), { start: 'seen', spinner: true });
