/**
 * The documents of a campaign for DM roles (plan
 * 20261221_plan_next_stage/07, phase 2): folders beside the list (a choice
 * above it on phones), what players wrote, templates, and per document who
 * holds it and whether its seal is whole.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import ConfirmBar from '../base/ConfirmBar';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import { KIND_ICONS } from './DocumentPaper';
import type { PaperEnding } from './useHandover';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/play.css';
import '../../i18n/parts/documents';
import type { OpenDocument } from '../../lib/documents';
import { isWhole } from '../../lib/documents';
import type { DocumentKind } from '../../lib/documents/document';
import { BUILT_IN_IDS, BUILT_IN_TEMPLATES, builtInDraft, type DocumentDraft } from '../../lib/documents/draft';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';

interface MainAction {
  label: string;
  icon: IconName;
  onSelect: () => void;
}

interface DocumentListProps {
  documents: readonly OpenDocument[];
  dictionary: TranslationDictionary;
  lang: string;
  /** Null when the members could not be loaded: then nobody's papers are sorted by who wrote them */
  dmIds: readonly string[] | null;
  folders: readonly string[];
  query: string;
  onQuery: (query: string) => void;
  matches: (document: OpenDocument) => boolean;
  holdersOf: (document: OpenDocument) => string[];
  personName: (userId: string) => string;
  mainOf: (document: OpenDocument) => MainAction | undefined;
  menuOf: (document: OpenDocument) => ActionMenuItem[];
  endingOf: (document: OpenDocument) => PaperEnding | undefined;
  /** What a member did with it last; null when a Dungeon Master handed it out */
  stepText: (document: OpenDocument) => string | null;
  /** A player gave it to an NPC and no Dungeon Master has opened it on this device */
  isNew: (document: OpenDocument) => boolean;
  create: ReactNode;
  busy: boolean;
  onOpen: (id: string) => void;
  onNewFolder: () => void;
  onBuiltIn: (draft: DocumentDraft) => void;
}

/** `f:<name>` for a folder of the campaign */
type Place = 'all' | 'players' | 'templates' | `f:${string}`;

