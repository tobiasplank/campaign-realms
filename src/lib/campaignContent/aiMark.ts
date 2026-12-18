/**
 * Assistant mark (plan 20261215_plan_claude_mcp_server.md, decision D5, and
 * its stages of 2026-12-18): content the local assistant worked on carries
 * `ai` inside its encrypted payload, so members see a tag while the server
 * learns nothing ([SEC-1]). The stage says how much is the assistant's:
 * `generated` (it wrote the text), `assisted` (a member's text it worded,
 * extended, summarized or imported) or `translated`. Payloads stored before
 * the stages hold `ai: true`, read as `generated` ([CODE-5]). The mark stays
 * when the content is edited in the app (`keepAiMark` in the modules' save
 * functions) until a member who may edit it removes it on purpose (`ai: false`
 * in the edited payload, never stored).
 */

export const AI_STAGES = ['generated', 'assisted', 'translated'] as const;
export type AiStage = (typeof AI_STAGES)[number];

export const isAiStage = (value: unknown): value is AiStage => (AI_STAGES as readonly unknown[]).includes(value);

export interface AiMarked {
  /** `false` only in an edited payload on its way to the save function: the member removed the mark */
  ai?: AiStage | false;
}

/** Parser part: `{}` when absent, the stage when set (`true` of older payloads is `generated`), null for anything else */
export function readAiMark(value: unknown): { ai?: AiStage } | null {
  if (value === undefined) return {};
  if (value === true) return { ai: 'generated' };
  return isAiStage(value) ? { ai: value } : null;
}

/** The stored stage of a payload, if any */
export const aiStageOf = (payload: AiMarked | null | undefined): AiStage | undefined => (payload?.ai ? payload.ai : undefined);

/**
 * The stage after the assistant worked on content again: text it wrote stays
 * `generated`; otherwise the new stage counts
 */
export const nextAiStage = (previous: AiMarked | null | undefined, stage: AiStage): AiStage => (previous?.ai === 'generated' ? 'generated' : stage);

/**
 * Keeps the stored version's mark when the edited payload lacks it; an
 * explicit `ai: false` removes it (the member rewrote the text or the mark
 * was wrong). The result never holds `false`.
 */
export function keepAiMark<T extends AiMarked>(payload: T, previous: AiMarked | null | undefined): T {
  if (payload.ai === false) {
    const removed = { ...payload };
    delete removed.ai;
    return removed;
  }
  const kept = aiStageOf(previous);
  return kept && !payload.ai ? { ...payload, ai: kept } : payload;
}
