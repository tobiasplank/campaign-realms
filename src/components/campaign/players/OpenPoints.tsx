/**
 * The open points of a character in the lists of the players page (change
 * entry 20261228-background-increases), for DM roles: how many there are,
 * what they say, and the link to edit the sheet or to see what is allowed. The
 * table and the cards of the overview keep the list open themselves, the
 * rows of a party use `CharacterPoints`.
 */
import { useState } from 'react';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import { campaignCharacterEditPath, campaignCharacterPath } from '../../../lib/characters/paths';
import type { Problem } from '../../../lib/rules/srd521/problems';
import { formatMessage } from '../../../lib/ui/format';
import type { OverviewCharacter } from './CharacterOverview';

/** Open points of one sheet, with the text of each */
export interface SheetPoints {
  list: Problem[];
  messages: string[];
  /** Points a DM role allows as they stand; they are not in the list */
  allowed: number;
  /** What is allowed could not be loaded */
  unknown: boolean;
}

interface Props {
  character: OverviewCharacter;
  campaignPublicId: string;
  dictionary: TranslationDictionary;
}

/** How many points are open and the way to edit the sheet, or to what is allowed on it */
export function PointsAction({ character, campaignPublicId, dictionary, open, onToggle, quiet = false }: Props & { open: boolean; onToggle: () => void; quiet?: boolean }) {
  const t = dictionary.players;
  const count = character.problems?.list.length ?? 0;
  if (count === 0) {
    return character.problems?.allowed ? (
      <a className="realm-details-link relative z-10" href={campaignCharacterPath(campaignPublicId, character.publicId)}>
        {t.allowedPoints}
      </a>
    ) : null;
  }
  return (
    <div className="relative z-10 flex flex-wrap items-center gap-2">
      <button type="button" className="realm-details-link" aria-expanded={open} onClick={onToggle}>
        {formatMessage(t.problemCount, { count })}
      </button>
      <a className={`realm-btn realm-btn--${quiet ? 'secondary' : 'primary'} realm-btn--sm`} href={campaignCharacterEditPath(campaignPublicId, character.publicId)}>
        <Icon name="pencil" />
        {t.fix}
      </a>
    </div>
  );
}

/** What the open points say */
export function PointList({ character, dictionary }: Omit<Props, 'campaignPublicId'>) {
  const t = dictionary.players;
  const problems = character.problems;
  if (!problems || problems.list.length === 0) return null;
  return (
    <ol className="space-y-1.5 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      {problems.unknown && <li className="text-sm text-warning">{t.allowedUnknown}</li>}
      {problems.list.map((problem, index) => (
        <li key={`${problem.issue.code}|${problem.issue.path ?? ''}|${index}`} className="flex flex-wrap items-baseline gap-2 text-sm">
          <span className="text-2xs font-semibold uppercase tracking-wider text-fg-faint">{t.stages[problem.stage]}</span>
          <span className="text-fg">{problems.messages[index]}</span>
        </li>
      ))}
    </ol>
  );
}

/** Whether there is anything to say about where the sheet stands */
export const hasApprovalState = ({ problems, status }: OverviewCharacter): boolean => problems === null || (status !== undefined && status !== null && status !== 'approved');

/** Where the sheet stands with the DM; nothing for the normal case ("Approved") */
export function ApprovalState({ character, dictionary }: Omit<Props, 'campaignPublicId'>) {
  if (character.problems === null) return <span className="text-xs text-fg-muted">{dictionary.players.sheetLocked}</span>;
  if (!character.status || character.status === 'approved') return null;
  const text = dictionary.characters.review.status[character.status];
  // Tags only for states that need action
  return character.status === 'pending' || character.status === 'changed' ? <Tag variant="warning">{text}</Tag> : <span className="text-xs text-fg-muted">{text}</span>;
}

/** Everything a DM role has to do about a character, below its row in a party and in line with its name */
export default function CharacterPoints({ asksToJoin, ...props }: Props & { asksToJoin: boolean }) {
  const { character } = props;
  const [open, setOpen] = useState(false);
  const count = character.problems?.list.length ?? 0;
  // A character that asks to join already says that it waits for the DM
  const showsState = hasApprovalState(character) && !(asksToJoin && character.status === 'pending' && character.problems !== null);
  if (!showsState && count === 0 && !character.problems?.allowed) return null;
  return (
    <div className={`-mt-2 space-y-2 pb-2.5 ${showsState ? 'pl-15' : 'pl-14'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {showsState && <ApprovalState {...props} />}
        <PointsAction {...props} open={open} onToggle={() => setOpen(!open)} quiet />
      </div>
      {open && <PointList {...props} />}
    </div>
  );
}
