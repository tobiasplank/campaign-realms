/**
 * The own documents beside coins and items of a trade (plan
 * 20261221_plan_next_stage/07, phase 3): what the character carries and holds
 * alone can be laid on the table. Loaded with the first trade that may have
 * papers. Without `onChange` it only names those that lie there.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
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

interface TradePapersProps {
  place: SheetPapers;
  /** What lies there already */
  laid: readonly TablePaper[];
  /** Every paper of this side from now on; never called while nothing changes, so what lies there stays */
  onChange?: (papers: PaperDraft[]) => void;
  partner: string;
  dictionary: TranslationDictionary;
}

export default function TradePapers({ place, laid, onChange, partner, dictionary }: TradePapersProps) {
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
  const rest = (own ?? []).filter((document) => !shown.includes(document.id));

  if (failed && onChange) return <Alert tone="info">{t.loadFailed}</Alert>;
  if (table.length === 0 && (!onChange || rest.length === 0)) return null;
  return (
    <section className="space-y-2" aria-label={t.heading}>
      {onChange && <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.heading}</p>}
      {table.length > 0 && (
        <ul className="space-y-1.5">
          {table.map(({ key, id, look, gone, changed, document }) => (
            <PaperLine key={key} look={look} gone={gone} changed={changed} title={titleOf(document)} dictionary={dictionary}>
              {onChange && own && (
                <Button size="sm" variant="ghost" icon="close" onClick={() => choose(shown.filter((entry) => entry !== id))} aria-label={formatMessage(t.removeNamed, { name: nameOf(document, look) })}>
                  {t.remove}
                </Button>
              )}
            </PaperLine>
          ))}
        </ul>
      )}
      {onChange && rest.length > 0 && (
        <ul className="space-y-1.5">
          {rest.map((document) => (
            <PaperLine key={document.id} look={lookOf(document)} title={titleOf(document)} dictionary={dictionary}>
              <Button size="sm" variant="ghost" icon="plus" disabled={shown.length >= PAPERS_MAX} onClick={() => choose([...shown, document.id])} aria-label={formatMessage(t.addNamed, { name: nameOf(document, lookOf(document)) })}>
                {t.add}
              </Button>
            </PaperLine>
          ))}
        </ul>
      )}
      {onChange && (
        <p className="flex items-start gap-1.5 text-2xs text-fg-muted">
          <Icon name="info" className="mt-0.5 shrink-0" />
          {shown.length >= PAPERS_MAX ? formatMessage(t.limit, { count: PAPERS_MAX }) : formatMessage(t.hint, { name: partner })}
        </p>
      )}
    </section>
  );
}
