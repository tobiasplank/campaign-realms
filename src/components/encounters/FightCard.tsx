/**
 * A fight as a card (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 3): prepared, running, paused and ended fights share this one
 * layout. The strongest opponent stands on the right and fades out under
 * the text; without a picture, while no opponent is known or where the member
 * turned pictures off, a silhouette stands there.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../base/Icon';
import { usePortraitUrl } from '../character/usePortraitUrl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { artPicturePath, isDefaultPicture } from '../../lib/srd/pictureKinds';
import { usePicturesEnded, useSrdPicture, useSrdPictures, useStoredPicture } from '../../lib/srd/useSrdPicture';
import type { FightOutcome } from '../../lib/encounters/card';
import type { CombatantImage } from '../../lib/encounters/events';
import type { Combatant } from '../../lib/encounters/state';
import type { ImageCrop } from '../../lib/images/crop';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar, { fogArtOf } from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

export type FightStatus = 'running' | 'paused' | 'prepared' | 'played' | FightOutcome;

export const STATUS_ICONS: Record<FightStatus, IconName> = { running: 'swords', paused: 'circle-pause', prepared: 'list-checks', played: 'check-circle', victory: 'crown', defeat: 'skull', draw: 'handshake', pursuit: 'footprints' };

/** A fight's state or result as a tag */
export function FightTag({ status, dictionary }: { status: FightStatus; dictionary: TranslationDictionary }) {
  return (
    <span className="realm-fight-tag" data-status={status}>
      <Icon name={STATUS_ICONS[status]} />
      {dictionary.encounters.card.status[status]}
    </span>
  );
}

/** DM roles: nobody has handed out or skipped what this fight gave */
export function RewardTag({ dictionary }: { dictionary: TranslationDictionary }) {
  return (
    <span className="realm-fight-tag" data-status="reward">
      <Icon name="gift" />
      {dictionary.encounters.reward.open}
    </span>
  );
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
  <span className="realm-fight-card__unknown">
    <Icon name="emblem-silhouette" className="h-full w-full" />
  </span>
);

/** The party's faces and how many stand against it */
export function FightSides({ party, opponents, unknown, portraits, dictionary }: { party: readonly Pick<Combatant, 'pid' | 'name' | 'kind' | 'side' | 'characterId' | 'health'>[]; opponents: number; unknown: boolean; portraits: ReadonlyMap<string, CharacterPicture>; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.card;
  const against = unknown ? t.against.unknown : opponents === 0 ? t.against.none : opponents === 1 ? t.against.one : formatMessage(t.against.many, { count: opponents });
  return (
    <div className="realm-fight-card__sides">
      {party.length > 0 && (
        <span className="realm-fight-card__faces" title={party.map((item) => item.name).join(', ')}>
          {party.slice(0, FACES).map((item) => (
            <CombatantAvatar key={item.pid} combatant={{ ...item, image: null }} portraits={portraits} size="sm" sheetOf={item.name} />
          ))}
          <span className="sr-only">{formatMessage(t.party, { names: party.map((item) => item.name).join(', ') })}</span>
        </span>
      )}
      {party.length > FACES && <span className="text-xs text-fg-secondary">+{party.length - FACES}</span>}
      <span className="text-xs text-fg-secondary">{against}</span>
    </div>
  );
}
const FACES = 5;

interface FightCardProps {
  id?: string;
  dictionary: TranslationDictionary;
  /** Null for a past fight without a report */
  status: FightStatus | null;
  title: string;
  /** Beside the tag, e.g. the AI mark */
  marks?: ReactNode;
  place?: ReactNode;
  /** One line each, e.g. the round and the date */
  meta: readonly ReactNode[];
  /** The opponent on the picture; null shows a silhouette, undefined nothing yet */
  image: CombatantImage | null | undefined;
  sides: ReactNode;
  actions?: ReactNode;
  /** Under the card's content, over its full width: a question or a form */
  children?: ReactNode;
  /** The running fight across the page */
  wide?: boolean;
}

export default function FightCard({ id, dictionary, status, title, marks, place, meta, image, sides, actions, children, wide = false }: FightCardProps) {
  // Every card asks, whoever stands on it ([SEC-1])
  const pictures = useSrdPictures('wide');
  useSrdPictures('art');
  const silhouette = image === null || (image !== undefined && !('portrait' in image) && !pictures);
  return (
    <article id={id} className="realm-fight-card realm-surface" data-wide={wide || undefined} data-status={status ?? undefined}>
      <div className="realm-fight-card__picture" aria-hidden="true">
        {silhouette ? <Silhouette /> : image && <OpponentPicture image={image} />}
      </div>
      <div className="realm-fight-card__body">
        <div className="flex flex-wrap items-center gap-2">
          {status && <FightTag status={status} dictionary={dictionary} />}
          {marks}
        </div>
        <div className="realm-fight-card__text">
          <h3 className={`break-words font-serif font-bold leading-tight text-heading ${wide ? 'text-2xl' : 'text-xl'}`}>{title}</h3>
          {place && (
            <p className="flex items-start gap-1.5 text-xs text-fg-secondary">
              <Icon name="map-pin" className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{place}</span>
            </p>
          )}
          {meta.map((line, index) => (
            <p key={index} className="text-xs text-fg-secondary">
              {line}
            </p>
          ))}
        </div>
        {sides}
        {actions && <div className="realm-fight-card__actions">{actions}</div>}
      </div>
      {children && <div className="realm-fight-card__below">{children}</div>}
    </article>
  );
}
