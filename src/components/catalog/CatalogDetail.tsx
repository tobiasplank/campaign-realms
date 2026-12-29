/**
 * Detail of one catalog group: where the content is used, its collections,
 * and every version side by side (the SRD original first, if any).
 * Payloads are decrypted on demand when the group opens.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import Toggle from '../base/Toggle';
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
import ReusePanel from './ReusePanel';
import HistoryPanel from '../content/HistoryPanel';
import type { ContentHandle } from '../../lib/campaignContent/client';
import type { EntryPayload } from '../../lib/campaignContent/payload';

interface CatalogDetailProps {
  group: CatalogGroup;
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

export default function CatalogDetail({ group, dictionary, locale, identity, sources, campaignTitles, index, srd, campaigns, onChanged, changeIndex }: CatalogDetailProps) {
  const t = dictionary.catalog;
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [onlyDifferences, setOnlyDifferences] = useState(true);
  const [history, setHistory] = useState<string | null>(null);

  // References read as names; unknown campaign content never shows its id
  const valueText = (value: FieldValue | undefined, path: FieldPath): string => {
    const count = wearerCount(value, path);
    if (count !== null) return count;
    const kind = referenceKind(path);
    const name = (item: unknown) => {
      if (typeof item !== 'string') return entryName(item, locale) ?? String(item ?? '');
      const found = referenceName(item, kind, srd, index.entries, locale);
      return found === undefined ? item : (found ?? t.detail.unknownReference);
    };
    if (Array.isArray(value)) return value.map(name).join(', ');
    return typeof value === 'string' ? name(value) : fieldText(value, locale);
  };

  const title = (campaignId: string) => campaignTitles.get(campaignId) ?? campaignId.slice(0, 8);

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
            heading: `${title(member.campaignId)} · ${formatMessage(t.detail.revision, { revision: member.revision })}`,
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
  const historyPanel = (contentId: string) => {
    const found = historyOf(contentId);
    if (!found) return null;
    return (
      <div className="basis-full">
        <HistoryPanel
          campaignId={found.opened.campaignId}
          handle={found.opened.handle}
          current={found.opened.payload}
          keys={found.keys}
          identity={identity}
          dictionary={dictionary}
          locale={locale}
          onRestored={() => onChanged()}
        />
      </div>
    );
  };

  const readable = columns?.filter((column) => column.value !== null) ?? [];
  // Differences count as shown: references to copies of the same content read alike
  const rows = (readable.length > 1 ? compareFields(readable.map((column) => column.value)) : []).map((row) => ({
    ...row,
    differs: row.differs && new Set(row.values.map((value) => valueText(value, row.path))).size > 1,
  }));
  const visible = onlyDifferences ? rows.filter((row) => row.differs) : rows;

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-heading">{t.detail.versions}</h3>
        <ul className="space-y-1.5">
          {group.members.map((member) => {
            const campaign = sources.get(member.campaignId)?.campaign;
            const href = campaign ? (isCampaignDm(campaign.role) ? `${campaignPath(campaign.publicId)}/content` : campaignPath(campaign.publicId)) : null;
            return (
              <li key={member.contentId} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-fg">{title(member.campaignId)}</span>
                <span className="text-fg-muted">{formatMessage(t.detail.revision, { revision: member.revision })}</span>
                {member.readonly && <Tag variant="neutral">{t.readonlyTag}</Tag>}
                {href && (
                  <a href={href} className="inline-flex items-center gap-1 text-accent hover:underline">
                    <Icon name="arrow-right" />
                    {campaign && isCampaignDm(campaign.role) ? t.detail.openContent : t.detail.openCampaign}
                  </a>
                )}
                {historyOf(member.contentId) && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-accent hover:underline"
                    aria-expanded={history === member.contentId}
                    onClick={() => setHistory((current) => (current === member.contentId ? null : member.contentId))}
                  >
                    <Icon name="clock" />
                    {history === member.contentId ? dictionary.contentHistory.close : dictionary.contentHistory.open}
                  </button>
                )}
                {history === member.contentId && historyPanel(member.contentId)}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-heading">{t.detail.collections}</h3>
        {index.collections.length === 0 ? (
          <p className="text-2xs text-fg-muted">{t.detail.noCollections}</p>
        ) : (
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {index.collections.map((collection) => (
              <Checkbox
                key={collection.id}
                label={collection.name}
                checked={collection.lineages.includes(group.lineageId)}
                onChange={(checked) => changeIndex((value) => setInCollection(value, collection.id, group.lineageId, checked))}
              />
            ))}
          </div>
        )}
      </section>

      <ReusePanel
        locale={locale}
        group={group}
        dictionary={dictionary}
        identity={identity}
        campaigns={campaigns}
        sources={sources}
        campaignTitles={campaignTitles}
        valueText={valueText}
        onChanged={onChanged}
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xs font-semibold text-heading">{t.detail.compare}</h3>
          {readable.length > 1 && <Toggle checked={onlyDifferences} onChange={setOnlyDifferences} label={t.detail.onlyDifferences} size="sm" />}
        </div>
        {columns === null ? (
          <p className="flex items-center gap-2 text-xs text-fg-muted">
            <Icon name="loader" className="animate-spin text-accent" />
            {t.detail.loading}
          </p>
        ) : (
          <>
            {readable.length < columns.length && <Alert tone="warning">{t.detail.unavailable}</Alert>}
            {readable.length < 2 ? (
              <p className="text-xs text-fg-muted">{t.detail.single}</p>
            ) : visible.length === 0 ? (
              <p className="text-xs text-fg-muted">{t.detail.noDifferences}</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line-subtle bg-surface">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-sunken text-fg-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">{t.detail.field}</th>
                      {readable.map((column) => (
                        <th key={column.key} scope="col" className="min-w-40 px-3 py-2 font-semibold">{column.heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {visible.map((row) => (
                      <tr key={row.path.join('/')} className="align-top">
                        <th scope="row" className="px-3 py-2 font-medium text-fg-secondary">{fieldLabel(row.path, dictionary)}</th>
                        {row.values.map((value, position) => (
                          <td key={readable[position].key} className={`whitespace-pre-line px-3 py-2 ${row.differs ? 'text-fg' : 'text-fg-muted'}`}>
                            {valueText(value, row.path) || dictionary.contentHistory.emptyValue}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
