/** What the feedback and the bug report dialog share: the painted writing desk behind the title and the ways at the end (redesign, stage 4) */
import type { ReactNode } from 'react';
import Artwork from '../base/Artwork';

/** Its class comes with `releases.late.css`, which both dialogs hand to `later` */
export const DeskScene = () => <Artwork id="place-writing-desk" className="realm-note-scene" sizes="(min-width: 40rem) 32rem, 100vw" />;

export const ReportWays = ({ children }: { children: ReactNode }) => <div className="flex w-full flex-col items-center gap-1 [&>:first-child]:w-full">{children}</div>;
