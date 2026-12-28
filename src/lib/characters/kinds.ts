/** The kind of campaign content characters enter (campaignContent/registry.ts): what DM roles allow on a sheet */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseSheetAllowance } from './allowances';

export const ALLOWANCE_CONTENT = {
  sheet_allowance: strict(parseSheetAllowance),
} as const satisfies ContentKinds;
