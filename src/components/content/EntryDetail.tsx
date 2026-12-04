/**
 * Details of one entry of the campaign library: the stat block of monsters
 * and creatures, otherwise the description and the named features, traits
 * or benefits of the entry. SRD entries are loaded on demand from
 * /api/srd/<kind>/<slug>; campaign entries are already decrypted.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import RulesText from '../base/RulesText';
import Icon from '../base/Icon';
import StatBlock from './StatBlock';
import type { TranslationDictionary } from '../../i18n/en';
import { localize, parseContentRef, parseLocalizedText, type LocalizedText } from '../../lib/srd/content';
import { validateContentData, type MonsterData } from '../../lib/srd/schema';
import type { Json } from '../../types/supabase.generated';
import type { ResolvedEntry } from '../../lib/campaignContent/resolve';
import type { EntryPayload } from '../../lib/campaignContent/payload';

interface DetailContent {
  name: LocalizedText;
  description: LocalizedText;
  data: Record<string, unknown>;
}

interface EntryDetailProps {
  entry: ResolvedEntry;
  /** Decrypted payload of campaign entries and variants */
  payload?: EntryPayload;
  locale: string;
  dictionary: TranslationDictionary;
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
  return body.entry;
}

export default function EntryDetail({ entry, payload, locale, dictionary }: EntryDetailProps) {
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
  if (entry.kind === 'monster' && validateContentData('monster', content.data, []).length === 0) {
    return <StatBlock name={content.name} data={content.data as unknown as MonsterData} locale={locale} dictionary={dictionary} />;
  }

  const description = text(content.description);
  const named = namedTexts(content.data);
  return (
    <div className="space-y-3">
      {description ? <RulesText text={description} /> : named.length === 0 && <p className="text-xs text-fg-muted">{t.noDescription}</p>}
      {named.map((item, index) => (
        <RulesText key={index} text={`**${text(item.name)}.** ${text(item.description)}`} />
      ))}
    </div>
  );
}
