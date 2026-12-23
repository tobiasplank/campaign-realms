/** The dialog that starts a session, loaded when its button is pressed (fix plan S8) */
import { later } from '../../base/Later';
import { OPEN_SESSION_START_EVENT } from '../../../lib/ui/campaignEvents';

export default later(() => import('./SessionStartDialog'), { start: 'event', event: OPEN_SESSION_START_EVENT });
