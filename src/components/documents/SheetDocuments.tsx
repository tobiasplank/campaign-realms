/**
 * The documents a character carries, on the inventory tab of its sheet (plan
 * 20261221_plan_next_stage/07, phase 3). Players see the papers they hold, DM
 * roles those of the character's player. A paper opens right here, a sealed
 * one is broken here too; everything else happens on the documents page.
 * Quests are no documents and never stand here.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { later } from '../base/Later';
import { SheetLinkProvider } from '../character/SheetLink';
import { MentionProvider, useMentionDirectory } from '../mentions/mentions';
import { useWorldGraph } from '../world/useWorldGraph';
import { LyingDocument } from './DocumentPaper';
import type { SheetPapers } from './SheetPapers';
import { useDocuments } from './useDocuments';
import { useSeenDocuments } from './useSeenDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import { campaignPath } from '../../lib/campaign/invites';
import { fetchCampaignRecords } from '../../lib/characters/client';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { carriedDocuments } from '../../lib/documents/view';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/sheet.css';
import styles from '../../styles/documents.late.css?url';

export { styles };

const DocumentReader = later(() => import('./DocumentReader'));

interface SheetDocumentsProps extends SheetPapers {
  lang: string;
  dictionary: TranslationDictionary;
}

export default function SheetDocuments(props: SheetDocumentsProps) {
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
      <Carried {...props} records={records} />
    </SheetLinkProvider>
  );
}

const NO_MEMBERS: [] = [];

/** The newest papers lie on the sheet, the documents page has them all */
const SHOWN = 6;

function Carried({ campaignId, campaignPublicId, characterId, identity, isDm, modules, lang, dictionary, records }: SheetDocumentsProps & { records: CampaignCharacterRecord[] }) {
  const t = dictionary.documents;
  const base = campaignPath(campaignPublicId);
  const codexHref = modules.codex ? `${base}/codex` : null;
  const questsHref = modules.quests ? `${base}/quests` : null;
  const state = useDocuments({ lang, campaignId, identity, dictionary, isDm, records, members: NO_MEMBERS });
  const { documents, keys, names } = state;
  const carried = documents ? carriedDocuments(documents, characterId, isDm ? state.recipients : 'reader') : [];
  // Names of places and quests are needed only where a paper may mention them
  const { graph } = useWorldGraph(campaignId, carried.length > 0 ? keys : null, identity, lang);
  const mentions = useMentionDirectory({ campaignId, keys, identity, lang, dictionary, records, graph, quests: questsHref !== null && carried.length > 0, codexHref, questsHref, characterNames: keys ? names.characters : undefined });
  const { resolve } = mentions;
  const nameOf = useCallback((ref: string) => resolve(ref)?.name ?? '', [resolve]);
  const [selected, setSelected] = useState<string | null>(null);
  // The closed paper takes the focus along: it goes back to its small one
  const lastOpen = useRef<string | null>(null);
  useEffect(() => {
    if (!selected && lastOpen.current) window.document.querySelector<HTMLElement>(`[data-document="${lastOpen.current}"] button`)?.focus({ preventScroll: true });
    lastOpen.current = selected;
  }, [selected]);
  const isNew = useSeenDocuments({ campaignId, userId: identity.userId, isDm, documents, selected });
  const current = carried.find((document) => document.id === selected) ?? null;

  if (carried.length === 0) return null;
  return (
    <MentionProvider value={mentions}>
      <section className="realm-frame realm-frame--standard realm-surface realm-inventory-card" data-drawing="3" aria-labelledby="sheet-documents">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 id="sheet-documents" className="font-serif text-lg font-bold text-heading">
            {t.title}
          </h3>
          <a href={`${base}/documents`} className="realm-details-link">
            {carried.length > SHOWN ? formatMessage(t.showAllCount, { count: carried.length }) : t.showAll}
          </a>
        </div>
        <div className="realm-docs-tray">
          {carried.slice(0, SHOWN).map((document) => (
            <LyingDocument key={document.id} document={document} nameOf={nameOf} isNew={isNew(document)} dictionary={dictionary} onOpen={() => setSelected(document.id)} />
          ))}
        </div>
      </section>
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
          onClose={() => setSelected(null)}
          menu={[]}
        />
      )}
    </MentionProvider>
  );
}
