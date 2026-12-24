/**
 * Who may create items without rules values (plan 06, D38), apart from the
 * inventory ledger (inventory.ts) for the settings, which only offer the choice.
 */
export const FREE_TEXT_ITEM_RULES = ['dm', 'everyone'] as const;
export type FreeTextItemRule = (typeof FREE_TEXT_ITEM_RULES)[number];
