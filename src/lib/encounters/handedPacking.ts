/**
 * A handed over fight as its play request holds it: packed, because a long
 * fight changes a character hundreds of times. The request pads it afterwards
 * (`encryptPadded`), so the stored length says no more than one of three
 * sizes. Whether it fits is known here, before anything is sent.
 */
import { packText, unpackText } from '../crypto/packing';
import { utf8ToBytes } from '../crypto/encoding';
import { EFFECTS_MAX, type HandedOver } from './handedEffects';

/** What 16 KiB hold, the limit of the table character_play_requests, without the tag (16 bytes) and the length in the padding (4) */
const PACKED_MAX = 16 * 1024 - 16 - 4;
/** More than `EFFECTS_MAX` changes ever take */
const UNPACKED_MAX = 512 * 1024;

/** The fight changed the character more often than one request holds; nothing was sent */
export class FightTooLongError extends Error {
  constructor() {
    super('fight too long');
    this.name = 'FightTooLongError';
  }
}

export async function packHandedOver(body: { result?: HandedOver }): Promise<Uint8Array> {
  const text = JSON.stringify(body);
  if ((body.result?.effects.length ?? 0) > EFFECTS_MAX || utf8ToBytes(text).length > UNPACKED_MAX) throw new FightTooLongError();
  const packed = await packText(text);
  if (packed.length > PACKED_MAX) throw new FightTooLongError();
  return packed;
}

/** The body as unknown, still to be parsed; null when the bytes are none */
export async function unpackHandedOver(content: Uint8Array): Promise<unknown> {
  try {
    const text = await unpackText(content, UNPACKED_MAX);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
