/**
 * "Present" (plan 07b): a quest, a document or a picture of the albums, with
 * search and a preview of what everyone will see. Nothing is made anew here;
 * new pictures are uploaded in the albums. On phones the preview takes the
 * place of the list.
 */
import { useId, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import { albumOf, NO_ALBUMS, sorted } from '../../lib/presentation/albums';
import { pagesIn, pieceOn } from '../../lib/presentation/sheet';
import { pieceOf } from '../../lib/presentation/piece';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { useWide } from '../../lib/ui/useWide';
import type { PaperAreas } from './loadPapers';
import PageButtons from './PageButtons';
import RowPicture from './RowPicture';
import { nameOfRow, paperRow, pictureRow, type TableRow } from './rows';
import StageView from './StageView';
import type { TableActions } from './useActions';
import type { Papers } from './usePapers';
import type { LoadedTable } from './useTable';
import styles from '../../styles/present.late.css?url';

export { styles };

type Tab = 'quest' | 'document' | 'album';
/** Pictures without an album, as a choice of the list */
const LOOSE = 'loose';
/** Rows drawn at once; the search finds the others */
const ROWS = 60;

interface Props {
  lang: Locale;
  table: LoadedTable;
  papers: Papers;
  areas: PaperAreas;
  actions: TableActions;
  picturesHref: string;
  onShow: (row: TableRow, page: number) => void;
  onClose: () => void;
}

const matches = (words: string, query: string) => query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => words.includes(word));

