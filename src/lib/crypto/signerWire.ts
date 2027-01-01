/**
 * Whom a row is checked against, on the way to a worker (plan
 * documentation/20261225_plan_account_deletion.md, section 9). Pages never
 * parse it, so it stays out of what they load.
 */
import { int, nullable, obj, oneOf, str, WireError, type Parser } from '../api/wire';
import { FORMER_TARGETS, type FormerRowRef, type FormerSigner, type Signer } from './formerMembers';
import { signingKeysWire } from './keysWire';
import { originWire } from './originWire';

const rowRefWire: Parser<FormerRowRef> = obj({
  target: oneOf(FORMER_TARGETS),
  campaignId: str,
  id: str,
  section: nullable(str),
  revision: nullable(int),
  authorRole: nullable(str),
  distributionId: nullable(str),
});

const formerSignerWire: Parser<FormerSigner> = obj({ origin: originWire, row: rowRefWire });

/** Keys, or a former member's row, on the way to a worker */
export const signerWire: Parser<Signer> = (value, path) => {
  if (typeof value !== 'object' || value === null) throw new WireError(path ?? '');
  return 'origin' in value ? formerSignerWire(value, path) : signingKeysWire(value, path);
};
