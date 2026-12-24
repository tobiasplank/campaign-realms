/**
 * Kinds of campaign content the journal enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseJournalComment, parseJournalEntry } from './entry';

export const JOURNAL_CONTENT = {
  journal: strict(parseJournalEntry),
  journal_comment: strict(parseJournalComment),
} as const satisfies ContentKinds;
