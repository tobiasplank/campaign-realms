/**
 * Detail of one catalog group: where the content is used, its collections,
 * and every version side by side (the SRD original first, if any).
 * Payloads are decrypted on demand when the group opens.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon, { type IconName } from '../base/Icon';
import { later } from '../base/Later';
import PictureRow from '../base/PictureRow';
import { PlaceholderRows } from '../base/Placeholder';
import { fieldLabel } from '../content/fieldLabels';
import { fetchSrdTemplate } from '../content/wizard/TemplatePicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import { campaignPath } from '../../lib/campaign/invites';
import { isCampaignDm } from '../../lib/rbac';
import { compareFields, entryName, fieldText, wearerCount, type FieldPath, type FieldValue } from '../../lib/campaignContent/diff';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { referenceKind, referenceName, setInCollection, type CatalogGroup, type CatalogIndex } from '../../lib/catalog/model';
import { openCatalogEntry, type CampaignSource, type CatalogCampaign } from '../../lib/catalog/sync';
import type { ContentHandle } from '../../lib/campaignContent/client';
import type { EntryPayload } from '../../lib/campaignContent/payload';
import '../../styles/library.css';

const HistoryPanel = later(() => import('../content/HistoryPanel'));
const CopyDialog = later(() => import('./CopyDialog'));
const TransferDialog = later(() => import('./TransferDialog'));

interface CatalogDetailProps {
  group: CatalogGroup;
  /** The entry's name */
  name: string;
  dictionary: TranslationDictionary;
  locale: string;
  identity: Identity;
  sources: Map<string, CampaignSource>;
  campaignTitles: Map<string, string>;
  index: CatalogIndex;
  srd: readonly SrdIndexEntry[];
  campaigns: readonly CatalogCampaign[];
  onChanged: () => void;
  changeIndex: (change: (value: CatalogIndex) => CatalogIndex) => void;
}

interface Column {
  key: string;
  heading: string;
  /** Compared content: name, texts and data, without format version and lineage */
  value: Record<string, unknown> | null;
  /** Campaign versions: what the version history needs */
  opened?: { campaignId: string; payload: EntryPayload; handle: ContentHandle };
}

