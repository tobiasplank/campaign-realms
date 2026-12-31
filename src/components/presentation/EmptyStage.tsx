/**
 * Nothing is presented (plan 07b): the abandoned stage of a theatre, the same
 * on the page and, over all of it, on the second screen. The words stand upon
 * the calm part of the painting.
 */
import type { ReactNode } from 'react';
import Artwork from '../base/Artwork';
import '../../styles/table.css';

export default function EmptyStage({ title, children, full = false }: { title: string; children: ReactNode; full?: boolean }) {
  const Title = full ? 'h1' : 'h2';
  return (
    <div className="realm-table-empty" data-full={full || undefined}>
      <Artwork id="place-empty-stage" eager sizes={full ? 'max(100vw, 178vh)' : '(min-width: 64rem) 60rem, (min-width: 40rem) 100vw, 178vw'} />
      <div className="realm-table-empty__words">
        <Title>{title}</Title>
        <p>{children}</p>
      </div>
    </div>
  );
}
