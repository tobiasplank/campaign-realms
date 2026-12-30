/**
 * Details of one entry of the campaign library: the stat block of monsters
 * and creatures, otherwise the description and the named features, traits
 * or benefits of the entry. SRD entries come from the rules files
 * (lib/srd/entries.ts), because a mention in an encrypted text opens them
 * and no address may name it; campaign entries are already decrypted. SRD
 * entries carry the CC-BY notice, adapted ones say so (phase I1).
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import RulesText from '../base/RulesText';
import Icon from '../base/Icon';
import StatBlock from './StatBlock';
import SrdNotice from './SrdNotice';
import { spellEffectFacts, weaponFacts } from './valueFacts';
import { wearersLine } from '../character/wearer';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/content';
import '../../i18n/parts/library';
import '../../i18n/parts/vocabulary';
import '../../i18n/parts/wearers';
import { campaignRef, localize, parseContentRef, parseLocalizedText, type LocalizedText } from '../../lib/srd/content';
import { parseContentData, type CommonerGmData, type CommonerProfileData } from '../../lib/srd/schema';
import { srdEntry } from '../../lib/srd/entries';
import { isObject } from '../../lib/validate';
import type { ResolvedEntry } from '../../lib/campaignContent/resolve';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import type { EntryPayload, EntrySource } from '../../lib/campaignContent/payload';
import type { CampaignLibrary } from '../../lib/campaignContent/library';
import { parseCharacterBuild } from '../../lib/rules/srd521/parse';
import { later } from '../base/Later';

const CommonerSheet = later(() => import('./CommonerSheet'), { spinner: true });

interface DetailContent {
  name: LocalizedText;
  description: LocalizedText;
  data: Record<string, unknown>;
  /** SRD entries a platform admin changed */
  modified?: boolean;
  /** SRD spells in other languages: their numbers (`entryTextFacts`) */
  textFacts?: unknown;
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
      if (!isObject(item)) return [];
      const name = parseLocalizedText(item.name);
      const description = parseLocalizedText(item.description);
      return name && description ? [{ name, description }] : [];
    });
  }
  return [];
}

async function fetchSrdDetail(srdKey: string): Promise<DetailContent | null> {
  const ref = parseContentRef(srdKey);
  if (ref?.source !== 'srd') throw new Error('Not an SRD key');
  const entry = await srdEntry(ref.kind, ref.slug);
  return entry && { name: entry.name, description: entry.description, data: entry.data, modified: entry.modified === true, textFacts: entry.textFacts };
}

