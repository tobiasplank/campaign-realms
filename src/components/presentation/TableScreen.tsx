/**
 * The table over the whole screen, always on dark ground (user, 2026-12-26):
 * as a dialog over the page, or as the page of its own for a television
 * beside the players (`/table?view=screen`), which has no controls.
 */
import { useEffect, useRef } from 'react';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import type { Identity } from '../../lib/crypto/identity';
import type { Shown } from '../../lib/presentation/piece';
import EmptyStage from './EmptyStage';
import StageView from './StageView';
import { useTable } from './useTable';
import { useViewers } from './useViewers';
import '../../styles/table.css';

const leave = () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
};

export function FullTable({ piece, lang, onClose }: { piece: Shown | null; lang: Locale; onClose: () => void }) {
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
        {piece ? <StageView piece={piece} lang={lang} full /> : <EmptyStage full title={t.empty.title}>{t.empty.playerText}</EmptyStage>}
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

function Screen({ campaignId, identity, lang }: Props & { identity: Identity }) {
  const t = getTranslations(lang).presentation;
  const { table, failed } = useTable(campaignId, identity, false);
  useViewers(campaignId);
  const piece = table?.stage?.shown;
  if (piece) return <StageView piece={piece} lang={lang} full />;
  if (failed || (table && !table.stage)) return <p>{failed ? t.loadFailed : t.locked}</p>;
  // Dark until it is known what lies there
  return table ? <EmptyStage full title={t.empty.title}>{t.empty.playerText}</EmptyStage> : null;
}
