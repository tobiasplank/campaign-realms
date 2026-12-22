/**
 * The papers a dialog can show (plan 20261221_plan_next_stage/02, 6.1), one
 * small component each with the parts its opening moves: the scroll of a
 * charter, a notice on its nail, a wanted poster with dust, a folded letter
 * in its envelope, a crumpled note, and the two sealed ones that stay
 * closed. The keyframes live in `src/styles/paper.css`.
 */
import type { ReactNode } from 'react';
import WaxSeal from '../base/WaxSeal';
import type { OpenPaperLook, PaperLook } from '../../lib/paper/play';

interface PaperProps {
  /** The close button, fixed at the corner of the sheet */
  close: ReactNode;
  /** Over the edge of the sheet (the tear of a failed quest) */
  edge?: ReactNode;
  children: ReactNode;
}

function Sheet({ paper, close, edge, children, over }: PaperProps & { paper: OpenPaperLook; over?: ReactNode }) {
  return (
    <div className="realm-paper__body">
      <div className="realm-paper__sheet" data-paper={paper}>
        {/* First in reading and focus order, like every dialog's close button */}
        {close}
        <div className="realm-paper__scroll">{children}</div>
        <i className="realm-mark-old" aria-hidden="true" />
      </div>
      {edge}
      {over}
    </div>
  );
}

function Rods() {
  return (
    <>
      <div className="realm-paper__rod realm-paper__rod--top" aria-hidden="true">
        <i />
      </div>
      <div className="realm-paper__rod realm-paper__rod--bottom" aria-hidden="true">
        <i />
      </div>
    </>
  );
}

const Seal = ({ blue = false, className }: { blue?: boolean; className: string }) => (
  <span className={`realm-paper__seal ${className}`} aria-hidden="true">
    {blue ? <WaxSeal fill="#1f3f7a" mark="#5d86cf" /> : <WaxSeal />}
  </span>
);

function Charter(props: PaperProps) {
  return (
    <>
      <Sheet paper="charter" {...props} />
      <Rods />
      <Seal className="realm-paper__seal--middle" />
    </>
  );
}

function Notice(props: PaperProps) {
  return (
    <>
      <Sheet paper="notice" {...props} />
      <span className="realm-paper__nail" aria-hidden="true" />
    </>
  );
}

/**
 * Puffs at even distances around the whole sheet, each drifting straight
 * away from its edge. Reach and size vary in a fixed pattern, so that no two
 * neighbours fly alike.
 */
const DUST = (() => {
  const WIDTH = 25;
  const HEIGHT = 36;
  const STEP = 3.05;
  const DRIFT = 4.4;
  const REACH = [1, 1.3, 0.85, 1.15, 0.95, 1.4, 1.05];
  const GROW = [1.35, 1.6, 1.25, 1.5, 1.7];
  const puffs: React.CSSProperties[] = [];
  const puff = (x: number, y: number, dx: number, dy: number) => {
    const reach = REACH[puffs.length % REACH.length];
    puffs.push({ left: `${x}%`, top: `${y}%`, '--dx': `${dx * reach}rem`, '--dy': `${dy * reach}rem`, '--grow': GROW[puffs.length % GROW.length] } as React.CSSProperties);
  };
  const lean = (at: number) => ((at - 50) / 50) * 2.6;
  const along = (length: number, place: (at: number) => void) => {
    const count = Math.round(length / STEP);
    for (let index = 0; index < count; index++) place(((index + 0.5) / count) * 100);
  };
  along(WIDTH, (x) => {
    puff(x, 0, lean(x), -DRIFT);
    puff(x, 100, lean(x), DRIFT);
  });
  along(HEIGHT, (y) => {
    puff(0, y, -DRIFT, lean(y));
    puff(100, y, DRIFT, lean(y));
  });
  return puffs;
})();

function Wanted(props: PaperProps) {
  return (
    <>
      <div className="realm-paper__dust" aria-hidden="true">
        {DUST.map((style, index) => (
          <i key={index} style={style} />
        ))}
      </div>
      <Sheet paper="wanted" {...props} />
    </>
  );
}

