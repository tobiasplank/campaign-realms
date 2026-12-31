/**
 * "Done": the character with its new level, once the level up is saved
 * (redesign, step 17). Two strokes in the colors of class and background
 * (strokes.ts) stand behind the portrait, the coin turns to the new level, the values count up and the new things turn over. A press
 * anywhere shows the end of the movement (usePlay.ts); closing leads to the
 * sheet.
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import { formatMessage } from '../../../lib/ui/format';
import { openModal, ownCancel } from '../../../lib/ui/modal';
import styles from '../../../styles/level-up.late.css?url';
import Button from '../../base/Button';
import PortraitImage from '../PortraitImage';
import { gainPicture } from './GainList';
import { countOf, isLong, type Gain, type ValueChange } from './gains';
import LevelCoin from './LevelCoin';
import { usePlay } from './usePlay';

export { styles };

/** More than these are only counted */
const VALUES_MAX = 6;
const GAINS_MAX = 2;

interface Props {
  name: string;
  portrait: PortraitRef | null;
  art?: string;
  /** Colors of the strokes; null for gold */
  strokes: readonly [string | null, string | null];
  /** Species and classes */
  line: string;
  from: number;
  to: number;
  values: readonly ValueChange[];
  gains: readonly Gain[];
  content: RulesContent;
  pictured: boolean;
  lang: Locale;
  onClose: () => void;
}

const at = (index: number) => ({ '--at': index }) as CSSProperties;

export default function LevelUpDone({ name, portrait, art, strokes, line, from, to, values, gains, content, pictured, lang, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { play, skip } = usePlay(dialog);
  const t = getTranslations(lang).levelUp;
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element) {
      openModal(element);
      // Focusing the button may have scrolled the top out of a small window
      element.scrollTop = 0;
    }
    return () => element?.close();
  }, []);
  const moreValues = values.length - VALUES_MAX;
  const moreGains = gains.length - GAINS_MAX;
  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a press only shows the end of the movement; the button works while it moves
    <dialog ref={dialog} className="realm-level-up realm-level-done" data-play={play} aria-labelledby="realm-level-done-title" onClose={onClose} onCancel={ownCancel(onClose)} onClick={skip}>
      <div className="realm-level-done__inner">
        <div className="realm-level-done__portrait">
          {strokes.map((color, index) => (
            <i key={index} style={color ? ({ '--stroke': color } as CSSProperties) : undefined} />
          ))}
          <PortraitImage portrait={portrait} art={art} alt="" className="realm-art" />
          <LevelCoin from={from} to={to} />
        </div>
        <div className="realm-level-done__words">
          <h2 id="realm-level-done-title" className="realm-level-up__title">
            {formatMessage(t.done.title, { name, level: to })}
          </h2>
          <p className="realm-level-done__line">{line}</p>
          <dl className="realm-list-rule realm-level-done__values">
            {values.slice(0, VALUES_MAX).map((value, index) => {
              const count = countOf(value);
              return (
                <div key={value.label} style={at(index)} data-long={isLong(value) || undefined}>
                  <dt>{value.label}</dt>
                  <dd>
                    <span className="sr-only">{formatMessage(t.from, { before: value.before, after: value.after })}</span>
                    <span aria-hidden="true">{value.before}</span>
                    <b aria-hidden="true">
                      {count ? (
                        <>
                          {count.sign}
                          <i className="realm-count" style={{ '--from': count.from, '--to': count.to } as CSSProperties} />
                        </>
                      ) : (
                        value.after
                      )}
                    </b>
                  </dd>
                </div>
              );
            })}
          </dl>
          {moreValues > 0 && <p className="realm-level-done__more">{formatMessage(t.done.more, { count: moreValues })}</p>}
          {gains.length > 0 && (
            <ul className="realm-level-done__gains">
              {gains.slice(0, GAINS_MAX).map((gain, index) => (
                <li key={gain.key} style={at(index)}>
                  {gainPicture(gain, content, pictured)}
                  <span className="min-w-0">
                    <b className="realm-level-gains__name">{gain.name}</b>
                    <span className="realm-level-gains__kind">{gain.kind}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {moreGains > 0 && <p className="realm-level-done__more">{formatMessage(t.done.more, { count: moreGains })}</p>}
          <div className="realm-level-done__go">
            <Button variant="primary" onClick={onClose}>
              {t.done.toSheet}
            </Button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
