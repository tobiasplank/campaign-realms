/** The editor of effects: only some kinds need it, and never in their first step */
import { later } from '../../base/Later';

export default later(() => import('./GrantEditor'), { ahead: true, spinner: true });
