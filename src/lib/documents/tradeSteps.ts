/**
 * Handing over the papers of a trade (plan 20261221_plan_next_stage/07,
 * phase 3). The page of a Dungeon Master that checks the goods of a trade
 * also compares each paper on the table with the document itself: its giver
 * must still hold it, alone, and the other side must have seen how it really
 * looks from outside. Then it wraps the keys for the receiver; the server
 * moves papers and goods in one transaction, or nothing. Loaded only for a
 * trade with papers.
 */
import type { CampaignKeys } from '../campaign/keys';
import { sameLook } from '../campaign/paperLook';
import type { TablePaper } from '../campaign/tradePapers';
import type { Identity } from '../crypto/identity';
import { fetchWikiRecipients } from '../wiki/store';
import type { PaperStep } from './handover';
import { loadDocuments, type OpenDocument } from './index';
import { buildPass, receiversOf } from './pass';
import { ownerOf } from './place';
import { isWhole } from './seals';
import { lookOf } from './view';

/** 'missing': this trade can't happen as both sides saw it; 'waiting': this page can't tell yet */
export type PaperVerdict = 'ready' | 'missing' | 'waiting';

const holders = ({ visibility, grants }: Pick<OpenDocument['record'], 'visibility' | 'grants'>): string[] =>
  visibility === 'selected' ? [...new Set(grants.flatMap((grant) => (grant.recipientKind === 'user' && grant.recipientId ? [grant.recipientId] : [])))] : [];

const heldAlone = (record: OpenDocument['record'], userId: string): boolean => holders(record).length === 1 && holders(record)[0] === userId;

/** Whether a paper on the table is still what the other side agreed to */
export function judgePaper(paper: Pick<TablePaper, 'documentId' | 'look' | 'gone'>, document: OpenDocument | null, giverId: string | undefined): PaperVerdict {
  // A label nobody can open any more, after a change of the DM key, can't be compared either
  if (paper.gone || !paper.documentId || paper.look === null) return 'missing';
  if (!document || !giverId || document.inside.state !== 'open') return 'waiting';
  if (!sameLook(lookOf(document), paper.look)) return 'missing';
  return heldAlone(document.record, giverId) && heldAlone(document.inside.row.record, giverId) ? 'ready' : 'missing';
}

export type StepsResult = { state: 'ready'; steps: PaperStep[] } | { state: 'missing' | 'waiting' };

/** One step per paper from its giver to the other of the two `characters` */
export async function tradeSteps(campaignId: string, papers: readonly TablePaper[], characters: readonly string[], keys: CampaignKeys, identity: Identity): Promise<StepsResult> {
  const [documents, recipients] = await Promise.all([loadDocuments(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  const steps: PaperStep[] = [];
  let waiting = false;
  for (const paper of papers) {
    const giver = paper.giverId;
    const receiver = characters.find((id) => id !== giver);
    if (!receiver || !characters.includes(giver)) return { state: 'missing' };
    const document = documents.find((entry) => entry.id === paper.documentId) ?? null;
    const verdict = judgePaper(paper, document, ownerOf(giver, recipients));
    if (verdict === 'missing') return { state: 'missing' };
    const receivers = receiversOf(`c:${receiver}`, recipients);
    if (verdict === 'waiting' || !document || !receivers) waiting = true;
    else steps.push({ paperId: paper.id, documentRevision: document.record.envelope.revision, sealed: isWhole(document.seal), step: await buildPass(campaignId, document, { from: `c:${giver}`, to: `c:${receiver}` }, receivers, keys, identity) });
  }
  return waiting ? { state: 'waiting' } : { state: 'ready', steps };
}
