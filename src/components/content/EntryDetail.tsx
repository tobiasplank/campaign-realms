/**
 * Details of one entry of the campaign library: the stat block of monsters
 * and creatures, otherwise the description and the named features, traits
 * or benefits of the entry. SRD entries are loaded on demand from
 * /api/srd/<kind>/<slug>; campaign entries are already decrypted. SRD
 * entries carry the CC-BY notice, adapted ones say so (phase I1).
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import RulesText from '../base/RulesText';
import Icon from '../base/Icon';
import StatBlock from './StatBlock';
import SrdNotice from './SrdNotice';
import type { TranslationDictionary } from '../../i18n/en';
import { localize, parseContentRef, parseLocalizedText, type LocalizedText } from '../../lib/srd/content';
import { validateContentData, type ItemData, type MonsterData, type CommonerGmData, type CommonerProfileData } from '../../lib/srd/schema';
import type { Json } from '../../types/supabase.generated';
import type { ResolvedEntry } from '../../lib/campaignContent/resolve';
import type { EntryPayload } from '../../lib/campaignContent/payload';
import type { CampaignLibrary } from '../../lib/campaignContent/library';
import { parseCharacterBuild } from '../../lib/rules/srd521/parse';
import { CommonerSheet } from './wizard/commonerBuild';

interface DetailContent {
  name: LocalizedText;
  description: LocalizedText;
  data: Record<string, unknown>;
  /** SRD entries a platform admin changed */
  modified?: boolean;
}

interface EntryDetailProps {
  entry: ResolvedEntry;
  /** Decrypted payload of campaign entries and variants */
  payload?: EntryPayload;
  /** Commoners: the decrypted DM part */
  gmPayload?: EntryPayload;
  locale: string;
  dictionary: TranslationDictionary;
  /** For the sheet of commoners with class levels */
  library?: CampaignLibrary;
}

/** Lists of named rules texts inside `data` (class features, species traits, feat benefits) */
const NAMED_LISTS = ['features', 'traits', 'benefits'] as const;

function namedTexts(data: Record<string, unknown>): { name: LocalizedText; description: LocalizedText }[] {
  for (const key of NAMED_LISTS) {
    const list = data[key];
    if (!Array.isArray(list)) continue;
    return list.flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [];
      const record = item as Record<string, Json>;
      const name = parseLocalizedText(record.name);
      const description = parseLocalizedText(record.description);
      return name && description ? [{ name, description }] : [];
    });
  }
  return [];
}

async function fetchSrdEntry(srdKey: string): Promise<DetailContent> {
  const ref = parseContentRef(srdKey);
  if (ref?.source !== 'srd') throw new Error('Not an SRD key');
  const response = await fetch(`/api/srd/${ref.kind}/${ref.slug}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`SRD entry: ${response.status}`);
  const body = (await response.json()) as { entry: DetailContent };
  return { ...body.entry, modified: body.entry.modified === true };
}

export default function EntryDetail({ entry, payload, gmPayload, locale, dictionary, library }: EntryDetailProps) {
  const t = dictionary.contentManager;
  const [content, setContent] = useState<DetailContent | null>(payload ? { name: payload.name, description: payload.description, data: payload.data } : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (payload || entry.source !== 'srd' || !entry.srdKey) return;
    let active = true;
    fetchSrdEntry(entry.srdKey)
      .then((loaded) => active && setContent(loaded))
      .catch((err) => {
        console.error('[content] Loading SRD details failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [entry.srdKey, entry.source, payload]);

  if (failed) return <Alert tone="danger">{t.detailsFailed}</Alert>;
  if (!content) return <Icon name="loader" className="animate-spin text-accent" />;

  const text = (value: LocalizedText) => localize(value, locale, ['en']);
  // The stat block needs complete data; SRD rows and parsed payloads both pass this check
  // Campaign variants of SRD entries are adapted SRD text (audit WP-07, F-A1-10)
  const notice =
    !payload && entry.source === 'srd' ? <SrdNotice dictionary={dictionary} modified={content.modified} /> : entry.source === 'variant' ? <SrdNotice dictionary={dictionary} variant /> : null;
  if (entry.kind === 'monster' && validateContentData('monster', content.data, []).length === 0) {
    return (
      <div className="space-y-3">
        <StatBlock name={content.name} data={content.data as unknown as MonsterData} locale={locale} dictionary={dictionary} />
        {notice}
      </div>
    );
  }

  if (entry.kind === 'commoner' && payload) return <CommonerDetail payload={payload} gmPayload={gmPayload} locale={locale} dictionary={dictionary} library={library} />;

  const description = text(content.description);
  const named = namedTexts(content.data);
  const magic = entry.kind === 'item' ? (content.data as ItemData).magic : undefined;
  const vocabulary = dictionary.contentWizard.vocabulary;
  return (
    <div className="space-y-3">
      {magic && (
        <p className="text-xs italic text-fg-secondary">
          {[
            vocabulary.rarities[magic.rarity],
            magic.attunement && [dictionary.contentWizard.item.attunement, magic.attunementNote ? text(magic.attunementNote) : ''].filter(Boolean).join(' '),
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      )}
      {description ? <RulesText text={description} /> : named.length === 0 && <p className="text-xs text-fg-muted">{t.noDescription}</p>}
      {named.map((item, index) => (
        <RulesText key={index} text={`**${text(item.name)}.** ${text(item.description)}`} />
      ))}
      {notice}
    </div>
  );
}

/** Both parts of a commoner: what the party knows, and the DM part */
function CommonerDetail({
  payload,
  gmPayload,
  locale,
  dictionary,
  library,
}: {
  payload: EntryPayload;
  gmPayload?: EntryPayload;
  locale: string;
  dictionary: TranslationDictionary;
  library?: CampaignLibrary;
}) {
  const t = dictionary.contentWizard.commoner;
  const text = (value: LocalizedText | undefined) => (value ? localize(value, locale, ['en']) : '');
  // A DM part without its profile is listed alone
  const own = payload.data.part === 'gm' ? null : (payload.data as unknown as CommonerProfileData);
  const gmSource = payload.data.part === 'gm' ? payload : gmPayload;
  const gm = gmSource ? (gmSource.data as unknown as CommonerGmData) : null;
  const commonerBuild = gm?.build ? parseCharacterBuild(gm.build) : null;
  const block = (label: string, value: string) =>
    value ? (
      <div className="space-y-1">
        <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{label}</p>
        <RulesText text={value} />
      </div>
    ) : null;
  return (
    <div className="space-y-4">
      {own && (
        <div className="space-y-3">
          {own.role && <p className="text-sm italic text-fg-secondary">{text(own.role)}</p>}
          {block(t.appearance, text(own.appearance))}
          {block(t.publicDescription, text(payload.description))}
        </div>
      )}
      {gm && gmSource && (
        <div className="space-y-3 rounded-xl border border-line-gold bg-surface p-4">
          <p className="text-xs font-semibold text-gold">{dictionary.contentWizard.steps.gm}</p>
          {block(t.motives, text(gm.motives))}
          {block(t.secrets, text(gm.secrets))}
          {block(t.gmNotes, text(gmSource.description))}
          {gm.statBlock && <StatBlock name={payload.name} data={gm.statBlock} locale={locale} dictionary={dictionary} />}
          {commonerBuild && library && <CommonerSheet build={commonerBuild} library={library} lang={locale} dictionary={dictionary} />}
        </div>
      )}
    </div>
  );
}