const comparable = (payload: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId'));

export default function CatalogDetail({ group, name, dictionary, locale, identity, sources, campaignTitles, index, srd, campaigns, onChanged, changeIndex }: CatalogDetailProps) {
  const t = dictionary.catalog;
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [onlyDifferences, setOnlyDifferences] = useState(true);
  const [window, setWindow] = useState<'copy' | 'transfer' | null>(null);
  const [history, setHistory] = useState<string | null>(null);

  // References read as names; unknown campaign content never shows its id
  const valueText = (value: FieldValue | undefined, path: FieldPath): string => {
    const count = wearerCount(value, path);
    if (count !== null) return count;
    const kind = referenceKind(path);
    const read = (item: unknown) => {
      if (typeof item !== 'string') return entryName(item, locale) ?? String(item ?? '');
      const found = referenceName(item, kind, srd, index.entries, locale);
      return found === undefined ? item : (found ?? t.detail.unknownReference);
    };
    if (Array.isArray(value)) return value.map(read).join(', ');
    return typeof value === 'string' ? read(value) : fieldText(value, locale);
  };

  const title = (campaignId: string) => campaignTitles.get(campaignId) ?? '';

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
  // Differences count as shown: references to copies of the same content read alike
  const rows = (readable.length > 1 ? compareFields(readable.map((column) => column.value)) : []).map((row) => ({
    ...row,
    differs: row.differs && new Set(row.values.map((value) => valueText(value, row.path))).size > 1,
  }));
  const visible = onlyDifferences ? rows.filter((row) => row.differs) : rows;

  // Only the creator's own copies take part in copying and transferring
  const own = group.members.filter((member) => !member.readonly && isCampaignDm(sources.get(member.campaignId)?.campaign.role));
  const used = new Set(group.members.map((member) => member.campaignId));
  const targets = campaigns.filter((campaign) => isCampaignDm(campaign.role) && !used.has(campaign.id) && !sources.get(campaign.id)?.failed);
  const ways: [id: 'copy' | 'transfer', icon: IconName, label: string][] = [
    ...(own.length > 0 ? [['copy', 'copy', t.reuse.copyHeading] as ['copy', IconName, string]] : []),
    ...(own.length > 1 ? [['transfer', 'swap', t.reuse.transferHeading] as ['transfer', IconName, string]] : []),
  ];
  const reuse = { dictionary, identity, name, sources, own, campaignTitles, onChanged, onClose: () => setWindow(null) };

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="realm-library__title">{t.detail.versions}</h3>
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {group.members.map((member) => {
            const campaign = sources.get(member.campaignId)?.campaign ?? campaigns.find((candidate) => candidate.id === member.campaignId);
            const leads = campaign !== undefined && isCampaignDm(campaign.role);
            return (
              <PictureRow
                key={member.contentId}
                picture={
                  <span className="realm-library__picture realm-picture-rows__picture" aria-hidden="true">
                    {campaign?.picture ? <img src={campaign.picture} alt="" loading="lazy" decoding="async" /> : <Icon name="map" />}
                  </span>
                }
                name={title(member.campaignId)}
                detail={[formatMessage(t.detail.revision, { revision: member.revision }), ...(member.readonly ? [t.readonlyTag] : [])].join(', ')}
                href={campaign && (leads ? `${campaignPath(campaign.publicId)}/content` : campaignPath(campaign.publicId))}
                end={
                  historyOf(member.contentId) ? (
                    <Button size="sm" icon="clock" aria-haspopup="dialog" aria-label={formatMessage(t.detail.historyOf, { campaign: title(member.campaignId) })} onClick={() => setHistory(member.contentId)}>
                      {t.detail.history}
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className="realm-library__title">{t.detail.compare}</h3>
        {columns === null ? (
          <div role="status">
            <span className="sr-only">{t.detail.loading}</span>
            <PlaceholderRows count={3} className="h-16" />
          </div>
        ) : (
          <>
            {readable.length < columns.length && <Alert tone="warning">{t.detail.unavailable}</Alert>}
            {readable.length > 1 && (
              <div className="realm-surface px-4 py-3">
                <Checkbox checked={onlyDifferences} onChange={setOnlyDifferences} label={t.detail.onlyDifferences} />
              </div>
            )}
            {readable.length < 2 ? (
              columns.length < 2 && <p className="text-sm text-fg-secondary">{t.detail.single}</p>
            ) : visible.length === 0 ? (
              <p className="text-sm text-fg-secondary">{t.detail.noDifferences}</p>
            ) : (
              <dl className="realm-surface realm-library-compare">
                {visible.map((row) => (
                  <div key={row.path.join('/')}>
                    <dt>{fieldLabel(row.path, dictionary)}</dt>
                    <dd>
                      <ul>
                        {row.values.map((value, position) => {
                          const text = valueText(value, row.path);
                          return (
                            <li key={readable[position].key}>
                              <span className="realm-library-compare__where">{readable[position].heading}</span>
                              <span className={`whitespace-pre-line ${position > 0 && row.differs && text !== valueText(row.values[0], row.path) ? 'font-bold' : ''}`}>{text || dictionary.contentHistory.emptyValue}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </section>

      {index.collections.length > 0 && (
        <section className="space-y-2">
          <h3 className="realm-library__title">{t.detail.collections}</h3>
          <ul className="realm-surface realm-list-rule px-4">
            {index.collections.map((collection) => (
              <li key={collection.id} className="py-3">
                <Checkbox label={collection.name} checked={collection.lineages.includes(group.lineageId)} onChange={(checked) => changeIndex((value) => setInCollection(value, collection.id, group.lineageId, checked))} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {ways.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-library-ways">
          {ways.map(([id, icon, label]) => (
            <li key={id}>
              <button type="button" aria-haspopup="dialog" onClick={() => setWindow(id)}>
                <Icon name={icon} className="text-fg-secondary" />
                <span className="min-w-0 flex-1 text-xs font-semibold">{label}</span>
                <Icon name="chevron-right" className="text-fg-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {window === 'copy' && own.length > 0 && <CopyDialog {...reuse} locale={locale} targets={targets} />}
      {window === 'transfer' && own.length > 1 && <TransferDialog {...reuse} valueText={valueText} />}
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
