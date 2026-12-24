/**
 * Deletes the files nobody owns any more (plan 20261221_plan_next_stage/09_maps_core.md,
 * phase 2; migration 20261224230000_maps.sql).
 *
 * Deleting a campaign puts its files on the list `media_removals` in the same
 * step, so no file is forgotten when a list can't be read or the storage
 * service fails; the nightly check adds map files without an entry. What can't
 * be deleted stays on the list for the next round: right after a campaign was
 * deleted and every hour.
 */
import { errorCode, logApiError } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import type { ServiceClient } from './media';

/** Files read from the list at once (the function gives at most 1000) */
const ROUND = 1000;
/** Files one request to the storage service deletes */
const PACKET = 100;
const EVERY_MS = 60 * 60 * 1000;

/** Works through the list; false when something stayed on it */
export async function removeWaitingFiles(service: ServiceClient): Promise<boolean> {
  for (;;) {
    const { data, error } = await service.rpc('media_to_remove', { p_limit: ROUND });
    if (error) {
      logApiError('storage', 'Reading the files to delete failed', error);
      return false;
    }
    const byBucket = new Map<string, string[]>();
    for (const row of data) byBucket.set(row.bucket_id, [...(byBucket.get(row.bucket_id) ?? []), row.object_path]);

    let complete = true;
    for (const [bucket, paths] of byBucket) {
      for (let start = 0; start < paths.length; start += PACKET) {
        const packet = paths.slice(start, start + PACKET);
        const removed = await service.storage.from(bucket).remove(packet);
        const finished = removed.error ? null : await service.rpc('finish_media_removal', { p_bucket_id: bucket, p_object_paths: packet });
        if (removed.error || finished?.error) {
          console.warn(`[storage] ${packet.length} file(s) of '${bucket}' stay on the list:`, errorCode(removed.error ?? finished?.error));
          complete = false;
        }
      }
    }
    // The same files would come again: the next round tries them
    if (!complete) return false;
    if (data.length < ROUND) return true;
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Starts a round without anyone waiting for it; one at a time, and one more when files came meanwhile */
export function startRemoval(): void {
  if (running) {
    again = true;
    return;
  }
  const service = createSupabaseServiceClient();
  if (!service) return;
  running = removeWaitingFiles(service)
    .then(() => undefined)
    .catch((err: unknown) => logApiError('storage', 'Deleting files without an owner failed', err))
    .finally(() => {
      running = null;
      if (!again) return;
      again = false;
      startRemoval();
    });
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Every hour from the server's first request on; never while pages are built */
export function keepRemoving(): void {
  if (timer) return;
  timer = setInterval(startRemoval, EVERY_MS);
  timer.unref();
  startRemoval();
}
