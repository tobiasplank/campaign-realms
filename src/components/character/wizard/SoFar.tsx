/**
 * Beside the steps: who the character is by now, with its picture, name and
 * values, and what is still open (redesign, stage 6). The picture is the
 * portrait, before that the species and before that the class.
 */
import type { ReactNode } from 'react';
import ArtPicture from '../../base/ArtPicture';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { entryArt, portraitArt } from '../../../lib/art';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { AbilityGrid, CombatStats } from '../CharacterSheetView';
import type { RulesLabels } from '../labels';
import PortraitImage from '../PortraitImage';
import { ChoiceFacts } from './choice';
import type { CharacterDraft } from './types';

type Person = Pick<CharacterDraft, 'name' | 'portrait' | 'art'>;

/** The picture of the character as far as it is known; null before there is a class, and for NPCs whose page has none */
export function DraftPicture({ data, resolved, npc = false }: { data: Person; resolved: ResolvedBuild; npc?: boolean }) {
  if (data.portrait) return <PortraitImage portrait={data.portrait} alt="" className="realm-art" />;
  if (npc) return null;
  const art = portraitArt(data.art) ?? (resolved.species && entryArt('species', resolved.species.ref)) ?? (resolved.classEntry && entryArt('class', resolved.classEntry.ref));
  return art ? <ArtPicture id={art} icon="emblem-character" /> : null;
}

interface SoFarProps {
  data: Person & Pick<CharacterDraft, 'build'>;
  resolved: ResolvedBuild;
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  npc?: boolean;
  /** The step names the values itself: facts stand here instead */
  facts?: boolean;
  /** What to do next */
  next?: string | null;
  children?: ReactNode;
}

export default function SoFar({ data, resolved, sheet, labels, dictionary, npc, facts = false, next, children }: SoFarProps) {
  const t = dictionary.characterWizard;
  const { alignment, abilities, level } = data.build;
  const line = [labels.text(resolved.species?.name), labels.classes(resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))), resolved.classEntry && formatMessage(t.preview.level, { level })].filter(Boolean).join(', ');
  const name = data.name.trim();
  return (
    <div className="space-y-5">
      <div>
        <div className="realm-sofar__picture" aria-hidden="true">
          {DraftPicture({ data, resolved, npc }) ?? (
            <span className="realm-art realm-option-picture">
              <Icon name="emblem-character" />
            </span>
          )}
        </div>
        <p className={`mt-3 font-serif text-2xl leading-tight font-medium break-words ${name ? 'text-heading' : 'text-fg-secondary'}`}>{name || t.preview.unnamed}</p>
        <p className="text-sm text-fg-secondary">{line || t.preview.empty}</p>
        {next && line && <p className="mt-1 text-sm text-fg">{formatMessage(t.preview.next, { task: next })}</p>}
      </div>
      {children}
      {facts ? (
        <ChoiceFacts
          facts={[
            resolved.background ? [t.steps.origin, labels.text(resolved.background.name)] : null,
            alignment ? [t.steps.alignment, dictionary.rules.alignments[alignment]] : null,
          ]}
        />
      ) : (
        abilities && (
          <div className="space-y-3">
            <AbilityGrid sheet={sheet} labels={labels} />
            <CombatStats sheet={sheet} labels={labels} dictionary={dictionary} />
          </div>
        )
      )}
    </div>
  );
}
