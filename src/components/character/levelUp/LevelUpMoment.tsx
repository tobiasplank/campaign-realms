/**
 * The celebration of a new level: broad strokes give the painting free, a
 * coin turns from the old level to the new one, below it what is new in one
 * line and the way into the level-up wizard. A press anywhere shows the end of
 * the movement (usePlay.ts).
 * A native <dialog> of its own over the whole window, because `Dialog` has a
 * title bar and a panel.
 */
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/levelUpMoment';
import '../../../i18n/parts/vocabulary';
import { levelUpNews } from '../../../lib/characters/levelUpMoment';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import Artwork from '../../base/Artwork';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { featureName, type RulesLabels } from '../labels';
import styles from '../../../styles/level-up.late.css?url';
import { openModal, ownCancel } from '../../../lib/ui/modal';
import LevelCoin from './LevelCoin';
import { usePlay } from './usePlay';

export { styles };

interface Props {
  name: string;
  build: CharacterBuild;
  /** The level the character reached, or the next one where players level up freely */
  level: number;
  /** What brought the level; null where players level up freely */
  earned: 'xp' | 'granted' | null;
  /** The level-up wizard */
  href: string;
  content: RulesContent;
  labels: RulesLabels;
  lang: Locale;
  onClose: () => void;
  onFailed: () => void;
}

/** More than this and the rest is only counted */
const NEWS_MAX = 4;

/** The strokes over the painting */
const STROKES = [0, 1, 2, 3, 4, 5];

export default function LevelUpMoment({ name, build, level, earned, href, content, labels, lang, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { play, skip } = usePlay(dialog);
  const dictionary = getTranslations(lang);
  const t = dictionary.levelUpMoment;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element) {
      openModal(element);
      // Focusing the button may have scrolled the top out of a small window
      element.scrollTop = 0;
    }
    // Closed before it leaves the page, so the focus goes back
    return () => element?.close();
  }, []);

  const news = useMemo(() => {
    const { features, dice, proficiency } = levelUpNews(build, level, content);
    const lines = [
      ...features.map((feature) => featureName(feature, content, labels)),
      ...dice.map((entry) => formatMessage(t.value, { label: labels.text(entry.name), value: entry.dice.replace('d', dictionary.statBlock.die) })),
      ...(proficiency === null ? [] : [formatMessage(t.value, { label: dictionary.levelUp.levelStep.values['proficiency-bonus'], value: labels.modifier(proficiency) })]),
    ];
    const unique = [...new Set([...lines, t.hitPoints])];
    const shown = unique.length > NEWS_MAX ? [...unique.slice(0, NEWS_MAX - 1), formatMessage(t.more, { count: unique.length - NEWS_MAX + 1 })] : unique;
    return new Intl.ListFormat(lang).format(shown);
  }, [build, level, content, labels, lang, t, dictionary]);

  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a press only shows the end of the movement; every button works while it moves
    <dialog ref={dialog} className="realm-level-up" data-play={play} aria-labelledby="realm-level-up-title" onClose={onClose} onCancel={ownCancel(onClose)} onClick={skip}>
      <div className="realm-level-up__picture" aria-hidden="true">
        <Artwork id="event-level-up" eager sizes="(min-width: 800px) 80vw, 170vw" className="realm-level-up__art" />
        <span className="realm-level-up__light" />
        {STROKES.map((stroke) => (
          <i key={stroke} className="realm-level-up__stroke" style={{ '--at': stroke } as CSSProperties} />
        ))}
      </div>
      <Button icon="close" className="realm-level-up__close" aria-label={dictionary.ui.close} onClick={onClose} />
      <div className="realm-level-up__body">
        <LevelCoin from={build.level} to={level} />
        <h2 id="realm-level-up-title" className="realm-level-up__title">
          {formatMessage(earned ? t.reached : t.next, { level })}
        </h2>
        <p className="realm-level-up__line">{formatMessage(earned === 'xp' ? t.byXp : t.ready, { name })}</p>
        <p className="realm-level-up__line">
          <Icon name="sparkles" className="text-gold" />
          {formatMessage(t.news, { list: news })}
        </p>
        <div className="realm-level-up__go">
          {/* Closed before the page goes: the browser may keep it and show it again on the way back */}
          <a className="realm-btn realm-btn--primary realm-btn--lg" href={href} onClick={() => dialog.current?.close()}>
            {t.now}
          </a>
          <Button onClick={onClose}>{t.later}</Button>
        </div>
      </div>
    </dialog>
  );
}
