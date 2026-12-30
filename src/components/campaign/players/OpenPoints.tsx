/**
 * Where a sheet stands, for DM roles in the lists of the players page (change
 * entry 20261228-background-increases): whether it waits for approval, how
 * many points are open and what they say, with the way to edit the sheet or
 * to see what is allowed.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import { campaignCharacterEditPath, campaignCharacterPath } from '../../../lib/characters/paths';
import type { Problem } from '../../../lib/rules/srd521/problems';
import { formatMessage } from '../../../lib/ui/format';

export type ApprovalStatus = 'unread' | 'draft' | 'pending' | 'changed' | 'approved';

/** Open points of one sheet, with the text of each */
export interface SheetPoints {
  list: Problem[];
  messages: string[];
  /** Points a DM role allows as they stand; they are not in the list */
  allowed: number;
  /** What is allowed could not be loaded */
  unknown: boolean;
}

export interface CheckedSheet {
  publicId: string;
  name: string;
  status: ApprovalStatus;
  /** Null when the sheet can't be opened */
  problems: SheetPoints | null;
}

interface Props {
  sheet: CheckedSheet;
  campaignPublicId: string;
  dictionary: TranslationDictionary;
}

/** The state in words; golden where something waits for the reader */
export function SheetState({ sheet: { status, problems }, dictionary }: Omit<Props, 'campaignPublicId'>) {
  const t = dictionary.players;
  if (problems === null) return <span className="text-fg-secondary">{t.sheetLocked}</span>;
  if (status === 'pending' || status === 'changed') return <span className="text-gold">{t.sheet[status]}</span>;
  if (status !== 'approved') return <span className="text-fg-secondary">{dictionary.characters.review.status[status]}</span>;
  return problems.list.length > 0 ? null : <span className="text-fg-secondary">{t.sheet.fine}</span>;
}

/** What to do about the sheet: look at it, settle its open points, or see what is allowed */
export function SheetActions({ sheet, campaignPublicId, dictionary }: Props) {
  const t = dictionary.players;
  const [open, setOpen] = useState(false);
  const { problems, status } = sheet;
  const count = problems?.list.length ?? 0;
  const review = campaignCharacterPath(campaignPublicId, sheet.publicId);
  const close = () => setOpen(false);
  return (
    <>
      {problems !== null && (status === 'pending' || status === 'changed') && (
        <a className="realm-details-link" href={review}>
          {t.sheet.review}
        </a>
      )}
      {count > 0 ? (
        <button type="button" className="realm-details-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {count === 1 ? t.oneProblem : formatMessage(t.problemCount, { count })}
        </button>
      ) : (
        problems !== null &&
        problems.allowed > 0 && (
          <a className="realm-details-link" href={review}>
            {t.allowedPoints}
          </a>
        )
      )}
      {open && problems && (
        <Dialog
          open
          size="sm"
          title={sheet.name}
          description={count === 1 ? t.oneProblem : formatMessage(t.problemCount, { count })}
          onClose={close}
          closeLabel={dictionary.roster.close}
        >
          <div className="space-y-4 pb-3">
            {problems.unknown && <p className="text-sm text-warning">{t.allowedUnknown}</p>}
            <ol className="realm-surface realm-list-rule px-4">
              {problems.list.map((problem, index) => (
                <li key={`${problem.issue.code}|${problem.issue.path ?? ''}|${index}`} className="py-2.5 text-sm">
                  <span className="block text-2xs text-fg-secondary">{t.stages[problem.stage]}</span>
                  {problems.messages[index]}
                </li>
              ))}
            </ol>
            <div className="flex flex-col items-center gap-1">
              <a className="realm-btn realm-btn--primary realm-btn--md w-full max-w-80" href={campaignCharacterEditPath(campaignPublicId, sheet.publicId)}>
                {t.fix}
              </a>
              <Button variant="ghost" onClick={close}>
                {dictionary.roster.close}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
