/**
 * A point the DM leaves to the player, shown like an open point of the
 * sheet: what doesn't fit, what the DM wrote and the choice right below.
 * Solving it is the answer; "I would rather not" takes a comment instead.
 */
import type { ReactNode } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { PROPOSAL_LIMITS } from '../../lib/rules/srd521/proposals';

interface AskedPointProps {
  title: string;
  text: string;
  /** What the DM wrote to this point */
  ask: string;
  /** The sheet fits by now */
  solved: boolean;
  declined: boolean;
  comment: string;
  /** Changes the wizard makes: a link to its step; null when the choice stands right here */
  editHref: string | null;
  t: TranslationDictionary['proposals'];
  onDecline: (declined: boolean) => void;
  onComment: (comment: string) => void;
  children?: ReactNode;
}

export default function AskedPoint({ title, text, ask, solved, declined, comment, editHref, t, onDecline, onComment, children }: AskedPointProps) {
  return (
    <li className="space-y-3 py-5 first:pt-0">
      <div className="space-y-1">
        <h3 className="font-serif text-xl leading-tight font-medium text-heading">{title}</h3>
        <p className="text-sm text-fg-secondary">{text}</p>
      </div>
      {ask && (
        <div>
          <p className="text-2xs text-fg-secondary">{t.fromDm}</p>
          <p className="font-serif text-lg leading-snug text-fg italic whitespace-pre-line">{ask}</p>
        </div>
      )}
      {solved ? (
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Icon name="check" className="text-gold" />
          {t.solved}
        </p>
      ) : declined ? (
        <TextField label={t.comment} value={comment} maxLength={PROPOSAL_LIMITS.comment} onChange={onComment} />
      ) : (
        children
      )}
      {!solved && (
        <div className="flex flex-wrap items-center gap-3">
          {!declined && editHref && (
            <a className="realm-btn realm-btn--secondary" href={editHref}>
              {t.changeNow}
            </a>
          )}
          <Button variant="ghost" onClick={() => onDecline(!declined)}>
            {declined ? t.changeAfterAll : t.wontDo}
          </Button>
        </div>
      )}
    </li>
  );
}
