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
import { fetchSrdEntry } from '../content/wizard/TemplatePicker';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import { campaignPath } from '../../lib/campaign/invites';
import { isCampaignDm } from '../../lib/rbac';
import { compareFields, fieldText, type FieldPath, type FieldValue } from '../../lib/campaignContent/diff';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { referenceKind, referenceName, setInCollection, type CatalogGroup, type CatalogIndex } from '../../lib/catalog/model';
import { openCatalogEntry, type CampaignSource, type CatalogCampaign } from '../../lib/catalog/sync';
import ReusePanel from './ReusePanel';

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
}

const comparable = (payload: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId'));

export default function CatalogDetail({ group, dictionary, locale, identity, sources, campaignTitles, index, srd, campaigns, onChanged, changeIndex }: CatalogDetailProps) {
  const t = dictionary.catalog;
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [onlyDifferences, setOnlyDifferences] = useState(true);

  // References read as names; unknown campaign content never shows its id
  const valueText = (value: FieldValue | undefined, path: FieldPath): string => {
    const kind = referenceKind(path);
    const name = (item: unknown) => {
      if (typeof item !== 'string') return String(item ?? '');
      const found = referenceName(item, kind, srd, index.entries, locale);
      return found === undefined ? item : (found ?? t.detail.unknownReference);
    };
    if (Array.isArray(value)) return value.map(name).join(', ');
    return typeof value === 'string' ? name(value) : fieldText(value);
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
          return {
            key: member.contentId,
            heading: `${title(member.campaignId)} · ${formatMessage(t.detail.revision, { revision: member.revision })}`,
            value: opened && opened.kind !== 'ruleset' ? comparable(opened.payload) : null,
          };
        }),
      );
      if (!group.srd) return members;
      const original = await fetchSrdEntry(group.srd.kind, group.srd.slug).catch(() => null);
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
    // Reload when a version changes
  }, [group.lineageId, group.members.map((member) => `${member.contentId}@${member.revision}`).join(','), sources, identity]);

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
                {member.readonly && <Tag variant="success">{t.readonlyTag}</Tag>}
                {href && (
                  <a href={href} className="inline-flex items-center gap-1 text-accent hover:underline">
                    <Icon name="arrow-right" />
                    {campaign && isCampaignDm(campaign.role) ? t.detail.openContent : t.detail.openCampaign}
                  </a>
                )}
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
