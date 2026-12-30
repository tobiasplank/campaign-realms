/**
 * A fight as a row (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 3; redesign, stage 7): prepared, running, paused and ended fights
 * share this one layout. The strongest opponent stands on the picture;
 * without one, while no opponent is known or where the member turned pictures
 * off, a silhouette stands there. The row stands in a list with the classes
 * `FIGHT_LIST`.
 */
import { Fragment, type ReactNode } from 'react';
import Icon, { type IconName } from '../base/Icon';
import { usePortraitUrl } from '../character/usePortraitUrl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { artPicturePath, isDefaultPicture } from '../../lib/srd/pictureKinds';
import { usePicturesEnded, useSrdPicture, useSrdPictures, useStoredPicture } from '../../lib/srd/useSrdPicture';
import type { CardSides, FightOutcome } from '../../lib/encounters/card';
import type { CombatantImage } from '../../lib/encounters/events';
import type { ImageCrop } from '../../lib/images/crop';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar, { fogArtOf } from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

export type FightStatus = 'running' | 'paused' | 'prepared' | 'played' | FightOutcome;

export const STATUS_ICONS: Record<FightStatus, IconName> = { running: 'swords', paused: 'circle-pause', prepared: 'list-checks', played: 'check-circle', victory: 'crown', defeat: 'skull', draw: 'handshake', pursuit: 'footprints' };

/** What a word about the state looks like; the others stand in the ink */
const LOUD: Partial<Record<FightStatus, string>> = { running: 'font-bold text-gold', victory: 'font-bold text-gold', defeat: 'font-bold text-danger' };

/** Classes of a list of fights */
export const FIGHT_LIST = 'realm-surface realm-list-rule realm-picture-rows realm-fights';

/** How many stand against the party */
export function againstText(opponents: number, unknown: boolean, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.card.against;
  return unknown ? t.unknown : opponents === 0 ? t.none : opponents === 1 ? t.one : formatMessage(t.many, { count: opponents });
}

/** Heads sit in the upper part of the square pictures; the painted fog figures stand a little lower */
const FOCUS = { picture: 25, art: 35 };

/** How far down the crop of a picture lies, in percent for `object-position` */
function focusOf(crop: ImageCrop | undefined): number {
  if (!crop || crop.height >= 1) return FOCUS.picture;
  return Math.round(Math.min(1, Math.max(0, crop.y / (1 - crop.height))) * 100);
}

function OpponentPicture({ image }: { image: CombatantImage }) {
  const portraitUrl = usePortraitUrl('portrait' in image ? image.portrait : null);
  const { path: srd, src: srdUrl, crop } = useStoredPicture('wide', 'srd' in image ? image : null);
  // Default pictures are painted wide for the card, the creature on the right; lists show a square of them
  const wide = srd !== null && isDefaultPicture(srd);
  const art = fogArtOf(image);
  const artUrl = useSrdPicture('art', art && artPicturePath(art));
  const ended = usePicturesEnded(srd !== null ? 'wide' : 'art');
  const src = srd !== null ? srdUrl : 'art' in image ? artUrl : portraitUrl;
  if (src) return <img src={src} alt="" loading="lazy" decoding="async" data-side={wide ? 'right' : undefined} style={{ '--fight-focus': `${art ? FOCUS.art : focusOf('portrait' in image ? image.portrait.crop : crop)}%` } as React.CSSProperties} />;
  // Nothing while it loads; the silhouette once it is clear that no picture comes
  return ended && !('portrait' in image) ? <Silhouette /> : null;
}

const Silhouette = () => (
  <span className="realm-fight-picture__unknown">
    <Icon name="emblem-silhouette" className="h-full w-full" />
  </span>
);

/** How many of the party show their face */
const FACES = 5;

/** The party's faces, where the row has room for them; each opens its sheet */
function Faces({ party, portraits, dictionary }: { party: CardSides['party']; portraits: ReadonlyMap<string, CharacterPicture>; dictionary: TranslationDictionary }) {
  if (party.length === 0) return null;
  return (
    <span className="realm-fights__party">
      {party.slice(0, FACES).map((item) => (
        <CombatantAvatar key={item.pid} combatant={{ ...item, image: null }} portraits={portraits} size="sm" sheetOf={item.name} />
      ))}
      {party.length > FACES && <span className="text-xs text-fg-secondary">{`+${party.length - FACES}`}</span>}
      <span className="sr-only">{formatMessage(dictionary.encounters.card.party, { names: party.map((item) => item.name).join(', ') })}</span>
    </span>
  );
}

interface FightRowProps {
  id?: string;
  dictionary: TranslationDictionary;
  /** The state or result in a word; left out where the list says it */
  status?: FightStatus | null;
  title: string;
  /** The line below the name, joined with commas, e.g. the round */
  facts?: readonly ReactNode[];
  /** The quiet line below, joined with commas, e.g. the date */
  meta?: readonly ReactNode[];
  /** After the words, e.g. the AI mark */
  marks?: ReactNode;
  /** The opponent on the picture; null shows a silhouette, undefined nothing yet */
  image: CombatantImage | null | undefined;
  /** The characters who fight in it */
  party?: CardSides['party'];
  portraits?: ReadonlyMap<string, CharacterPicture>;
  /** What the words and the picture open */
  href?: string;
  onOpen?: () => void;
  /** What `onOpen` shows; a dialog unless named */
  opens?: 'dialog' | 'page';
  /** What happens with it, at the end of the row */
  actions?: ReactNode;
  /** Below the row over its full width: a question or a note */
  children?: ReactNode;
}

const Line = ({ parts, className }: { parts: readonly ReactNode[]; className: string }) =>
  parts.length > 0 && (
    <span className={className}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ', '}
          {part}
        </Fragment>
      ))}
    </span>
  );

export default function FightRow({ id, dictionary, status = null, title, facts = [], meta = [], marks, image, party, portraits, href, onOpen, opens = 'dialog', actions, children }: FightRowProps) {
  // Every row asks, whoever stands on it ([SEC-1])
  const pictures = useSrdPictures('wide');
  useSrdPictures('art');
  const silhouette = image === null || (image !== undefined && !('portrait' in image) && !pictures);
  const words = (
    <>
      <span className="realm-picture-rows__picture realm-picture-rows__picture--large realm-fight-picture" aria-hidden="true">
        {silhouette ? <Silhouette /> : image && <OpponentPicture image={image} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="realm-picture-rows__name">{title}</span>
        <Line className="block text-xs leading-snug" parts={[...(status ? [<span key="status" className={LOUD[status]}>{dictionary.encounters.card.status[status]}</span>] : []), ...facts]} />
        <Line className="realm-picture-rows__detail" parts={meta} />
      </span>
    </>
  );
  return (
    <li id={id} className="realm-fights__entry">
      {href !== undefined ? (
        <a href={href} className="realm-picture-rows__link">
          {words}
        </a>
      ) : onOpen ? (
        <button type="button" className="realm-picture-rows__link" aria-haspopup={opens === 'dialog' ? 'dialog' : undefined} onClick={onOpen}>
          {words}
        </button>
      ) : (
        <div className="realm-picture-rows__link">{words}</div>
      )}
      {party && portraits && <Faces party={party} portraits={portraits} dictionary={dictionary} />}
      {marks}
      {actions}
      {children && <div className="realm-fights__below">{children}</div>}
    </li>
  );
}
