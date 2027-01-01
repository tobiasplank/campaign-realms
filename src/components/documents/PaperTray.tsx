/**
 * Some of the campaign's documents as small papers in a tray (plan
 * 20261221_plan_next_stage/07, phase 3): what a character carries on its
 * sheet, and what lies in a party's chest. A paper opens right here, a sealed
 * one is broken here too, and whoever holds it can pass it on, take it or
 * burn it; everything else happens on the documents page. In a chest every
 * paper says that it can be read there, and taking it out stands beside.
 * Quests are no documents and never lie here.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import { later } from '../base/Later';
import { SheetLinkProvider } from '../character/SheetLink';
import { MentionProvider, useMentionDirectory } from '../mentions/mentions';
import { useWorldGraph } from '../world/useWorldGraph';
import { LyingDocument } from './DocumentPaper';
import type { PaperPlace } from './SheetPapers';
import { useDocuments, type DocumentsState } from './useDocuments';
import { useHandover } from './useHandover';
import { useSeenDocuments } from './useSeenDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import { campaignPath } from '../../lib/campaign/invites';
import { fetchCampaignRecords } from '../../lib/characters/client';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { documentRows, isWhole, type OpenDocument } from '../../lib/documents';
import { formatMessage } from '../../lib/ui/format';
import styles from '../../styles/documents.late.css?url';
import FormerNote from '../campaign/former/FormerNote';

export { styles };

const DocumentReader = later(() => import('./DocumentReader'));

interface PaperTrayProps extends PaperPlace {
  lang: string;
  dictionary: TranslationDictionary;
  /** Which of the reader's documents lie here */
  choose: (documents: readonly OpenDocument[], state: DocumentsState) => OpenDocument[];
  /** What stands around the tray; not shown while it is empty */
  frame: (heading: { id: string; title: string; link: ReactNode }, tray: ReactNode) => ReactNode;
  id: string;
  /** Read and take stand below each paper: several people hold what lies here */
  shared?: boolean;
}

export default function PaperTray(props: PaperTrayProps) {
  const { campaignId, campaignPublicId, identity, dictionary } = props;
  const [records, setRecords] = useState<CampaignCharacterRecord[] | null>(null);
  useEffect(() => {
    let active = true;
    fetchCampaignRecords(campaignId).then(
      (loaded) => active && setRecords(loaded),
      (err: unknown) => console.error('[documents] Loading the characters failed:', err instanceof Error ? err.name : 'unknown'),
    );
    return () => {
      active = false;
    };
  }, [campaignId]);
  if (!records) return null;
  return (
    <SheetLinkProvider records={records} userId={identity.userId} campaignPublicId={campaignPublicId} dictionary={dictionary}>
      <Papers {...props} records={records} />
    </SheetLinkProvider>
  );
}

const NO_MEMBERS: [] = [];

/** The newest papers lie here, the documents page has them all */
const SHOWN = 6;

function Papers({ campaignId, campaignPublicId, identity, isDm, modules, lang, dictionary, records, choose, frame, id, shared }: PaperTrayProps & { records: CampaignCharacterRecord[] }) {
  const t = dictionary.documents;
  const base = campaignPath(campaignPublicId);
  const codexHref = modules.codex ? `${base}/codex` : null;
  const questsHref = modules.quests ? `${base}/quests` : null;
  const state = useDocuments({ lang, campaignId, identity, dictionary, isDm, records, members: NO_MEMBERS });
  const { documents, keys, names } = state;
  const lying = documents ? choose(documents, state) : [];
  // Names of places and quests are needed only where a paper may mention them
  const { graph } = useWorldGraph(campaignId, lying.length > 0 ? keys : null, identity, lang);
  const mentions = useMentionDirectory({ campaignId, keys, identity, lang, dictionary, records, graph, quests: questsHref !== null && lying.length > 0, codexHref, questsHref, characterNames: keys ? names.characters : undefined });
  const { resolve } = mentions;
  const nameOf = useCallback((ref: string) => resolve(ref)?.name ?? '', [resolve]);
  const [selected, setSelected] = useState<string | null>(null);
  const handover = useHandover({ state, dictionary, lang, isDm, userId: identity.userId, graph, onGone: () => setSelected(null) });
  // The closed paper takes the focus along: it goes back to its small one
  const lastOpen = useRef<string | null>(null);
  useEffect(() => {
    if (!selected && lastOpen.current) window.document.querySelector<HTMLElement>(`[data-document="${lastOpen.current}"] button`)?.focus({ preventScroll: true });
    lastOpen.current = selected;
  }, [selected]);
  const isNew = useSeenDocuments({ campaignId, userId: identity.userId, isDm, documents, selected });
  const current = lying.find((document) => document.id === selected) ?? null;

  if (lying.length === 0) return null;
  const link = (
    <a href={`${base}/documents`} className="realm-details-link">
      {lying.length > SHOWN ? formatMessage(t.showAllCount, { count: lying.length }) : t.showAll}
    </a>
  );
  return (
    <MentionProvider value={mentions}>
      {frame(
        { id, title: t.title, link },
        <div className={`realm-surface realm-docs-tray ${shared ? 'realm-docs-tray--shared' : ''}`}>
          {lying.slice(0, SHOWN).map((document) => {
            const paper = <LyingDocument key={document.id} document={document} nameOf={nameOf} isNew={isNew(document)} dictionary={dictionary} onOpen={() => setSelected(document.id)} />;
            if (!shared) return paper;
            const { main, menu, origin } = handover.actionsOf(document);
            const name = handover.nameOf(document);
            const { seal } = document;
            const sealLine = !seal || !document.payload.seal ? null : isWhole(seal) ? t.seal.whole : seal.brokenBy ? formatMessage(t.seal.brokenBy, { name: state.personName(seal.brokenBy) }) : t.seal.broken;
            return (
              <div key={document.id} className="realm-docs-shared">
                {paper}
                <div className="realm-docs-shared__acts">
                  <Button variant="ghost" size="sm" icon={isWhole(seal) ? 'mail' : 'book-open'} aria-label={formatMessage(isWhole(seal) ? t.chest.lookAt : t.chest.readNamed, { name })} onClick={() => setSelected(document.id)}>
                    {isWhole(seal) ? t.chest.look : t.chest.read}
                  </Button>
                  {main && (
                    // With several characters in the party the paper asks for whom
                    <Button variant="ghost" size="sm" icon={main.icon} disabled={state.busy} aria-label={formatMessage(t.chest.takeNamed, { name })} onClick={menu.length > 0 ? () => setSelected(document.id) : main.onSelect}>
                      {t.pass.take}
                    </Button>
                  )}
                </div>
                {(origin || sealLine) && <p className="text-2xs text-fg-muted">{[origin, sealLine].filter(Boolean).join(' · ')}</p>}
              </div>
            );
          })}
        </div>,
      )}
      {current && (
        <DocumentReader
          document={current}
          dictionary={dictionary}
          isDm={isDm}
          ownCharacterIds={state.ownCharacterIds}
          names={names}
          personName={state.personName}
          busy={state.busy}
          onBreak={() => void state.openSeal(current)}
          former={current && <FormerNote rows={documentRows(current)} isDm={isDm} />}
          onClose={() => setSelected(null)}
          {...handover.actionsOf(current)}
        />
      )}
      {handover.dialog}
    </MentionProvider>
  );
}
