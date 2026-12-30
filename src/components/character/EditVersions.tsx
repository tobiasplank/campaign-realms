/**
 * The owner's version and the DM role's side by side, part by part, each with
 * the question which one counts (EditTakeover.tsx). Texts stand as they are; class, values and
 * choices are compared by the rules, with the content the character has.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Checkbox from '../base/Checkbox';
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
  /** The parts where the DM role's version counts */
  taken: ReadonlySet<EditPart>;
  onTake: (part: EditPart, on: boolean) => void;
}

type Versions = Pick<EditVersionsProps, 'mine' | 'theirs' | 'dictionary' | 'lang'>;

/** One part: what stands here, what the DM role made of it, and whether to take it */
function Part({ part, rows, note, author, dictionary, taken, onTake }: { part: EditPart; rows: readonly Difference[]; note?: ReactNode } & Pick<EditVersionsProps, 'author' | 'dictionary' | 'taken' | 'onTake'>) {
  const t = dictionary.characterEdits;
  const name = t.parts[part];
  const empty = dictionary.proposals.storyEmpty;
  const isTaken = taken.has(part);
  return (
    <section className="space-y-2" aria-label={name}>
      <h3 className="font-serif text-xl font-medium text-heading">{name}</h3>
      {note}
      {rows.length > 0 && (
        <dl className="realm-list-rule">
          {rows.map((row, index) => (
            <div key={`${index}:${row.label}`} className="space-y-1 py-2.5">
              <dt className={row.label === name ? 'sr-only' : 'text-sm font-semibold text-fg'}>{row.label}</dt>
              <dd className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
                {[
                  { title: t.mine, text: row.before, counts: !isTaken },
                  { title: author, text: row.after, counts: isTaken },
                ].map(({ title, text, counts }, side) => (
                  <div key={side}>
                    <p className="text-2xs text-fg-secondary">{title}</p>
                    <p className={`text-sm whitespace-pre-line break-words ${counts ? 'font-semibold text-fg' : 'text-fg-secondary'}`}>{text.trim() || empty}</p>
                  </div>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="realm-surface px-4 py-2">
        <Checkbox checked={isTaken} onChange={(on) => onTake(part, on)} label={t.takePart} description={isTaken ? t.partTaken : t.partKept} />
      </div>
    </section>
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

type PartProps = Pick<EditVersionsProps, 'author' | 'dictionary' | 'taken' | 'onTake'>;

function BuildRows({ content, mine, theirs, dictionary, lang, ...part }: Versions & PartProps & { content: RulesContent }) {
  const rows = useMemo(() => buildRows({ mine, theirs, dictionary, lang }, content), [mine, theirs, dictionary, lang, content]);
  return <Part part="build" rows={rows} note={rows.length === 0 && <p className="text-sm text-fg-secondary">{dictionary.characterEdits.onlyDetails}</p>} dictionary={dictionary} {...part} />;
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

function textRows(part: Exclude<EditPart, 'build'>, { mine, theirs, dictionary }: Pick<Versions, 'mine' | 'theirs' | 'dictionary'>): Difference[] {
  const label = dictionary.characterEdits.parts[part];
  if (part === 'name') return [{ label, before: mine.card.name, after: theirs.card.name }];
  if (part === 'notes') return [{ label, before: mine.sheet.notes, after: theirs.sheet.notes }];
  if (part === 'profile') {
    return PROFILE_ORDER.flatMap((key) => {
      const [fact, before] = profileFact(mine.story, key, dictionary);
      const [, after] = profileFact(theirs.story, key, dictionary);
      return before === after ? [] : [{ label: fact, before, after }];
    });
  }
  return [{ label, before: mine.story?.fields[part] ?? '', after: theirs.story?.fields[part] ?? '' }];
}

export default function EditVersions({ parts, ...props }: EditVersionsProps) {
  const { author, dictionary, taken, onTake } = props;
  return (
    <div className="space-y-6">
      {parts.map((part) =>
        part === 'build' ? <BuildVersions key={part} {...props} /> : <Part key={part} part={part} rows={textRows(part, props)} author={author} dictionary={dictionary} taken={taken} onTake={onTake} />,
      )}
    </div>
  );
}
