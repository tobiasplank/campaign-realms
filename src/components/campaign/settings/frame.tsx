/**
 * What the parts of the campaign settings share (redesign, stage 10 of plan
 * documentation/20261230_plan_redesign_foundation.md): where their buttons
 * stand (beside the title, or in a bar at the bottom on narrow windows), what
 * is not saved yet, and views within a part (a coin, a stage), which close
 * with the browser's back button as well.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import '../../../styles/campaign-setup.css';

/** What a part would lose when its reader leaves */
export interface SettingsUnit {
  changed: boolean;
  /** Resolves to whether it is saved; `next` is where the reader wants to go then */
  save: (next?: string) => Promise<boolean>;
  discard: () => void;
}

/** A view within a part, as the page's head names it on narrow windows */
export interface SettingsView {
  title: string;
  back: string;
}

interface SettingsFrame {
  wide: boolean;
  /** Beside the page's title */
  slot: HTMLElement | null;
  setUnit: (unit: SettingsUnit | null) => void;
  /** Opens a view; the browser's back button calls `close` */
  openView: (view: SettingsView, close: () => void) => void;
  closeView: () => void;
}

const FrameContext = createContext<SettingsFrame | null>(null);
export const SettingsFrameProvider = FrameContext.Provider;

export function useSettingsFrame(): SettingsFrame {
  const frame = useContext(FrameContext);
  if (!frame) throw new Error('A part of the settings stands outside of them');
  return frame;
}

/** Tells the page what is not saved, always with the newest state */
export function useSettingsUnit(unit: SettingsUnit): void {
  const { setUnit } = useSettingsFrame();
  useLayoutEffect(() => setUnit(unit));
  useEffect(() => () => setUnit(null), [setUnit]);
}

interface SettingsActionsProps {
  label: string;
  /** On narrow windows, where the title names the part */
  short?: string;
  onSave: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** The way back: discard (red) or cancel */
  other?: { label: string; onClick: () => void; danger?: boolean } | null;
}

/** The one main button of a part and the way back; nothing to save, no button */
export function SettingsActions({ label, short = label, onSave, busy = false, disabled = false, other }: SettingsActionsProps) {
  const { wide, slot } = useSettingsFrame();
  if (disabled && !busy) return null;
  const back = other && (
    <Button variant={other.danger ? 'danger' : 'ghost'} disabled={busy} onClick={other.onClick}>
      {other.label}
    </Button>
  );
  const save = (
    <Button variant="primary" busy={busy} onClick={onSave} aria-label={wide ? undefined : label}>
      {wide ? label : short}
    </Button>
  );
  if (wide) return slot && createPortal(<>{back}{save}</>, slot);
  return (
    <div className="realm-setup-save">
      {back}
      {save}
    </div>
  );
}

export interface SettingsError {
  text: string;
  /** Somebody else saved in the meantime: the newest state has to be loaded */
  reload: boolean;
}

/** Why a part wasn't saved; in an open view as well, and brought into sight */
export function SettingsProblem({ error, title, reload }: { error: SettingsError | null; title: string; reload: { label: string; run: () => void } }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) place.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [error]);
  if (!error) return null;
  return (
    <div ref={place}>
      <Alert
        tone="danger"
        title={title}
        action={error.reload && (
          <Button variant="ghost" size="sm" onClick={reload.run}>
            {reload.label}
          </Button>
        )}
      >
        {error.text}
      </Alert>
    </div>
  );
}

interface SubViewProps extends SettingsView {
  /** What stands under the title in a view of its own */
  detail?: string;
  apply: string;
  cancel: string;
  /** Puts back what was there before the view opened */
  onCancel: () => void;
  onClose: () => void;
  children: ReactNode;
}

/** A view within a part: its changes wait in the part until that is saved */
export function SubView({ title, detail, back, apply, cancel, onCancel, onClose, children }: SubViewProps) {
  const { wide, openView, closeView } = useSettingsFrame();
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useLayoutEffect(() => openView({ title, back }, () => close.current()), [openView, title, back]);
  useEffect(() => () => closeView(), [closeView]);
  const leave = () => window.history.back();
  return (
    <div className="space-y-5">
      {wide && (
        <div>
          <button type="button" className="realm-setup-back" onClick={leave}>
            <Icon name="arrow-left" />
            {back}
          </button>
          <h2 className="realm-setup-heading">{title}</h2>
          {detail && <p className="realm-setup-hint">{detail}</p>}
        </div>
      )}
      {children}
      <SettingsActions
        label={apply}
        onSave={leave}
        other={{
          label: cancel,
          onClick: () => {
            onCancel();
            leave();
          },
        }}
      />
    </div>
  );
}
