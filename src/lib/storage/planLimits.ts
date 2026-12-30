/**
 * Editable platform limits (plan_limits, plan section 8.3).
 *
 * The admin panel shows byte limits in megabytes and counts as plain
 * numbers; this module converts and validates both directions. The ranges
 * keep an admin from locking everyone out (0) or effectively disabling a
 * limit by typo.
 */
import { isObject } from '../validate';

export const MB = 1024 * 1024;

export const PLAN_LIMIT_FIELDS = [
  { key: 'user_text_bytes', unit: 'mb', min: 1, max: 1024 },
  { key: 'user_media_bytes', unit: 'mb', min: 1, max: 10240 },
  { key: 'campaign_text_bytes', unit: 'mb', min: 1, max: 1024 },
  { key: 'campaign_media_bytes', unit: 'mb', min: 1, max: 10240 },
  { key: 'campaign_map_bytes', unit: 'mb', min: 1, max: 10240 },
  { key: 'max_owned_campaigns', unit: 'count', min: 1, max: 100 },
  { key: 'max_owned_characters', unit: 'count', min: 1, max: 500 },
  { key: 'max_reserve_characters', unit: 'count', min: 1, max: 500 },
  { key: 'max_campaign_seats', unit: 'count', min: 2, max: 100 },
  { key: 'max_rows_per_subject', unit: 'count', min: 100, max: 1_000_000 },
  { key: 'max_revisions_per_item', unit: 'count', min: 1, max: 50 },
] as const;

export type PlanLimitKey = (typeof PLAN_LIMIT_FIELDS)[number]['key'];
export type PlanLimitValues = Record<PlanLimitKey, number>;

/** Value as shown in the form: megabytes for byte limits */
export const toFormValue = (key: PlanLimitKey, stored: number): number => {
  const field = PLAN_LIMIT_FIELDS.find((f) => f.key === key)!;
  return field.unit === 'mb' ? Math.round(stored / MB) : stored;
};

/** All limits as the form shows them */
export function formLimits(stored: PlanLimitValues): PlanLimitValues {
  const values = { ...stored };
  for (const { key } of PLAN_LIMIT_FIELDS) values[key] = toFormValue(key, stored[key]);
  return values;
}

export type PlanLimitsParseResult =
  | { ok: true; values: Partial<PlanLimitValues> }
  | { ok: false; field: PlanLimitKey | null };

/**
 * Parses the admin form (form units). Unknown keys are rejected; missing
 * keys are left unchanged. Returns the values in storage units (bytes).
 */
export function parsePlanLimitsInput(input: unknown): PlanLimitsParseResult {
  if (!isObject(input)) return { ok: false, field: null };
  const known = new Set<string>(PLAN_LIMIT_FIELDS.map((f) => f.key));
  if (Object.keys(input).some((key) => !known.has(key))) return { ok: false, field: null };

  const values: Partial<PlanLimitValues> = {};
  for (const field of PLAN_LIMIT_FIELDS) {
    const raw = input[field.key];
    if (raw === undefined) continue;
    const number = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (!Number.isInteger(number) || (number as number) < field.min || (number as number) > field.max) {
      return { ok: false, field: field.key };
    }
    values[field.key] = field.unit === 'mb' ? (number as number) * MB : (number as number);
  }
  return { ok: true, values };
}
