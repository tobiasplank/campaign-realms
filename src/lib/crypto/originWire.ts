/**
 * Wire parsers of what is known about rows of former members (plan
 * documentation/20261225_plan_account_deletion.md, section 9).
 */
import { nullable, obj, oneOf, str, type Parser } from '../api/wire';
import { ORIGIN_STATES, type Origin } from './formerMembers';
import { signingKeysWire } from './keysWire';

export const originWire: Parser<Origin> = obj({
  state: oneOf(ORIGIN_STATES),
  campaignId: str,
  messageHash: nullable(str),
  signature: nullable(str),
  by: nullable(obj({ id: str, name: str, signingKeys: nullable(signingKeysWire) })),
});
