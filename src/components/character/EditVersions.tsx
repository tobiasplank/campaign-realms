/**
 * The owner's version and the DM role's side by side, for the question which
 * one counts (EditTakeover.tsx). Texts stand as they are; class, values and
 * choices are compared by the rules, with the content the character has.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import CampaignRulesGate from './CampaignRulesGate';
import { createRulesLabels } from './labels';
import { sheetReport } from './logReport';
import { sheetDifferences, type Difference } from './proposalText';
import { PROFILE_ORDER, profileFact } from './sheet/profileFacts';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characters';
import type { Identity } from '../../lib/crypto/identity';
import type { EditableSections, EditPart } from '../../lib/characters/edits';
import type { ContentSource, RulesContent } from '../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { loadWizardSources } from '../../lib/srd/wizardSources';
import { formatMessage } from '../../lib/ui/format';

export interface EditVersionsProps {
  characterId: string;
  campaignId: string;
  identity: Identity;
  dictionary: TranslationDictionary;
  lang: string;
  author: string;
  parts: readonly EditPart[];
  mine: EditableSections;
  theirs: EditableSections;
}

type Versions = Pick<EditVersionsProps, 'mine' | 'theirs' | 'dictionary' | 'lang'>;

function Rows({ rows, author, dictionary }: { rows: readonly Difference[]; author: string; dictionary: TranslationDictionary }) {
  const t = dictionary.characterEdits;
  const empty = dictionary.proposals.storyEmpty;
  return (
    <dl className="space-y-3">
      {rows.map((row, index) => (
        <div key={`${index}:${row.label}`} className="rounded-lg border border-line-subtle bg-surface-sunken p-3">
          <dt className="text-xs font-semibold text-fg-secondary">{row.label}</dt>
          <dd className="mt-2 grid gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            {[
              { title: t.mine, text: row.before },
              { title: formatMessage(t.takeTheirs, { name: author }), text: row.after },
            ].map(({ title, text }) => (
              <div key={title} className="space-y-1">
                <p className="text-xs text-fg-muted">{title}</p>
                <p className="text-sm text-fg whitespace-pre-line break-words">{text.trim() || empty}</p>
              </div>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What differs between the two builds, in the words of the sheet and of the wizard's choices */
function buildRows({ mine, theirs, dictionary, lang }: Versions, content: RulesContent): Difference[] {
  const labels = createRulesLabels(dictionary, lang, content, { ...mine.sheet.references, ...theirs.sheet.references });
  const rows = sheetDifferences(deriveCharacterSheet(mine.sheet.build, content), deriveCharacterSheet(theirs.sheet.build, content), labels, dictionary);
  const [before, after] = [mine, theirs].map(({ sheet }) => dictionary.rules.alignments[sheet.build.alignment ?? 'none']);
  if (before !== after) rows.unshift({ label: dictionary.characters.review.fields.alignment, before, after });
  const { changes = [] } = sheetReport({ characterName: null, before: mine.sheet, after: theirs.sheet, content, labels, dictionary, options: {}, conform: null, allowed: [] }).details;
  return [...changes.map(({ slot, added, removed }) => ({ label: slot, before: removed.join(', '), after: added.join(', ') })), ...rows];
}

function BuildRows({ content, author, ...versions }: Versions & { content: RulesContent; author: string }) {
  const { mine, theirs, dictionary, lang } = versions;
  const rows = useMemo(() => buildRows({ mine, theirs, dictionary, lang }, content), [mine, theirs, dictionary, lang, content]);
  return rows.length > 0 ? <Rows rows={rows} author={author} dictionary={dictionary} /> : <p className="text-sm text-fg-secondary">{dictionary.characterEdits.onlyDetails}</p>;
}

function BuildVersions({ characterId, campaignId, identity, ...rest }: Omit<EditVersionsProps, 'parts'>) {
  const [sources, setSources] = useState<ContentSource[] | 'failed' | null>(null);
  useEffect(() => {
    loadWizardSources()
      .then(setSources)
      .catch((err) => {
        console.error('[characters] Loading the rules to compare two versions failed:', err);
        setSources('failed');
      });
  }, []);
  if (sources === 'failed') return <Alert tone="warning">{rest.dictionary.characterEdits.compareFailed}</Alert>;
  if (!sources) return <Icon name="loader" className="animate-spin text-accent" />;
  return (
    <CampaignRulesGate sources={sources} campaignId={campaignId} characterId={characterId} identity={identity} dictionary={rest.dictionary}>
      {(content) => <BuildRows {...rest} content={content} />}
    </CampaignRulesGate>
  );
}

function textRows(parts: readonly EditPart[], { mine, theirs, dictionary }: Pick<Versions, 'mine' | 'theirs' | 'dictionary'>): Difference[] {
  const names = dictionary.characterEdits.parts;
  return parts.flatMap((part): Difference[] => {
    if (part === 'build') return [];
    if (part === 'name') return [{ label: names.name, before: mine.card.name, after: theirs.card.name }];
    if (part === 'notes') return [{ label: names.notes, before: mine.sheet.notes, after: theirs.sheet.notes }];
    if (part === 'profile') {
      return PROFILE_ORDER.flatMap((key) => {
        const [label, before] = profileFact(mine.story, key, dictionary);
        const [, after] = profileFact(theirs.story, key, dictionary);
        return before === after ? [] : [{ label, before, after }];
      });
    }
    return [{ label: names[part], before: mine.story?.fields[part] ?? '', after: theirs.story?.fields[part] ?? '' }];
  });
}

export default function EditVersions({ parts, ...props }: EditVersionsProps) {
  const { author, dictionary } = props;
  return (
    <div className="space-y-3">
      <Rows rows={textRows(parts, props)} author={author} dictionary={dictionary} />
      {parts.includes('build') && <BuildVersions {...props} />}
    </div>
  );
}