/** The front of an envelope: pocket, flap and blue seal */
const EnvelopeFront = () => (
  <>
    <b className="realm-paper__pocket" />
    <b className="realm-paper__flap realm-paper__flap--down" />
    <Seal blue className="realm-paper__seal--envelope" />
  </>
);

function Letter(props: PaperProps) {
  return (
    <>
      <div className="realm-paper__envelope realm-paper__envelope--back" aria-hidden="true">
        <b className="realm-paper__flap realm-paper__flap--up" />
      </div>
      <Sheet
        paper="letter"
        {...props}
        over={
          <>
            <i className="realm-paper__crease realm-paper__crease--upper" aria-hidden="true" />
            <i className="realm-paper__crease realm-paper__crease--lower" aria-hidden="true" />
            <i className="realm-paper__third realm-paper__third--lower" aria-hidden="true" />
            <i className="realm-paper__third realm-paper__third--upper" aria-hidden="true" />
          </>
        }
      />
      <div className="realm-paper__envelope" aria-hidden="true">
        <EnvelopeFront />
      </div>
    </>
  );
}

/** Facets of the crumpled note: points, light or shadow, strength */
const FACETS: readonly [string, 'light' | 'dark', number][] = [
  ['0,0 38,0 27,31', 'dark', 0.16],
  ['38,0 72,0 55,24 27,31', 'light', 0.35],
  ['72,0 100,0 100,34 80,38 55,24', 'dark', 0.2],
  ['0,0 27,31 14,55 0,48', 'light', 0.28],
  ['27,31 55,24 48,58 14,55', 'dark', 0.1],
  ['55,24 80,38 48,58', 'light', 0.42],
  ['80,38 100,34 100,70 74,66', 'light', 0.22],
  ['80,38 74,66 48,58', 'dark', 0.22],
  ['0,48 14,55 22,82 0,100', 'dark', 0.2],
  ['14,55 48,58 22,82', 'light', 0.36],
  ['48,58 74,66 60,100 34,100 22,82', 'dark', 0.13],
  ['74,66 100,70 100,100 60,100', 'dark', 0.24],
  ['22,82 34,100 0,100', 'light', 0.3],
];

function Note(props: PaperProps) {
  return (
    <Sheet
      paper="note"
      {...props}
      over={
        <>
          <i className="realm-paper__blank" aria-hidden="true" />
          <svg className="realm-paper__facets" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {FACETS.map(([points, side, strength]) => (
              <polygon key={points} points={points} className={`realm-paper__facet--${side}`} fillOpacity={strength} />
            ))}
          </svg>
        </>
      }
    />
  );
}

/** Someone else's letter: the envelope turns from its address to its seal and stays closed */
function SealedLetter({ close, children }: PaperProps) {
  return (
    <>
      {close}
      <div className="realm-paper__turn" aria-hidden="true">
        <div className="realm-paper__face">
          <div className="realm-paper__envelope realm-paper__envelope--still">
            <EnvelopeFront />
          </div>
        </div>
        {/* The address is only a scrawl: nobody learns whom the letter is for */}
        <div className="realm-paper__face realm-paper__face--back">
          <i />
          <i />
        </div>
      </div>
      <div className="realm-paper__sealtext">{children}</div>
    </>
  );
}

/** Someone else's charter: the roll wants to open, the seal holds it */
function SealedCharter({ close, children }: PaperProps) {
  return (
    <>
      {close}
      <div className="realm-paper__roll" aria-hidden="true">
        <i className="realm-paper__strip" />
        <Rods />
        <span className="realm-paper__holdseal">
          <Seal className="" />
          <i className="realm-paper__glint" />
        </span>
      </div>
      <div className="realm-paper__sealtext">{children}</div>
    </>
  );
}

export const PAPERS: Record<PaperLook, (props: PaperProps) => ReactNode> = {
  charter: Charter,
  notice: Notice,
  wanted: Wanted,
  letter: Letter,
  note: Note,
  sealed: SealedLetter,
  'sealed-charter': SealedCharter,
};
