/**
 * Standard actions of SRD 5.2.1 (Rules Glossary, "Actions") in the order of
 * the table: shown on the sheet's Actions tab and taken in a fight as the
 * public `act` event (plan 20261215_plan_session_one_feedback.md, S2).
 */
export const STANDARD_ACTIONS = ['attack', 'dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'magic', 'ready', 'search', 'study', 'utilize'] as const;
export type StandardAction = (typeof STANDARD_ACTIONS)[number];

/** Standard actions a fight records as such; Attack and Magic are the attack, spell and effect events */
export const ACT_ACTIONS = ['dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'ready', 'search', 'study', 'utilize'] as const;
export type ActAction = (typeof ACT_ACTIONS)[number];
export const isActAction = (value: unknown): value is ActAction => (ACT_ACTIONS as readonly unknown[]).includes(value);

/** Standard actions that name another creature (Help) */
export const ACT_TARGETED: readonly ActAction[] = ['help'];
