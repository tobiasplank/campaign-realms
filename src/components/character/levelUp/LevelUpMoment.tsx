/**
 * The celebration of a new level: the painting, the level in a gold ring,
 * what is new in one line, and the way into the level-up wizard. Rays and
 * sparks play behind it; with reduced motion they stay away.
 * A native <dialog> of its own over the whole window, because `Dialog` has a
 * title bar and no room for what plays around its panel.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/levelUpMoment';
import '../../../i18n/parts/vocabulary';
import { levelUpNews } from '../../../lib/characters/levelUpMoment';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { centerInk } from '../../../lib/ui/inkCenter';
import Artwork from '../../base/Artwork';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { featureName, type RulesLabels } from '../labels';
import styles from '../../../styles/level-up.late.css?url';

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

/** Places, sizes and starts of the sparks: spread by the golden angle, the same every time */
const SPARKS = Array.from({ length: 36 }, (_, index) => ({
  left: `${((index * 61.8) % 100).toFixed(1)}%`,
  top: `${((index * 38.2 + (index % 7) * 9) % 100).toFixed(1)}%`,
  '--spark-size': `${2 + (index % 5)}px`,
  '--spark-start': `${-((index * 0.73) % 6).toFixed(2)}s`,
}));

export default function LevelUpMoment({ name, build, level, earned, href, content, labels, lang, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const figure = useRef<HTMLSpanElement>(null);
  const dictionary = getTranslations(lang);
  const t = dictionary.levelUpMoment;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Closed before it leaves the page, so the focus goes back
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (figure.current) void centerInk(figure.current);
  }, [level]);

  const news = useMemo(() => {
    const { features, dice, proficiency } = levelUpNews(build, level, content);
    const lines = [
      ...features.map((feature) => featureName(feature, content, labels)),
      ...dice.map((entry) => formatMessage(t.value, { label: labels.text(entry.name), value: entry.dice.replace('d', dictionary.statBlock.die) })),
      ...(proficiency === null ? [] : [formatMessage(t.value, { label: dictionary.levelUp.levelStep.values['proficiency-bonus'], value: labels.modifier(proficiency) })]),
    ];
    const unique = [...new Set(lines)];
    const shown = unique.length > NEWS_MAX ? [...unique.slice(0, NEWS_MAX - 1), formatMessage(t.more, { count: unique.length - NEWS_MAX + 1 })] : unique;
    return shown.length > 0 ? new Intl.ListFormat(lang).format(shown) : null;
  }, [build, level, content, labels, lang, t, dictionary]);

  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a click beside the panel closes too; Escape and "Later" do the same
    <dialog
      ref={dialog}
      className="realm-level-up"
      aria-labelledby="realm-level-up-title"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="realm-level-up__show" aria-hidden="true">
        <span className="realm-level-up__rays" />
        {SPARKS.map((spark) => (
          <i key={`${spark.left}${spark.top}`} className="realm-level-up__spark" style={spark} />
        ))}
      </div>
      <div className="realm-level-up__panel realm-frame realm-frame--standard">
        <Artwork id="event-level-up" eager sizes="(min-width: 32rem) 38rem, 120vw" className="realm-level-up__art" />
        <div className="realm-level-up__body">
          <div className="realm-level-up__ring" aria-hidden="true">
            <span ref={figure}>{level}</span>
          </div>
          <p className="text-sm text-fg-secondary">{formatMessage(earned === 'xp' ? t.byXp : t.ready, { name })}</p>
          <h2 id="realm-level-up-title" className="realm-level-up__title">
            {formatMessage(earned ? t.reached : t.next, { level })}
          </h2>
          {news && (
            <p className="realm-level-up__news">
              <Icon name="sparkles" className="text-gold" />
              <span>{formatMessage(t.news, { list: news })}</span>
            </p>
          )}
          {/* Closed before the page goes: the browser may keep it and show it again on the way back */}
          <a className="realm-btn realm-btn--primary realm-btn--lg realm-level-up__go" href={href} onClick={() => dialog.current?.close()}>
            <Icon name="level-up" />
            {t.now}
          </a>
          <Button variant="ghost" fullWidth className="justify-center" onClick={onClose}>
            {t.later}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
