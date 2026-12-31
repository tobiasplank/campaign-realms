/**
 * The own documents beside coins and items of a trade (plan
 * 20261221_plan_next_stage/07, phase 3): what the character carries and holds
 * alone can be laid on the table. Loaded with the first trade that may have
 * papers. Without `onChange` it only names those that lie there.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import type { SheetPapers } from '../../documents/SheetPapers';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/documents';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { sameLook, type PaperLook } from '../../../lib/campaign/paperLook';
import type { PaperDraft, TablePaper } from '../../../lib/campaign/tradePapers';
import { PAPERS_MAX } from '../../../lib/campaign/tradePaperWire';
import { loadDocuments, type OpenDocument } from '../../../lib/documents';
import { lookOf, tradable } from '../../../lib/documents/view';
import { formatMessage } from '../../../lib/ui/format';
import { fetchWikiRecipients } from '../../../lib/wiki/store';
import PaperLine from './PaperLine';

export interface TradePapersProps {
  place: SheetPapers;
  /** What lies there already */
  laid: readonly TablePaper[];
  /** Every paper of this side from now on; never called while nothing changes, so what lies there stays */
  onChange?: (papers: PaperDraft[]) => void;
  partner: string;
  /** Looks for papers by name */
  query?: string;
  dictionary: TranslationDictionary;
}

export default function TradePapers({ place, laid, onChange, partner, query = '', dictionary }: TradePapersProps) {
  const t = dictionary.documents.trade;
  const { campaignId, identity, characterId } = place;
  const [own, setOwn] = useState<OpenDocument[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [documents, recipients] = await Promise.all([loadDocuments(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
      return tradable(documents, characterId, recipients, identity.userId);
    })().then(
      (documents) => active && setOwn(documents),
      (err: unknown) => {
        console.error('[trades] Loading the documents failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [campaignId, identity, characterId]);

  const byId = useMemo(() => new Map((own ?? []).map((document) => [document.id, document])), [own]);
  const shown = chosen ?? laid.flatMap((paper) => paper.documentId ?? []);
  const titleOf = (document: OpenDocument | undefined) => (document?.inside.state === 'open' ? document.inside.row.payload.title : undefined);
  // An unbroken seal hides the title from its holder, too: what stands outside tells the papers apart
  const nameOf = (document: OpenDocument | undefined, look: PaperLook | null) => titleOf(document) || look?.cover.trim() || (look ? dictionary.documents.kinds[look.kind] : t.one);
  const draftOf = (document: OpenDocument): PaperDraft => ({ documentId: document.id, textId: document.payload.textId, look: lookOf(document) });
  const lines = (chosen ? [] : laid).map((paper) => {
    const document = byId.get(paper.documentId ?? '');
    // As the other side sees it, also after the holder broke its seal
    const changed = Boolean(document && paper.look && !sameLook(paper.look, lookOf(document)));
    return { key: paper.id, id: paper.documentId, look: paper.look, gone: paper.gone, changed, document };
  });
  const table = chosen ? chosen.flatMap((id) => (byId.has(id) ? [{ key: id, id, look: lookOf(byId.get(id)!), gone: false, changed: false, document: byId.get(id) }] : [])) : lines;

  const choose = (ids: string[]) => {
    const known = ids.filter((id) => byId.has(id));
    setChosen(known);
    onChange?.(known.map((id) => draftOf(byId.get(id)!)));
  };
  const needle = query.trim().toLocaleLowerCase();
  const matches = (name: string) => !needle || name.toLocaleLowerCase().includes(needle);
  const rest = onChange ? (own ?? []).filter((document) => !shown.includes(document.id) && matches(nameOf(document, lookOf(document)))) : [];
  const full = shown.length >= PAPERS_MAX;

  if (failed && onChange) return <Alert tone="info">{t.loadFailed}</Alert>;
  if (table.length + rest.length === 0) return onChange && own && !needle ? <p className="text-sm text-fg-secondary">{t.none}</p> : null;
  return (
    <section className="space-y-2" aria-label={t.heading}>
      <ul className="realm-surface realm-list-rule">
        {table.map(({ key, id, look, gone, changed, document }) => (
          <PaperLine key={key} look={look} gone={gone} changed={changed} title={titleOf(document)} dictionary={dictionary}>
            {onChange && own && (
              <Button size="sm" variant="ghost" onClick={() => choose(shown.filter((entry) => entry !== id))} aria-label={formatMessage(t.removeNamed, { name: nameOf(document, look) })}>
                {t.remove}
              </Button>
            )}
          </PaperLine>
        ))}
        {rest.map((document) => (
          <PaperLine key={document.id} look={lookOf(document)} title={titleOf(document)} dictionary={dictionary}>
            <Button size="sm" variant="secondary" icon="plus" disabled={full} onClick={() => choose([...shown, document.id])} aria-label={formatMessage(t.addNamed, { name: nameOf(document, lookOf(document)) })} />
          </PaperLine>
        ))}
      </ul>
      {onChange && <p className="text-xs text-fg-secondary">{full ? formatMessage(t.limit, { count: PAPERS_MAX }) : formatMessage(t.hint, { name: partner })}</p>}
    </section>
  );
}
