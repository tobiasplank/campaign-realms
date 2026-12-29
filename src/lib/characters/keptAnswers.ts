/**
 * The player's answers to a DM's proposal while they are not sent yet
 * (ProposalPanel.tsx): the panel loads again whenever a proposal of the
 * campaign changes, and what the player chose and wrote stays. A decision
 * counts only for the point it was made for: where the DM changed the point,
 * the comment stays and the player decides again.
 */
import type { ProposalAnswer, ProposalItem } from '../rules/srd521/proposals';

export interface DraftAnswer {
  accepted: boolean | null;
  comment: string;
  /** What the point said when this was chosen or written */
  about: string;
  /** The DM changed the point after the player had decided */
  again?: true | undefined;
}

const aboutOf = (item: ProposalItem): string => JSON.stringify([item.change, item.comment]);

/** Answers to the points as they are now; `stored`: what the player had sent for an earlier state of the proposal */
export function keptAnswers(items: readonly ProposalItem[], held: Readonly<Record<string, DraftAnswer>>, stored: readonly ProposalAnswer[]): Record<string, DraftAnswer> {
  const sent = new Map(stored.map((answer) => [answer.id, answer]));
  return Object.fromEntries(
    items.map((item) => {
      const about = aboutOf(item);
      const own = held[item.id];
      if (!own || (own.accepted === null && own.comment === '' && !own.again)) {
        const before = sent.get(item.id);
        return [item.id, { accepted: before?.accepted ?? null, comment: before?.comment ?? '', about }];
      }
      if (own.about === about) return [item.id, own];
      return [item.id, { accepted: null, comment: own.comment, about, ...(own.accepted !== null || own.again ? { again: true as const } : {}) }];
    }),
  );
}
