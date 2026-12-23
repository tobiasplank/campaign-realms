/**
 * Details of a possible participant in the encounter wizard: the stat block
 * of an SRD monster or campaign creature, the members of a party, and a
 * link to the sheet of an NPC or player character.
 */
import { useEffect, useState } from 'react';
import Icon from '../base/Icon';
import StatBlock from '../content/StatBlock';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { loadStatBlock, type CreatureStatBlock } from '../../lib/companions/creatures';
import type { SourceOption } from '../../lib/encounters/sources';
import { SOURCE_ICONS } from './ParticipantBoard';

interface ParticipantDetailsProps {
  option: Pick<SourceOption, 'source' | 'ref' | 'name'>;
  /** The full option (campaign creatures carry their stat block, NPCs and characters their page id) */
  full: SourceOption | undefined;
  partyMembers: string[];
  /** Campaign page base, e.g. /campaigns/<public id> */
  campaignBase: string;
  dictionary: TranslationDictionary;
  locale: string;
}

function SrdStatBlock({ slug, dictionary, locale }: { slug: string; dictionary: TranslationDictionary; locale: string }) {
  const [block, setBlock] = useState<CreatureStatBlock | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void loadStatBlock(slug).then((loaded) => active && setBlock(loaded));
    return () => {
      active = false;
    };
  }, [slug]);
  if (block === undefined) return <Icon name="loader" className="animate-spin text-accent" />;
  if (block === null) return <p className="text-sm text-fg-muted">{dictionary.encounters.wizard.detailsMissing}</p>;
  return <StatBlock name={block.name} data={block.data} locale={locale} dictionary={dictionary} srd={{ modified: block.modified }} />;
}

export default function ParticipantDetails({ option, full, partyMembers, campaignBase, dictionary, locale }: ParticipantDetailsProps) {
  const t = dictionary.encounters;
  const w = t.wizard;
  const kind = (
    <p className="flex items-center gap-2 text-xs text-fg-muted">
      <Icon name={SOURCE_ICONS[option.source]} />
      {t.sourceNames[option.source]}
    </p>
  );
  switch (option.source) {
    case 'srd':
      return (
        <div className="space-y-3">
          {kind}
          <SrdStatBlock slug={option.ref} dictionary={dictionary} locale={locale} />
        </div>
      );
    case 'creature':
      return (
        <div className="space-y-3">
          {kind}
          {full?.statBlock ? <StatBlock name={full.statBlock.name} data={full.statBlock.data} locale={locale} dictionary={dictionary} /> : <p className="text-sm text-fg-muted">{w.detailsMissing}</p>}
        </div>
      );
    case 'party':
      return (
        <div className="space-y-3">
          {kind}
          <h3 className="text-xs font-semibold text-fg-secondary">{w.members}</h3>
          {partyMembers.length === 0 ? (
            <p className="text-sm text-fg-muted">{w.noMembers}</p>
          ) : (
            <ul className="space-y-1">
              {partyMembers.map((member) => (
                <li key={member} className="text-sm text-fg">
                  {member}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    default: {
      const href = full?.publicId ? (option.source === 'npc' ? `${campaignBase}/players/npcs/${full.publicId}` : `${campaignBase}/characters/${full.publicId}`) : null;
      return (
        <div className="space-y-3">
          {kind}
          {href ? (
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href} target="_blank" rel="noopener">
              <Icon name="link" />
              {option.source === 'npc' ? w.openNpc : w.openCharacter}
            </a>
          ) : (
            <p className="text-sm text-fg-muted">{w.detailsMissing}</p>
          )}
        </div>
      );
    }
  }
}
