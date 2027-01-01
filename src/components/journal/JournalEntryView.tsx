/**
 * One entry of the journal as it is read, beside the list or, on narrow
 * screens, in its place: its title and one line about it, the text, what one
 * may do with it, and what belongs below (comments, entries of a session).
 */
import { Fragment, type ReactNode } from 'react';
import '../../styles/campaign.css';

interface JournalEntryViewProps {
  id: string;
  title: string;
  /** Who, when, where: joined with commas; empty ones are left out */
  about: (ReactNode | null | false)[];
  /** Marks that need a line of their own */
  marks?: ReactNode;
  text?: ReactNode;
  /** Who reads the marked passages */
  marked?: string | null;
  /** Who stands for it when its author deleted their account */
  former?: ReactNode;
  actions?: ReactNode;
  /** The question whether to delete it */
  bar?: ReactNode;
  children?: ReactNode;
}

export default function JournalEntryView({ id, title, about, marks, text, marked, former, actions, bar, children }: JournalEntryViewProps) {
  return (
    <article id={`journal-entry-${id}`} className="space-y-8">
      <div className="space-y-4">
        <header className="realm-on-picture space-y-1">
          <h2 className="font-serif text-4xl font-medium leading-tight text-heading [overflow-wrap:anywhere]">{title}</h2>
          <p>
            {about.filter(Boolean).map((part, index) => (
              <Fragment key={index}>
                {index > 0 && ', '}
                {part}
              </Fragment>
            ))}
          </p>
          {marks}
        </header>
        {text && <div className="max-w-3xl font-serif text-xl text-fg">{text}</div>}
        {marked && <p className="text-2xs text-fg-secondary">{marked}</p>}
        {former}
        {actions && <div className="-ml-2 flex flex-wrap items-center gap-x-5 gap-y-1">{actions}</div>}
        {bar}
      </div>
      {children}
    </article>
  );
}
