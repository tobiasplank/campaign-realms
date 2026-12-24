/**
 * The kind of campaign content the currency book enters
 * (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseCurrencyBook } from './currency';

export const CURRENCY_CONTENT = {
  currencies: strict(parseCurrencyBook),
} as const satisfies ContentKinds;
