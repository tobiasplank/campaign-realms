/**
 * The table over the whole screen: as a dialog over the page, or as the page
 * of its own for a television beside the players (`/table?view=screen`),
 * which has no controls. Behind everything the beam of the abandoned stage
 * fades into the ground of the theme; the sign hangs there until something is
 * presented, and small below stand the seal and the campaign's name.
 */
import { useEffect, useRef } from 'react';
import Artwork from '../base/Artwork';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import { SEAL, SEAL_VIEW_BOX } from '../../lib/brand/seal';
import type { Identity } from '../../lib/crypto/identity';
import type { Shown } from '../../lib/presentation/piece';
import StageView from './StageView';
import TableSign from './TableSign';
import { useTable } from './useTable';
import { useViewers } from './useViewers';
import '../../styles/table.css';

const leave = () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
};

/** `piece` is undefined while nobody knows yet what lies there: then only the ground shows */
function Scene({ piece, campaign, lang, still }: { piece: Shown | null | undefined; campaign: string; lang: Locale; still?: boolean }) {
  const t = getTranslations(lang).presentation;
  return (
    <>
      <div className="realm-table-screen__ground" data-quiet={piece ? true : undefined}>
        <Artwork id="place-empty-stage" eager sizes="max(min(100vw, 200dvh), 75dvh)" />
      </div>
      {piece !== undefined && <TableSign as="h1" title={t.empty.title} text={t.empty.playerText} gone={piece !== null} />}
      {piece && <StageView piece={piece} lang={lang} full still={still} />}
      <p className="realm-table-screen__name" data-quiet={piece ? true : undefined}>
        <svg viewBox={SEAL_VIEW_BOX} className="realm-brand-seal" aria-hidden="true">
          {SEAL.map(({ d, tone, transform }) => (
            <path key={tone + d} data-tone={tone} fillRule="evenodd" transform={transform} d={d} />
          ))}
        </svg>
        <span>{campaign}</span>
      </p>
    </>
  );
}

export function FullTable({ piece, campaign, lang, onClose }: { piece: Shown | null; campaign: string; lang: Locale; onClose: () => void }) {
  const t = getTranslations(lang).presentation;
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    dialog.current?.showModal();
    // The box inside goes full screen: the whole page would come to lie over
    // the dialog, and a dialog itself is refused. Phones without full screen
    // still get the dialog over everything.
    void box.current?.requestFullscreen?.().catch(() => undefined);
    // Escape leaves full screen first; the dialog goes with it
    const changed = () => {
      if (!document.fullscreenElement) close.current();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      leave();
    };
  }, []);
  return (
    <dialog ref={dialog} aria-label={t.pill.label} onCancel={onClose}>
      <div ref={box} className="realm-table-screen">
        <Scene piece={piece} campaign={campaign} lang={lang} />
        <button type="button" className="realm-table-screen__close" aria-label={t.leaveFullscreen} title={t.leaveFullscreen} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
    </dialog>
  );
}

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Its title, which the server knows */
  campaign: string;
}

export default function TableScreen(props: Props) {
  return (
    <main className="realm-table-screen">
      <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
        {(identity) => <Screen {...props} identity={identity} />}
      </IdentityGate>
    </main>
  );
}

function Screen({ campaignId, campaign, identity, lang }: Props & { identity: Identity }) {
  const t = getTranslations(lang).presentation;
  const { table, failed } = useTable(campaignId, identity, false);
  useViewers(campaignId);
  if (failed || (table && !table.stage)) return <p>{failed ? t.loadFailed : t.locked}</p>;
  return <Scene piece={table?.stage?.shown} campaign={campaign} lang={lang} still />;
}