export default function EntryDetail({ entry, payload, gmPayload, locale, dictionary, library }: EntryDetailProps) {
  const t = dictionary.contentManager;
  const [content, setContent] = useState<DetailContent | null>(payload ? { name: payload.name, description: payload.description, data: payload.data } : null);
  const [failed, setFailed] = useState<'load' | 'missing' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (payload || entry.source !== 'srd' || !entry.srdKey) return;
    let active = true;
    setFailed(null);
    fetchSrdDetail(entry.srdKey)
      .then((loaded) => {
        if (!active) return;
        if (loaded) setContent(loaded);
        else setFailed('missing');
      })
      .catch((err) => {
        console.error('[content] Loading SRD details failed:', err);
        if (active) setFailed('load');
      });
    return () => {
      active = false;
    };
  }, [entry.srdKey, entry.source, payload, attempt]);
  const waiting = useDelayedFlag(!content && !failed);

  if (failed === 'missing') return <Alert tone="warning">{dictionary.srdEntry.errors.notFound}</Alert>;
  if (failed) {
    return (
      <div className="space-y-3">
        <Alert tone="danger">{t.detailsFailed}</Alert>
        <Button type="button" size="sm" variant="secondary" icon="rotate-ccw" onClick={() => setAttempt((count) => count + 1)}>
          {dictionary.srdEntry.retry}
        </Button>
      </div>
    );
  }
  if (!content) {
    return (
      <p role="status" className="flex min-h-6 items-center gap-2 text-sm text-fg-muted">
        {waiting && (
          <>
            <Icon name="loader" className="animate-spin text-accent" />
            {dictionary.srdEntry.rulesLoading}
          </>
        )}
      </p>
    );
  }

  const text = (value: LocalizedText) => localize(value, locale, ['en']);
  // The stat block needs complete data; SRD rows and parsed payloads both pass this check
  // Campaign variants of SRD entries are adapted SRD text (audit WP-07, F-A1-10)
  // SRD 5.1 species and items name their edition, as SRD 5.1 stat blocks do (plan 20261217_plan_srd_magic_items.md, M3 and M4)
  const edition = entry.kind === 'species' ? parseContentData('species', content.data)?.edition : entry.kind === 'item' ? parseContentData('item', content.data)?.edition : undefined;
  const notice =
    !payload && entry.source === 'srd' ? (
      <SrdNotice dictionary={dictionary} modified={content.modified} edition={edition} />
    ) : entry.source === 'variant' ? (
      <SrdNotice dictionary={dictionary} variant edition={edition} />
    ) : null;
  const monster = entry.kind === 'monster' ? parseContentData('monster', content.data) : null;
  if (monster) {
    return (
      <div className="space-y-3">
        <StatBlock name={content.name} data={monster} locale={locale} dictionary={dictionary} />
        {payload?.source && <SourceLine source={payload.source} dictionary={dictionary} />}
        {notice}
      </div>
    );
  }

  if (entry.kind === 'commoner' && payload) return <CommonerDetail payload={payload} gmPayload={gmPayload} locale={locale} dictionary={dictionary} library={library} />;

  const description = text(content.description);
  const named = namedTexts(content.data);
  const item = entry.kind === 'item' ? parseContentData('item', content.data) : null;
  const magic = item?.magic;
  const spell = entry.kind === 'spell' ? parseContentData('spell', content.data) : null;
  const fields = dictionary.contentFields;
  const values: [string, string][] = [
    ...(item?.weapon ? weaponFacts(item.weapon, dictionary, locale) : []),
    ...(spell
      ? ([
          [fields.castingTime, text(spell.castingTime)],
          [fields.range, text(spell.range)],
          [fields.duration, text(spell.duration)],
          // The text of a campaign spell is read here, whichever revision it is
          ...spellEffectFacts({ ref: entry.contentId ? campaignRef(entry.contentId, 1) : entry.key, description: content.description, data: spell, textFacts: content.textFacts }, dictionary),
        ] satisfies [string, string][])
      : []),
  ];
  // Campaign and SRD languages: kind, script and dialects (plan M7)
  const language = entry.kind === 'language' ? parseContentData('language', content.data) : null;
  const languageTexts = dictionary.contentWizard.language;
  const vocabulary = dictionary.vocabulary;
  return (
    <div className="space-y-3">
      {magic && (
        <p className="text-xs italic text-fg-secondary">
          {[
            magic.type ? text(magic.type) : '',
            vocabulary.rarities[magic.rarity],
            magic.attunement && [dictionary.contentWizard.item.attunement, magic.attunementNote ? text(magic.attunementNote) : ''].filter(Boolean).join(' '),
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      )}
      {values.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {values.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="text-fg-muted">{term}</dt>
              <dd className="font-semibold text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {item?.wearers && (
        <p className="text-xs text-fg-secondary">
          <span className="font-semibold">{dictionary.wearers.fact}: </span>
          {wearersLine(item.wearers, dictionary, locale)}
        </p>
      )}
      {language && (
        <dl className="space-y-1 text-xs">
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-semibold text-fg-secondary">{languageTexts.rarity}</dt>
            <dd className="text-fg">{languageTexts.rarities[language.rarity]}</dd>
          </div>
          {language.script && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-semibold text-fg-secondary">{languageTexts.scriptName}</dt>
              <dd className="text-fg">{text(language.script)}</dd>
            </div>
          )}
          {language.dialects && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-semibold text-fg-secondary">{languageTexts.dialects}</dt>
              <dd className="text-fg">{new Intl.ListFormat(locale, { type: 'conjunction' }).format(language.dialects.map(text))}</dd>
            </div>
          )}
        </dl>
      )}
      {description ? <RulesText text={description} /> : named.length === 0 && !language && <p className="text-xs text-fg-muted">{t.noDescription}</p>}
      {named.map((item, index) => (
        <RulesText key={index} text={`**${text(item.name)}.** ${text(item.description)}`.trim()} />
      ))}
      {payload?.source && <SourceLine source={payload.source} dictionary={dictionary} />}
      {notice}
    </div>
  );
}

/** Where campaign content comes from: own idea or a book, with the member's words */
function SourceLine({ source, dictionary }: { source: EntrySource; dictionary: TranslationDictionary }) {
  const t = dictionary.contentWizard.source;
  return (
    <p className="text-xs text-fg-muted">
      <span className="font-semibold text-fg-secondary">{t.label}: </span>
      {source.text ? formatMessage(t.shown, { kind: t.kinds[source.kind], text: source.text }) : t.kinds[source.kind]}
    </p>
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
        <div className="space-y-3 rounded-xl border border-line-gold realm-surface p-4">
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
