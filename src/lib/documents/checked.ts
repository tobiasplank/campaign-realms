/**
 * Whether this tab has looked for documents that were given only halfway
 * (plan 20261221_plan_next_stage/07; `reconcileDocuments`). Finding them
 * means loading every document, so the DM automat does it once per tab and
 * again after giving. Without storage it looks each time.
 */
const keyOf = (campaignId: string) => `realm-documents-checked:${campaignId}`;

const quietly = <T>(work: () => T, otherwise: T): T => {
  try {
    return work();
  } catch {
    return otherwise;
  }
};

const DONE = 'done';

export const documentsChecked = (campaignId: string) => {
  const read = () => quietly(() => window.sessionStorage.getItem(keyOf(campaignId)), null);
  const write = (value: string) => quietly(() => window.sessionStorage.setItem(keyOf(campaignId), value), undefined);
  return {
    /** What `settle` needs, taken before looking */
    read,
    isDone: (): boolean => read() === DONE,
    /** Nothing was left; counts only when no document was given while the automat looked */
    settle: (before: string | null): void => {
      if (read() === before) write(DONE);
    },
    /** A document is being given: look again */
    forget: (): void => write(crypto.randomUUID()),
  };
};
