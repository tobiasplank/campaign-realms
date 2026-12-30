/**
 * What stands in the way of the run that comes next, for whoever is on turn
 * (plan 20261221/05, phase 4, release 2; house rule): the ways past with the
 * own bonus, and an own idea a DM role answers. The roll goes with the run.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import '../../i18n/parts/chase';
import '../../i18n/parts/complications';
import '../../i18n/parts/characters';
import { damageText, wayName } from '../../lib/encounters/chaseLog';
import { IDEA_TEXT_MAX, type Way } from '../../lib/encounters/complicationEvents';
import { entryText, ideaWayOf, type OpenHurdle } from '../../lib/encounters/complications';
import type { TrackIdea } from '../../lib/encounters/stateTypes';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import TextField from '../base/TextField';
import { ActionCard } from './ActionCards';
import { ACTION_LIST } from './actionPanel';
import { signed } from './actionTexts';
import '../../styles/fight.css';

const NAMED = ['acrobatics', 'athletics', 'perception', 'survival'] as const;
const WAY_ICONS: Record<(typeof NAMED)[number], IconName> = { acrobatics: 'sparkles', athletics: 'chevron-up', perception: 'eye', survival: 'map' };
const namedOf = (way: Way) => ('skill' in way ? NAMED.find((skill) => skill === way.skill) : undefined);

type Texts = Pick<TranslationDictionary, 'chase' | 'rules'>;

/** "Acrobatics +5 against DC 12" */
const wayDetail = (way: Way, bonus: number, { chase, rules }: Texts): string =>
  formatMessage(chase.hurdle.roll, { check: wayName(way, { t: chase.log, abilities: rules.abilities, skills: rules.skills }), bonus: signed(bonus), dc: way.dc });

/** "Dodge it": what someone does to get past; `own`: the way a DM role gave an own idea */
function wayLabel(way: Way, own: boolean, { chase }: Pick<TranslationDictionary, 'chase'>): string {
  const t = chase.hurdle;
  const named = namedOf(way);
  return own ? t.idea : 'save' in way ? (way.save === 'dex' ? t.ways.dex : t.ways.save) : named ? t.ways[named] : t.ways.other;
}

/** What it is and how to get past it, on a narrow page above the choice */
export function HurdleNotice({ dictionary, lang, open }: { dictionary: TranslationDictionary; lang: Locale; open: OpenHurdle }) {
  const { chase, rules } = dictionary;
  const texts = { t: chase.log, abilities: rules.abilities, skills: rules.skills };
  return (
    <div className="realm-surface realm-chase-now">
      <Icon name="warning" className="shrink-0 text-2xl text-gold" />
      <p>
        <b className="block font-serif text-base font-medium">{open.entry ? entryText(open.entry, dictionary.complications.entries) : chase.hurdle.thrown}</b>
        <span className="text-2xs text-fg-secondary">{new Intl.ListFormat(lang, { type: 'disjunction' }).format(open.ways.map((way) => formatMessage(chase.scene.way, { check: wayName(way, texts), dc: way.dc })))}</span>
      </p>
    </div>
  );
}

interface PursuitHurdleProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  open: OpenHurdle;
  /** Which of the ways is chosen */
  way: number;
  onWay: (way: number) => void;
  bonusOf: (way: Way) => number;
  /** Who helps, by name */
  helper: string | null;
  /** The reader is the one who runs */
  you: boolean;
  /** The own idea of this round, with its answer */
  idea: TrackIdea | null;
  /** Sends an own idea; false when it could not be sent. Left out where nobody asks a DM role */
  onIdea?: (text: string) => Promise<boolean>;
  busy: boolean;
}

export default function PursuitHurdle({ dictionary, lang, open, way, onWay, bonusOf, helper, you, idea, onIdea, busy }: PursuitHurdleProps) {
  const t = dictionary.chase.hurdle;
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const { entry, ways, loss, damage } = open;
  const own = ideaWayOf(open);
  const fails = you ? t.failsYou : t.fails;
  const values = { distance: formatMeasure(loss, 'foot', lang), damage: damage ? damageText(damage, dictionary) : '' };
  const waiting = idea?.answer === null;
  const mayAsk = !!onIdea && !waiting && own === null;
  const send = async () => {
    if (await onIdea?.(text.trim())) {
      setWriting(false);
      setText('');
    }
  };

  return (
    <section className="space-y-3" aria-label={t.title}>
      <div className="space-y-1">
        <h3 className="realm-fight-heading realm-chase-hurdle__title">{t.title}</h3>
        <p className="break-words font-serif text-lg text-fg">{entry ? entryText(entry, dictionary.complications.entries) : t.thrown}</p>
      </div>
      <div className={ACTION_LIST} role="radiogroup" aria-label={you ? t.ask : t.askOther}>
        {ways.map((item, index) => {
          const named = namedOf(item);
          const icon: IconName = index === own ? 'pencil' : named ? WAY_ICONS[named] : 'shield';
          return <ActionCard key={index} radio icon={icon} label={wayLabel(item, index === own, dictionary)} detail={wayDetail(item, bonusOf(item), dictionary)} pressed={!writing && index === way} disabled={busy} onClick={() => { setWriting(false); onWay(index); }} />;
        })}
        {mayAsk && <ActionCard radio icon="pencil" label={t.idea} detail={t.ideaDetail} pressed={writing} disabled={busy} onClick={() => setWriting(true)} />}
      </div>
      <p className="text-2xs text-fg-secondary">{formatMessage(loss > 0 ? (damage ? fails.both : fails.distance) : damage ? fails.damage : fails.nothing, values)}</p>
      {helper && (
        <p className="flex items-center gap-1.5 text-sm text-fg-secondary">
          <Icon name="heart-handshake" className="shrink-0 text-gold" />
          {formatMessage(you ? t.helpedYou : t.helped, { name: helper })}
        </p>
      )}
      {you && waiting && (
        <p role="status" className="flex items-start gap-2 text-sm text-fg-secondary">
          <Icon name="hourglass" className="mt-0.5 shrink-0 text-gold" />
          {t.ideaWaits}
        </p>
      )}
      {you && idea?.answer === 'no' && !writing && (
        <p role="status" className="flex items-start gap-2 text-sm text-warning">
          <Icon name="info" className="mt-0.5 shrink-0" />
          {t.ideaNo}
        </p>
      )}
      {writing && mayAsk && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() !== '') void send();
          }}
        >
          <TextField label={t.ideaField} value={text} onChange={setText} maxLength={IDEA_TEXT_MAX} showCounter rows={2} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" icon="send" disabled={busy || text.trim() === ''}>
              {t.ideaSend}
            </Button>
            <Button onClick={() => setWriting(false)}>
              {t.ideaCancel}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
