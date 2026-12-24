/**
 * How a module enters its kinds of campaign content (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S10). Every module names the
 * kinds it owns with their strict parsers in a `kinds.ts` of its own and
 * hands that list to `openCampaignContent` and `saveCampaignContent`. This
 * folder therefore knows no module, a page loads only the parsers of what it
 * opens, and a kind nobody entered is an error of the type check instead of
 * a row that looks damaged.
 *
 * `__tests__/registry.test.ts` collects every `kinds.ts` and checks that
 * each kind of `CAMPAIGN_CONTENT_KINDS` is entered exactly once.
 */
import type { CampaignContentKind } from '../../types/database.types';
import { isObject } from '../validate';

export const PAYLOAD_VERSION = 1;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; problems: string[] };

/** Kinds with their parsers; a parser gets an object whose version was checked */
export type ContentKinds = { readonly [K in CampaignContentKind]?: (value: Record<string, unknown>) => ParseResult<unknown> };

/** The kinds a list enters */
export type KindIn<M extends ContentKinds> = keyof M & CampaignContentKind;

type PayloadOf<P> = P extends (value: never) => infer R ? Extract<R, { ok: true }> extends { value: infer T } ? T : never : never;

/** What the rows of these kinds hold, told apart by `kind` */
export type ContentIn<M extends ContentKinds> = { [K in KindIn<M>]: { kind: K; payload: PayloadOf<M[K]> } }[KindIn<M>];

/** Enters a parser that answers null for everything it doesn't know */
export const strict =
  <T>(parse: (value: Record<string, unknown>) => T | null) =>
  (value: Record<string, unknown>): ParseResult<T> => {
    const parsed = parse(value);
    return parsed === null ? { ok: false, problems: [] } : { ok: true, value: parsed };
  };

/** The kinds of a list, for loading them */
export const kindsOf = <M extends ContentKinds>(kinds: M): KindIn<M>[] => Object.keys(kinds) as KindIn<M>[];

const enters = <M extends ContentKinds>(kinds: M, kind: CampaignContentKind): kind is KindIn<M> => Object.hasOwn(kinds, kind);

/**
 * Checks a decrypted payload against the row's plaintext kind. Unknown
 * versions, extra fields, oversized texts and invalid data are rejected, and
 * so is a kind the list doesn't enter.
 */
export function parseContentPayload<M extends ContentKinds>(kinds: M, kind: CampaignContentKind, value: unknown): ParseResult<ContentIn<M>> {
  if (!isObject(value) || value.v !== PAYLOAD_VERSION) return { ok: false, problems: ['v: unsupported'] };
  const result = enters(kinds, kind) ? kinds[kind]?.(value) : undefined;
  if (!result) return { ok: false, problems: [`${kind}: not entered here`] };
  if (!result.ok) return { ok: false, problems: result.problems.length > 0 ? result.problems : [kind] };
  // The parser entered under this kind made the payload, so the pair belongs together
  return { ok: true, value: { kind, payload: result.value } as ContentIn<M> };
}