export default function PresentDialog({ lang, table, papers, areas, actions, picturesHref, onShow, onClose }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const id = useId();
  const wide = useWide('60rem');
  const tabs: { id: Tab; label: string }[] = [...(areas.quests ? [{ id: 'quest' as const, label: t.present.quests }] : []), ...(areas.documents ? [{ id: 'document' as const, label: t.present.documents }] : []), { id: 'album', label: t.present.albums }];
  const [tab, setTab] = useState<Tab>(tabs[0]?.id ?? 'album');
  const [query, setQuery] = useState('');
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const { pictures, albums: stored } = table;
  const shelves = useMemo(() => sorted(stored ?? NO_ALBUMS, pictures), [stored, pictures]);
  const options = [...shelves.albums.filter((entry) => entry.pictures.length > 0).map(({ album }) => ({ value: album.id, label: album.name })), ...(shelves.loose.length > 0 ? [{ value: LOOSE, label: t.gallery.loose }] : [])];
  const [shelf, setShelf] = useState(options[0]?.value ?? LOOSE);
  const waiting = useDelayedFlag(tab !== 'album' && papers.list === null && !papers.failed);

  const rows = useMemo((): TableRow[] => {
    if (tab !== 'album') return (papers.list ?? []).filter((paper) => paper.source === tab && matches(paper.words, query)).map(paperRow);
    // A search looks into every album
    const found = query.trim()
      ? pictures.filter(({ id: pictureId, payload }) => matches([payload.name, payload.line, stored && albumOf(stored, pictureId)?.name].filter(Boolean).join(' ').toLowerCase(), query))
      : (shelves.albums.find(({ album }) => album.id === shelf)?.pictures ?? shelves.loose);
    return found.map(pictureRow);
  }, [tab, papers.list, query, pictures, stored, shelves, shelf]);
  const chosen = useMemo((): TableRow | null => {
    const paper = papers.list?.find((entry) => entry.id === chosenId);
    const picture = pictures.find((entry) => entry.id === chosenId);
    return paper ? paperRow(paper) : picture ? pictureRow(picture) : null;
  }, [papers.list, pictures, chosenId]);

  const choose = (next: string | null) => {
    setChosenId(next);
    setPage(0);
  };
  const busy = actions.busy !== null;
  const queued = chosen !== null && table.queue.items.includes(chosen.id);
  const piece = useMemo(() => chosen && (chosen.paper ? pieceOn(chosen.paper.sheet, page, new Date(0)) : pieceOf(chosen.id, chosen.picture.payload, new Date(0))), [chosen, page]);
  const area = tab === 'quest' ? t.present.noQuests : tab === 'document' ? t.present.noDocuments : t.present.noPictures;

  const list = (
    <div className="realm-present__list">
      {tabs.length > 1 && (
        <Tabs
          idPrefix={id}
          label={t.present.what}
          value={tab}
          onChange={(next) => {
            setTab(next);
            choose(null);
          }}
          tabs={tabs}
        />
      )}
      <div {...(tabs.length > 1 ? tabPanelProps(id, tab, true) : {})} className="space-y-3">
        <SearchField label={tab === 'quest' ? t.present.searchQuests : tab === 'document' ? t.present.searchDocuments : t.gallery.search} hideLabel placeholder={tab === 'quest' ? t.present.searchQuests : tab === 'document' ? t.present.searchDocuments : t.gallery.search} clearLabel={t.gallery.clearSearch} value={query} onChange={setQuery} />
        {tab === 'album' && !query.trim() && options.length > 1 && <SelectField label={t.album.label} hideLabel value={shelf} options={options} onChange={setShelf} />}
        {tab !== 'album' && papers.failed ? (
          <Alert
            tone="danger"
            action={
              <Button variant="ghost" size="sm" onClick={() => void papers.reload()}>
                {t.present.again}
              </Button>
            }
          >
            {t.present.loadFailed}
          </Alert>
        ) : tab !== 'album' && papers.list === null ? (
          <p className="flex min-h-6 items-center gap-2 text-sm text-fg-secondary" role="status">
            {waiting && (
              <>
                <Icon name="loader" className="animate-spin text-accent" />
                {t.loading}
              </>
            )}
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-fg-secondary">{query.trim() ? t.present.nothingFound : area}</p>
        ) : (
          <ul className="realm-surface realm-list-rule realm-picture-rows realm-present__rows">
            {rows.slice(0, ROWS).map((row) => (
              <PictureRow key={row.id} id={row.id} picture={<RowPicture row={row} />} name={nameOfRow(row, t)} detail={row.paper?.detail ?? (row.picture?.payload.once ? t.gallery.once : undefined)} current={wide && row.id === chosenId} onOpen={() => choose(row.id)} />
            ))}
          </ul>
        )}
        {rows.length > ROWS && <p className="text-xs text-fg-secondary">{t.present.more}</p>}
        {tab === 'album' && (
          <a className="realm-btn realm-btn--ghost realm-btn--sm" href={picturesHref}>
            <Icon name="upload" />
            {t.present.upload}
          </a>
        )}
      </div>
    </div>
  );
  const view = chosen && piece && (
    <div className="realm-present__view">
      {!wide && (
        <Button variant="ghost" size="sm" icon="arrow-left" className="justify-self-start" onClick={() => choose(null)}>
          {t.present.back}
        </Button>
      )}
      {chosen.paper && !chosen.paper.open && <Alert tone="info">{t.present.notOpenHint}</Alert>}
      <StageView piece={piece} lang={lang} />
      {chosen.paper && <PageButtons page={page} count={pagesIn(chosen.paper.sheet)} t={t} onTurn={setPage} />}
    </div>
  );
  return (
    <Dialog
      open
      size="wide"
      title={t.present.title}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        chosen && (
          <>
            <Button variant="ghost" icon={queued ? 'check' : 'plus'} busy={actions.busy === chosen.id} disabled={busy || queued} onClick={() => void actions.enqueue([chosen])}>
              {queued ? t.queued : t.enqueue}
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => onShow(chosen, page)}>
              {t.present.now}
            </Button>
          </>
        )
      }
    >
      <div className="realm-present">
        {(wide || !view) && list}
        {view || (wide && <p className="self-center text-center text-sm text-fg-secondary">{t.present.choose}</p>)}
      </div>
    </Dialog>
  );
}
