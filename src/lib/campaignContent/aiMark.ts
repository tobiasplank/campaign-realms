/**
 * Assistant mark (plan 20261215_plan_claude_mcp_server.md, decision D5):
 * content the local assistant created carries `ai: true` inside its
 * encrypted payload, so members see a tag while the server learns nothing
 * ([SEC-1]). The field is optional, so older payloads keep parsing
 * ([CODE-5]), and it stays when the content is edited in the app
 * (`keepAiMark` in the modules' save functions).
 */

export interface AiMarked {
  ai?: true;
}

/** Parser part: `{}` when absent, `{ ai: true }` when set, null for anything else */
export function readAiMark(value: unknown): AiMarked | null {
  if (value === undefined) return {};
  return value === true ? { ai: true } : null;
}

/** Keeps the stored version's mark when the edited payload lacks it */
export function keepAiMark<T extends AiMarked>(payload: T, previous: AiMarked | null | undefined): T {
  return previous?.ai === true && payload.ai !== true ? { ...payload, ai: true } : payload;
}
