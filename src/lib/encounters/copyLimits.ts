/** Limits of the copies of fight events (eventCopies.ts), shared by the browser and the route */

/** Events one request copies at most; the database takes 200 */
export const COPIES_PER_REQUEST = 100;
/** Bytes of one copy's ciphertext: as large as an event may be (10924 characters of base64) */
export const COPY_BYTES_MAX = 8192;
