/**
 * Detail of one catalog group: where the content is used, its collections,
 * and every version side by side (the SRD original first, if any).
 * Payloads are decrypted on demand when the group opens.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import { LoadingNote } from '../base/Placeholder';
import { fieldLabel, weightText } from '../content/fieldLabels';
import { fetchSrdTemplate } from '../content/wizard/TemplatePicker';
import CatalogPicture, { CampaignPicture } from './CatalogPicture';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import type { Identity } from '../../lib/crypto/identity';
import { campaignPath } from '../../lib/campaign/invites';
import { isCampaignDm } from '../../lib/rbac';
import ChangedText from './ChangedText';
import { contentEntryPath } from '../../lib/campaignContent/entryAddress';
import { compareFields, entryName, fieldText, wearerCount, type FieldPath, type FieldValue } from '../../lib/campaignContent/diff';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { referenceKind, referenceName, setInCollection, type CatalogGroup, type CatalogIndex } from '../../lib/catalog/model';
import { openCatalogEntry, type CampaignSource, type CatalogCampaign } from '../../lib/catalog/sync';
import { chooseVersion } from '../../lib/catalog/view';
import ReuseDialogs, { ownCopies, type Reuse } from './ReusePanel';
import type { ContentHandle } from '../../lib/campaignContent/client';
import type { EntryPayload } from '../../lib/campaignContent/payload';
import '../../styles/catalog.css';

const HistoryPanel = later(() => import('../content/HistoryPanel'));

interface CatalogDetailProps {
  group: CatalogGroup;
  name: string;
  /** Kind, origin and number of campaigns */
  facts: string;
  /** Stands beside the list and says itself what it is; otherwise the page's title does */
  beside: boolean;
  dictionary: TranslationDictionary;
  locale: string;
  identity: Identity;
  sources: Map<string, CampaignSource>;
  names: Map<string, CatalogCampaign>;
  index: CatalogIndex;
  srd: readonly SrdIndexEntry[];
  campaigns: readonly CatalogCampaign[];
  onChanged: () => void;
  changeIndex: (change: (value: CatalogIndex) => CatalogIndex) => void;
  /** Opens the dialog in which collections are created */
  onCollections: () => void;
}

interface Column {
  key: string;
  heading: string;
  /** Below the name: which version */
  note?: string;
  /** Compared content: name, texts and data, without format version and lineage */
  value: Record<string, unknown> | null;
  /** Campaign versions: what the version history needs */
  opened?: { campaignId: string; payload: EntryPayload; handle: ContentHandle };
}

