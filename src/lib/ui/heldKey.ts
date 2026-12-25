/**
 * Whether a key press only repeats because Enter is held down. Browsers
 * click the focused button on every repeat: a menu that moves the focus
 * between its button and its entries would open and choose again and again
 * (plan documentation/20261221_plan_next_stage/06_text_items.md, phase 6).
 * Space is no case: it clicks once, when it is let go.
 */
export const isHeldEnter = ({ key, repeat }: { key: string; repeat: boolean }): boolean => repeat && key === 'Enter';
