/**
 * When a character waits for a DM role's approval (plan
 * documentation/20261228_plan_edit_for_player_and_approvals.md, section 3):
 * `campaigns.module_settings.approval` holds 'always' when every change of a
 * sheet waits; without it only a sheet that breaks the campaign's rules does.
 * Plaintext like the other module options: a mode name, no campaign content.
 */
import type { Json } from '../../types/database.types';
import { isObject } from '../validate';

export const APPROVAL_MODES = ['violations', 'always'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];
export const DEFAULT_APPROVAL_MODE: ApprovalMode = 'violations';

/** Settings form and API input; undefined for anything else */
export const parseApprovalMode = (raw: unknown): ApprovalMode | undefined => APPROVAL_MODES.find((mode) => mode === raw);

/**
 * What decides besides the sheet itself whether it waits: the mode and the
 * rules for characters. Compared only with itself, so an answer found out
 * under other rules counts no longer (attention.ts).
 */
export const sheetRulesMark = (characterRules: Json, moduleSettings: Json | null | undefined): string => `${campaignApprovalMode(moduleSettings)} ${JSON.stringify(characterRules)}`;

/** The mode in `module_settings`; campaigns that never chose one have the default */
export const campaignApprovalMode = (moduleSettings: Json | null | undefined): ApprovalMode =>
  (isObject(moduleSettings) ? parseApprovalMode(moduleSettings.approval) : undefined) ?? DEFAULT_APPROVAL_MODE;

/** `module_settings` with the mode applied; the default removes the key */
export function withApprovalMode(moduleSettings: Json | null | undefined, mode: ApprovalMode): { [key: string]: Json | undefined } {
  const { approval: _previous, ...rest } = isObject(moduleSettings) ? moduleSettings : {};
  return mode === DEFAULT_APPROVAL_MODE ? rest : { ...rest, approval: mode };
}
