/** Live co-editing of planning entries (phase R), DM roles only: the relay of src/lib/realtime/liveRoute.ts. */
import { liveRoute } from '../../../../lib/realtime/liveRoute';

export const { GET, POST } = liveRoute({ topic: 'planning' });
