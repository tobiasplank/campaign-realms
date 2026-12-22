/**
 * Strict reading of tool arguments (plan 20261215_plan_claude_mcp_server.md,
 * M1): the model's arguments are outside data, so they go through the same
 * kind of checks as request bodies ([SEC-3], [CODE-2]): unknown keys are
 * rejected, texts are bounded, choices must be in their list.
 */
import { hasOnly, isObject, isUuid, type PlainObject } from '../../src/lib/validate';
import { AI_STAGES, type AiStage } from '../../src/lib/campaignContent/aiMark';

export class InputError extends Error {}

/** Rejects keys the tool doesn't know and names them; `hints` says for a key what to do instead */
export function only(input: PlainObject, keys: readonly string[], hints: Readonly<Record<string, string>> = {}): void {
  if (hasOnly(input, keys)) return;
  const unknown = Object.keys(input).filter((key) => !keys.includes(key));
  const advice = unknown.flatMap((key) => (Object.hasOwn(hints, key) ? [`"${key}": ${hints[key]}`] : []));
  throw new InputError([`Nothing was done. Unknown: ${unknown.map((key) => `"${key.slice(0, 40)}"`).join(', ')}.`, ...advice, `Allowed: ${keys.join(', ')}.`].join(' '));
}

export function text(input: PlainObject, key: string, max: number, required = true): string {
  const value = input[key];
  if (value === undefined && !required) return '';
  if (typeof value !== 'string') throw new InputError(`"${key}" must be text.`);
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > max) throw new InputError(`"${key}" must have 1 to ${max} characters.`);
  return trimmed;
}

export function choice<T extends string>(input: PlainObject, key: string, list: readonly T[], fallback?: T): T {
  const value = input[key];
  if (value === undefined && fallback !== undefined) return fallback;
  const found = list.find((item) => item === value);
  if (!found) throw new InputError(`"${key}" must be one of: ${list.join(', ')}.`);
  return found;
}

export function optionalId(input: PlainObject, key: string): string | null {
  const value = input[key];
  if (value === undefined || value === null) return null;
  if (!isUuid(value)) throw new InputError(`"${key}" must be an id from a list tool.`);
  return value.toLowerCase();
}

export function flag(input: PlainObject, key: string): boolean {
  const value = input[key];
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new InputError(`"${key}" must be true or false.`);
  return value;
}

export function objectArg(input: PlainObject, key: string): PlainObject {
  const value = input[key];
  if (!isObject(value)) throw new InputError(`"${key}" must be an object.`);
  return value;
}

/** The public id of a campaign: 10 characters as list_campaigns shows them */
export function campaignArg(input: PlainObject): string {
  const value = text(input, 'campaign', 10);
  if (!/^[0-9a-z]{10}$/i.test(value)) throw new InputError('"campaign" must be the 10-character id from list_campaigns.');
  return value.toLowerCase();
}

export const CAMPAIGN_PROPERTY = { campaign: { type: 'string', description: 'Campaign id from list_campaigns (10 characters).' } } as const;

/** A list of texts, each bounded; missing gives an empty list */
export function textList(input: PlainObject, key: string, maxItems: number, maxLength: number): string[] {
  const value = input[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw new InputError(`"${key}" must be a list of at most ${maxItems} texts.`);
  return value.map((item) => {
    if (typeof item !== 'string' || !item.trim() || item.trim().length > maxLength) throw new InputError(`Every entry of "${key}" must have 1 to ${maxLength} characters.`);
    return item.trim();
  });
}

/** A whole number from 0 to max; missing gives 0 */
export function count(input: PlainObject, key: string, max: number): number {
  const value = input[key];
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw new InputError(`"${key}" must be a whole number from 0 to ${max}.`);
  return value;
}

/** The AI mark's stage (D5, stages of 2026-12-18): how much of the text is the assistant's */
export const AI_PROPERTY = {
  ai: {
    type: 'string',
    enum: [...AI_STAGES],
    description:
      "How much of the text is yours, shown to every reader as the AI tag: generated (you wrote it), assisted (the user's own text that you worded, summarized, extended or imported), translated (the user's own text in another language). Default: generated for new content you write, assisted for additions and imports.",
  },
} as const;

/** The stage the arguments name, undefined when they name none (the caller picks the default) */
export const aiArg = (input: PlainObject): AiStage | undefined => (input.ai === undefined ? undefined : choice(input, 'ai', AI_STAGES));
