/** Standard actions of SRD 5.2.1 (Rules Glossary, "Actions") in the order of the table */
export const STANDARD_ACTIONS = ['attack', 'dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'magic', 'ready', 'search', 'study', 'utilize'] as const;
export type StandardAction = (typeof STANDARD_ACTIONS)[number];