export default function DocumentList(props: DocumentListProps) {
  const { documents, dictionary, dmIds, folders, matches, lang } = props;
  const t = dictionary.documents;
  const [chosen, setPlace] = useState<Place>('all');
  const [filter, setFilter] = useState<'all' | 'given' | 'kept'>('all');
  // Its last document may have left the folder
  const place = chosen.startsWith('f:') && !folders.includes(chosen.slice(2)) ? 'all' : chosen;

  const templates = documents.filter((document) => document.secret?.payload.template);
  const papers = documents.filter((document) => !document.secret?.payload.template);
  const byPlayer = (document: OpenDocument) => dmIds !== null && document.record.creatorId !== null && !dmIds.includes(document.record.creatorId);
  const inPlace = (where: Place) => (where === 'templates' ? templates : where === 'players' ? papers.filter(byPlayer) : where === 'all' ? papers : papers.filter((document) => document.secret?.payload.folder === where.slice(2)));

  const places: { id: Place; label: string; icon: IconName; count: number }[] = [
    { id: 'all', label: t.allDocuments, icon: 'layers', count: papers.length },
    ...folders.map((name) => ({ id: `f:${name}` as const, label: name, icon: 'folder' as const, count: inPlace(`f:${name}`).length })),
    ...(dmIds ? [{ id: 'players' as const, label: t.byPlayers, icon: 'user' as const, count: inPlace('players').length }] : []),
    { id: 'templates', label: t.templates, icon: 'star', count: templates.length + BUILT_IN_IDS.length },
  ];
  const isGiven = (document: OpenDocument) => document.record.visibility === 'selected';
  const shown = inPlace(place).filter((document) => matches(document) && (place === 'templates' || filter === 'all' || isGiven(document) === (filter === 'given')))
    // What waits for an answer lies on top
    .sort((a, b) => Number(props.isNew(b)) - Number(props.isNew(a)));
  const builtIn =
    place === 'templates'
      ? BUILT_IN_IDS.map((id) => ({ id, name: t.builtIn[id].name, kind: BUILT_IN_TEMPLATES[id].kind as DocumentKind }))
          .filter((entry) => `${entry.name} ${t.kinds[entry.kind]}`.toLowerCase().includes(props.query.trim().toLowerCase()))
          .sort((a, b) => compareLabels(a.name, b.name, lang))
      : [];

  return (
    <div className="space-y-5">
      <div className="flex justify-end">{props.create}</div>
      <div className="realm-docs-shelf grid gap-6">
        <div className="realm-docs-folders-small space-y-2">
          <SelectField label={t.folder} value={place} onChange={setPlace} options={places.map((entry) => ({ value: entry.id, label: `${entry.label} (${entry.count})` }))} />
          <Button variant="ghost" size="sm" icon="plus" onClick={props.onNewFolder}>
            {t.newFolder}
          </Button>
        </div>
        <nav className="realm-docs-folders space-y-1" aria-label={t.folders}>
          {places.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-current={entry.id === place || undefined}
              onClick={() => setPlace(entry.id)}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-hover ${entry.id === place ? 'bg-surface-hover font-semibold text-fg' : 'text-fg-secondary'}`}
            >
              <Icon name={entry.icon} className="shrink-0 text-accent" />
              <span className="min-w-0 wrap-anywhere">{entry.label}</span>
              <span className="ml-auto text-xs font-normal text-fg-muted">{entry.count}</span>
            </button>
          ))}
          <Button variant="ghost" size="sm" icon="plus" onClick={props.onNewFolder}>
            {t.newFolder}
          </Button>
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchField label={t.searchAll} hideLabel value={props.query} onChange={props.onQuery} placeholder={t.searchAll} clearLabel={t.clearSearch} className="min-w-48 flex-1" />
            {place !== 'templates' && (
              <div className="realm-chip-row" role="group" aria-label={t.filterLabel}>
                {(['all', 'given', 'kept'] as const).map((value) => (
                  <button key={value} type="button" className="realm-filter-chip" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                    {t.filters[value]}
                  </button>
                ))}
              </div>
            )}
          </div>
          {shown.length === 0 && builtIn.length === 0 && <p className="text-sm text-fg-muted">{t.noMatches}</p>}
          <ul className="space-y-2">
            {shown.map((document) => (
              <Row key={document.id} document={document} {...props} byPlayer={byPlayer(document)} />
            ))}
            {builtIn.map((entry) => (
              <li key={entry.id} className="realm-surface flex flex-wrap items-center gap-3 rounded-lg border border-line-subtle p-3">
                <KindIcon kind={entry.kind} />
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block font-medium text-heading">{entry.name}</span>
                  <span className="block text-xs text-fg-secondary">{t.kinds[entry.kind]}</span>
                </span>
                <Button variant="secondary" size="sm" icon="star" className="ml-auto" onClick={() => props.onBuiltIn(builtInDraft(entry.id, t.builtIn[entry.id]))}>
                  {t.actions.useTemplate}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

const KindIcon = ({ kind }: { kind: DocumentKind }) => (
  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-line-subtle bg-surface-sunken text-accent">
    <Icon name={KIND_ICONS[kind]} />
  </span>
);

function Row({ document, dictionary, holdersOf, personName, mainOf, menuOf, endingOf, stepText, isNew, busy, onOpen, byPlayer }: DocumentListProps & { document: OpenDocument; byPlayer: boolean }) {
  const t = dictionary.documents;
  const [asking, setAsking] = useState(false);
  const { payload, inside, seal, record } = document;
  const text = inside.state === 'open' ? inside.row.payload : null;
  const name = text?.title ?? (payload.cover || t.kinds[payload.kind]);
  const isTemplate = Boolean(document.secret?.payload.template);
  const holders = isTemplate ? [] : holdersOf(document);
  const burnt = document.place?.payload.step === 'burnt';
  const last = stepText(document);
  const about = [t.kinds[payload.kind], text && text.pages.length > 1 && formatMessage(t.pages, { count: text.pages.length }), !isTemplate && (holders.join(', ') || (burnt ? t.state.burnt : t.state.nobody))].filter(Boolean).join(' · ');
  const state = [
    inside.state !== 'open' && t.unreadable,
    byPlayer && record.creatorId && formatMessage(t.state.player, { name: personName(record.creatorId) }),
    !isTemplate && !burnt && record.visibility === 'gm' && t.state.dmOnly,
    seal && payload.seal && (isWhole(seal) ? t.seal.whole : seal.brokenBy ? formatMessage(t.seal.brokenBy, { name: personName(seal.brokenBy) }) : t.seal.broken),
    inside.state === 'open' && inside.fragments.length > 0 && t.state.passages,
  ]
    .filter(Boolean)
    .join(' · ');
  const main = mainOf(document);
  const ending = endingOf(document);
  const items: ActionMenuItem[] = [...menuOf(document), ...(ending ? [{ id: ending.id, label: ending.label, icon: ending.icon, tone: 'danger' as const, separated: true, onSelect: () => setAsking(true) }] : [])];
  return (
    <li data-document={document.id} className="realm-surface rounded-lg border border-line-subtle p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="realm-docs-open group flex min-w-0 items-center gap-3 text-left" onClick={() => onOpen(document.id)}>
          <KindIcon kind={payload.kind} />
          <span className="min-w-0">
            <span className="block font-medium wrap-anywhere text-heading group-hover:text-accent">
              {name}
              {isNew(document) && (
                <>
                  {' '}
                  <Tag variant="gold">{t.isNew}</Tag>
                </>
              )}
            </span>
            <span className="block text-xs text-fg-secondary">{about}</span>
            {last && <span className="block text-2xs text-fg-muted">{last}</span>}
            {state && <span className="block text-2xs text-fg-muted">{state}</span>}
          </span>
        </button>
        <span className="ml-auto flex items-center gap-2">
          {main && (
            <Button variant="secondary" size="sm" icon={main.icon} disabled={busy} onClick={main.onSelect}>
              {main.label}
            </Button>
          )}
          {items.length > 0 && <ActionMenu label={formatMessage(t.actions.more, { name })} items={items} disabled={busy} />}
        </span>
      </div>
      {asking && ending && (
        <div className="mt-3">
          <ConfirmBar confirm={{ key: document.id, text: ending.question, label: ending.label, run: ending.run }} cancel={t.giveDialog.cancel} onClose={() => setAsking(false)} />
        </div>
      )}
    </li>
  );
}
