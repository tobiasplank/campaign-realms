/**
 * What an entry shows to everyone who reads it (plan
 * documentation/20261221_plan_next_stage/07, phase P4 of the codex): needed
 * when two members edit at the same time, so that a form that was opened
 * earlier never puts back what the newer version no longer shows.
 */
import type { WikiNode } from './doc';
import { nodeText } from './doc';
import type { WikiPayload } from './entry';

/** Summary, every text block, every connection and every image outside secret passages, in order */
export function openPieces(payload: Pick<WikiPayload, 'doc'> & Partial<Pick<WikiPayload, 'summary' | 'links' | 'gallery'>>): string[] {
  const pieces = [payload.summary ?? ''];
  const visit = (node: WikiNode) => {
    if (node.type === 'paragraph' || node.type === 'heading') pieces.push(nodeText(node).trim());
    else node.content?.forEach(visit);
  };
  payload.doc.content.forEach(visit);
  for (const relation of payload.links?.relations ?? []) pieces.push(JSON.stringify([relation.kind, relation.id, relation.label ?? '']));
  for (const slot of payload.gallery ?? []) if (slot.kind === 'image') pieces.push(slot.image.path);
  return pieces.filter(Boolean);
}

/** Whether `now` still shows all of `before`, each piece unchanged and in the same order; when in doubt it does not */
export function showsAll(before: readonly string[], now: readonly string[]): boolean {
  let at = 0;
  for (const piece of now) if (at < before.length && piece === before[at]) at++;
  return at === before.length;
}
