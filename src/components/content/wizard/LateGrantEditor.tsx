/**
 * The editor of a feature's effects, loaded apart from the content wizard:
 * only some kinds of content have effects, and only on a later step. The
 * wizard fetches it ahead for those kinds, so opening the step never waits.
 */
import { later } from '../../base/Later';

export default later(() => import('./GrantEditor'), { spinner: true });