const comparable = (payload: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId'));

export default function CatalogDetail({ group, name, facts, beside, dictionary, locale, identity, sources, names, index, srd, campaigns, onChanged, changeIndex, onCollections }: CatalogDetailProps) {
  const t = dictionary.catalog;
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [onlyDifferences, setOnlyDifferences] = useState(true);
  const [history, setHistory] = useState<string | null>(null);
  /** Versions side by side; null: the first ones */
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const [reuse, setReuse] = useState<Reuse | null>(null);
  const waiting = useDelayedFlag(columns === null);

  // References read as names; unknown campaign content never shows its id
  const valueText = (value: FieldValue | undefined, path: FieldPath): string => {
    const words = wearerCount(value, path) ?? weightText(value, path, locale);
    if (words !== null) return words;
    const kind = referenceKind(path);
    const nameOf = (item: unknown) => {
      if (typeof item !== 'string') return entryName(item, locale) ?? String(item ?? '');
      const found = referenceName(item, kind, srd, index.entries, locale);
      return found === undefined ? item : (found ?? t.detail.unknownReference);
    };
    if (Array.isArray(value)) return value.map(nameOf).join(', ');
    return typeof value === 'string' ? nameOf(value) : fieldText(value, locale);
  };

  const title = (campaignId: string) => names.get(campaignId)?.title ?? '';

  useEffect(() => {
    let active = true;
    setColumns(null);
    const load = async (): Promise<Column[]> => {
      const members = await Promise.all(
        group.members.map(async (member): Promise<Column> => {
          const source = sources.get(member.campaignId);
          const opened = source ? await openCatalogEntry(source, member.contentId, identity).catch(() => null) : null;
          const entry = opened && 'payload' in opened.value && 'description' in opened.value.payload ? (opened.value.payload as EntryPayload) : null;
          return {
            key: member.contentId,
            heading: title(member.campaignId),
            note: formatMessage(t.detail.revision, { revision: member.revision }),
            value: opened && opened.value.kind !== 'ruleset' ? comparable(opened.value.payload) : null,
            ...(opened && entry ? { opened: { campaignId: member.campaignId, payload: entry, handle: opened.handle } } : {}),
          };
        }),
      );
      if (!group.srd) return members;
      const original = await fetchSrdTemplate(group.srd.kind, group.srd.slug).catch(() => null);
      const srdColumn: Column = {
        key: 'srd',
        heading: t.detail.srdOriginal,
        value: original ? { name: original.name, description: original.description, data: original.data } : null,
      };
      return [srdColumn, ...members];
    };
    void load().then((value) => {
      if (active) setColumns(value);
    });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when a version changes
  }, [group.lineageId, group.members.map((member) => `${member.contentId}@${member.revision}`).join(','), sources, identity]);

  // Version history: DM roles of the campaign, where the version is readable
  const historyOf = (contentId: string) => {
    const column = columns?.find((candidate) => candidate.key === contentId);
    const source = column?.opened ? sources.get(column.opened.campaignId) : undefined;
    return column?.opened && source?.keys && isCampaignDm(source.campaign.role) ? { opened: column.opened, keys: source.keys } : null;
  };
  const past = history === null ? null : historyOf(history);

  const readable = columns?.filter((column) => column.value !== null) ?? [];
  // On phones two versions have room beside each other
  const most = beside ? 3 : 2;
  const chosen = picked ?? readable.slice(0, most).map((column) => column.key);
  const compared = readable.filter((column) => chosen.includes(column.key)).slice(0, most);
  // Differences count as shown: references to copies of the same content read alike
  const rows = (compared.length > 1 ? compareFields(compared.map((column) => column.value)) : []).map((row) => {
    const texts = row.values.map((value) => valueText(value, row.path));
    return { path: row.path, texts, differs: row.differs && new Set(texts).size > 1 };
  });
  const visible = onlyDifferences ? rows.filter((row) => row.differs) : rows;

  const inCollections = index.collections.filter((collection) => collection.lineages.includes(group.lineageId));
  const own = ownCopies(group, sources);
  const readonly = group.members.every((member) => member.readonly);
  const reuses: { id: Reuse; icon: 'copy' | 'swap'; label: string }[] = [
    ...(own.length > 0 ? [{ id: 'copy' as const, icon: 'copy' as const, label: t.reuse.copyHeading }] : []),
    ...(own.length > 1 ? [{ id: 'transfer' as const, icon: 'swap' as const, label: t.reuse.transferHeading }] : []),
  ];

  return (
    <div className="space-y-8">
      {beside && (
        <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <CatalogPicture group={group} large />
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <h2 className="break-words font-serif text-3xl font-medium leading-tight text-heading">{name}</h2>
            <p className="text-sm text-fg">{facts}</p>
            {inCollections.length > 0 && (
              <p className="text-sm text-fg-secondary">
                {formatMessage(t.detail.inCollections, { collections: new Intl.ListFormat(locale, { type: 'conjunction' }).format(inCollections.map((collection) => formatMessage(t.reuse.quoted, { name: collection.name }))) })}
              </p>
            )}
            {group.differs && <p className="text-sm font-bold text-gold">{group.srd ? t.detail.differsFromSrd : t.detail.differs}</p>}
            {reuses.length > 0 && (
              <div className="-ml-3 flex flex-wrap gap-x-6">
                {reuses.map(({ id, icon, label }) => (
                  <Button key={id} variant="ghost" icon={icon} aria-haspopup="dialog" onClick={() => setReuse(id)}>
                    {label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </header>
      )}
      {readonly && (
        <Alert tone="info" title={t.readonlyTitle}>
          {t.readonlyHint}
        </Alert>
      )}

      <section className="space-y-3">
        <h3 className="realm-catalog__heading">{t.detail.versions}</h3>
        <ul className="realm-surface realm-list-rule px-4">
          {group.members.map((member) => {
            const campaign = sources.get(member.campaignId)?.campaign ?? names.get(member.campaignId);
            const dm = campaign && isCampaignDm(campaign.role);
            return (
              <li key={member.contentId} className="flex flex-wrap items-center gap-x-4 py-3">
                <CampaignPicture picture={campaign?.picture} />
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-bold text-fg">{title(member.campaignId)}</span>
                  <span className="block text-xs text-fg-secondary">{formatMessage(t.detail.revision, { revision: member.revision })}</span>
                  {!readonly && member.readonly && <span className="block text-xs font-bold text-gold">{t.readonlyTag}</span>}
                </span>
                {campaign && (
                  <a
                    href={dm ? contentEntryPath(campaign.publicId, member.contentId) : campaignPath(campaign.publicId)}
                    className="realm-btn realm-btn--ghost shrink-0"
                    aria-label={`${title(member.campaignId)}: ${dm ? t.detail.openContent : t.detail.openCampaign}`}
                  >
                    {t.detail.open}
                  </a>
                )}
                {historyOf(member.contentId) && (
                  <Button variant="ghost" icon="history" className="realm-catalog__history" aria-haspopup="dialog" onClick={() => setHistory(member.contentId)}>
                    {dictionary.contentHistory.open}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3">
        <h3 className="realm-catalog__heading">{t.detail.compare}</h3>
        {columns === null ? (
          waiting && <LoadingNote>{t.detail.loading}</LoadingNote>
        ) : (
          <>
            {readable.length < columns.length && <Alert tone="warning">{t.detail.unavailable}</Alert>}
            {readable.length < 2 ? (
              <p className="text-sm text-fg">{t.detail.single}</p>
            ) : (
              <>
                {readable.length > most && (
                  <fieldset className="space-y-2">
                    <legend className="realm-field-label">{most === 2 ? t.detail.comparePick.two : t.detail.comparePick.three}</legend>
                    <div className="realm-surface realm-list-rule px-4">
                      {readable.map((column) => (
                        <div key={column.key} className="flex items-center py-2">
                          <Checkbox label={column.heading} description={column.note} checked={chosen.includes(column.key)} onChange={() => setPicked(chooseVersion(chosen, column.key, most))} />
                        </div>
                      ))}
                    </div>
                  </fieldset>
                )}
                {compared.length > 1 && (
                  <>
                    <div className="realm-surface px-4 py-3">
                      <Checkbox checked={onlyDifferences} onChange={setOnlyDifferences} label={t.detail.onlyDifferences} />
                    </div>
                    {visible.length === 0 ? (
                      <p className="text-sm text-fg">{t.detail.noDifferences}</p>
                    ) : (
                      <div role="table" aria-label={t.detail.compare} className="realm-surface realm-catalog__compare" style={{ '--realm-columns': compared.length } as CSSProperties}>
                        <div role="row">
                          {compared.map((column) => (
                            <div key={column.key} role="columnheader" className="font-bold text-fg">
                              {column.heading}
                              {column.note && <span className="block text-xs font-normal text-fg-secondary">{column.note}</span>}
                            </div>
                          ))}
                        </div>
                        {visible.map((row) => (
                          <div key={row.path.join('/')} role="row">
                            <div role="rowheader" className="text-xs text-fg-secondary">
                              {fieldLabel(row.path, dictionary)}
                            </div>
                            {row.texts.map((text, position) => (
                              <div key={compared[position].key} role="cell" className="whitespace-pre-line text-sm text-fg">
                                <ChangedText text={text} against={row.texts[position === 0 ? 1 : 0]} empty={dictionary.contentHistory.emptyValue} alike={position === 0 ? undefined : dictionary.contentHistory.onlyFormatting} />
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="realm-catalog__heading">{t.detail.collections}</h3>
        {index.collections.length === 0 ? (
          <>
            <p className="text-sm text-fg-secondary">{t.detail.noCollections}</p>
            <Button variant="ghost" icon="folder" className="-ml-3" aria-haspopup="dialog" onClick={onCollections}>
              {t.collections.create}
            </Button>
          </>
        ) : (
          <div className="realm-surface realm-list-rule px-4">
            {index.collections.map((collection) => (
              <div key={collection.id} className="flex items-center py-2">
                <Checkbox
                  label={collection.name}
                  checked={collection.lineages.includes(group.lineageId)}
                  onChange={(checked) => changeIndex((value) => setInCollection(value, collection.id, group.lineageId, checked))}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {!beside && reuses.length > 0 && (
        <div className="realm-surface realm-list-rule px-4">
          {reuses.map(({ id, icon, label }) => (
            <button key={id} type="button" className="realm-catalog__action" aria-haspopup="dialog" onClick={() => setReuse(id)}>
              <Icon name={icon} className="shrink-0 text-xl text-fg-secondary" />
              <span className="min-w-0 flex-1">{label}</span>
              <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
            </button>
          ))}
        </div>
      )}
      <ReuseDialogs open={reuse} onClose={() => setReuse(null)} {...{ name, locale, group, own, dictionary, identity, campaigns, sources, title, valueText, onChanged }} />
      {past && (
        <HistoryPanel
          campaignId={past.opened.campaignId}
          name={name}
          handle={past.opened.handle}
          current={past.opened.payload}
          keys={past.keys}
          identity={identity}
          dictionary={dictionary}
          locale={locale}
          onRestored={onChanged}
          onClose={() => setHistory(null)}
        />
      )}
    </div>
  );
}
