/**
 * A paper as somebody sees it who may not read it yet (plan
 * 20261221_plan_next_stage/07, phase 3): a sealed envelope, or the sheet of
 * its kind with strokes in place of the writing. The strokes are the same for
 * every paper of a kind, so they tell nothing about its text. Loaded late with
 * the styles of the papers.
 */
import WaxSeal from '../base/WaxSeal';
import type { PaperLook } from '../../lib/campaign/paperLook';
import styles from '../../styles/documents.late.css?url';

export { styles };

/** Lengths of the strokes in percent */
const STROKES: Record<PaperLook['kind'], readonly number[]> = {
  letter: [55, 96, 90, 97, 40],
  note: [50, 92, 78, 60],
  notice: [60, 95, 88, 70],
  wanted: [70],
  charter: [50, 96, 92, 60],
  deed: [50, 94, 90, 60],
  page: [94, 97, 90, 96, 93, 60],
  receipt: [50, 95, 95, 95, 60],
  picture: [],
};

export default function OutsidePaper({ look: { kind, seal, sealed }, title }: { look: PaperLook; title?: string }) {
  const wax = (
    <span className="realm-qp__seal">
      <WaxSeal color={seal} />
    </span>
  );
  if (sealed) {
    return (
      <span className="realm-qp realm-qp--sealed realm-qp--outside">
        <span className="realm-qp__envelope block">
          <b className="realm-paper__pocket" />
          <b className="realm-paper__flap--down" />
          {wax}
        </span>
      </span>
    );
  }
  return (
    <span className={`realm-qp realm-qp--${kind} realm-qp--outside ${kind === 'note' ? 'realm-qp--torn-0' : ''}`}>
      <span className="realm-qp__sheet block">
        {(kind === 'wanted' || kind === 'picture') && <span className="realm-qp__cloth" />}
        {title && <span className="realm-qp__title realm-qp__title--tiny">{title}</span>}
        {STROKES[kind].slice(title ? 1 : 0).map((width, index) => (
          <i key={index} className="realm-qp__stroke" style={{ width: `${width}%` }} />
        ))}
        {seal && kind !== 'picture' && wax}
      </span>
    </span>
  );
}
