/**
 * A quest or document on the table (plan 07b): the paper it is written on,
 * the same for DM, players and the second screen. It gets what everyone may
 * see (src/lib/presentation/paper.ts) and knows nothing else. With `full` it
 * grows as far as the screen allows. Loaded late with the styles of papers.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import Icon, { type IconName } from '../base/Icon';
import { DocumentInk } from '../documents/DocumentPaper';
import StillPaper from '../documents/StillPaper';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/quests';
import type { PaperGoal, PaperPiece } from '../../lib/presentation/paper';
import styles from '../../styles/present.late.css?url';

export { styles };

const GOAL_ICONS: Record<PaperGoal['state'], IconName> = { open: 'circle', done: 'check', failed: 'ban' };

/** Larger is no better to read, smaller than this it scrolls instead */
const SCALE = { min: 0.8, max: 3 } as const;

/** How much larger the paper may be so that all of it shows */
function useScale(full: boolean) {
  const place = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const [outer, held, inner] = [place.current, shell.current, box.current];
    if (!full || !outer || !held || !inner) return;
    const measure = () => {
      const paper = inner.firstElementChild;
      if (!(paper instanceof HTMLElement) || paper.offsetHeight === 0) return;
      const { paddingTop, paddingBottom, paddingLeft, paddingRight } = getComputedStyle(outer);
      const room = { width: outer.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight), height: outer.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) };
      const next = Math.max(SCALE.min, Math.min(SCALE.max, room.width / paper.offsetWidth, room.height / paper.offsetHeight));
      setScale(next);
      // A scaled box keeps its old place in the page: the shell around it, not scaled itself, gives it the new one
      held.style.height = `${paper.offsetHeight * next}px`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    if (inner.firstElementChild) observer.observe(inner.firstElementChild);
    return () => observer.disconnect();
  }, [full]);
  return { place, shell, box, scale };
}

export default function PaperStage({ piece, lang, full = false }: { piece: PaperPiece; lang: Locale; full?: boolean }) {
  const dictionary = getTranslations(lang);
  const { place, shell, box, scale } = useScale(full);
  return (
    <div ref={place} className={full ? 'realm-table-paper realm-table-paper--full' : 'realm-table-paper'}>
      <div ref={shell} className={full ? undefined : 'contents'}>
        <div ref={box} className={full ? 'grid items-start justify-items-center' : 'contents'} style={full ? { transform: `scale(${scale})` } : undefined}>
          <StillPaper outside={{ kind: piece.paper, cover: piece.cover ?? '', seal: piece.seal, wear: piece.wear }} sealed={piece.writing === null} dictionary={dictionary}>
            {piece.writing && <Writing piece={piece} writing={piece.writing} dictionary={dictionary} />}
          </StillPaper>
        </div>
      </div>
    </div>
  );
}

function Writing({ piece, writing, dictionary }: { piece: PaperPiece; writing: NonNullable<PaperPiece['writing']>; dictionary: ReturnType<typeof getTranslations> }) {
  const { page, count, paper, seal, broken } = piece;
  const { text, puzzle, kicker, goals, reward, ...rest } = writing;
  const q = dictionary.quests;
  // The writing holds only what stands on this page: for the ink it is always the last one
  const pages = [...Array.from({ length: page }, () => ''), text];
  return (
    <div className="space-y-4">
      {kicker && page === 0 && <p className="realm-paper__kicker text-center">{kicker}</p>}
      <DocumentInk outside={{ kind: paper, ...(seal && page === count - 1 ? { seal } : {}) }} inside={{ ...rest, pages, ...(puzzle ? { puzzle: { plainFor: [] } } : {}) }} page={page} broken={broken} dictionary={dictionary} />
      {goals && (
        <section>
          <h3>{q.objectives}</h3>
          <ul className="realm-table-paper__goals realm-paper__text">
            {goals.map((goal, index) => (
              <li key={index}>
                <Icon name={GOAL_ICONS[goal.state]} aria-label={q.objectiveStates[goal.state]} />
                <span className={goal.state === 'open' ? undefined : 'line-through'}>{goal.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {reward && (
        <section>
          <h3>{q.reward}</h3>
          <p className="realm-paper__text whitespace-pre-line">{reward}</p>
        </section>
      )}
    </div>
  );
}
