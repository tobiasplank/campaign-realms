/**
 * Frame of an open map, its fog and the editor (redesign, stage 8): the way
 * back and the tools in one row above the map, what belongs to a tool or a
 * place beside it. On phones the map takes the whole page, the tools stand at
 * its foot in reach of the thumb and the column becomes a sheet.
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import SheetGrip, { useSheetSwipe } from '../base/SheetGrip';

interface MapPageProps {
  ref?: Ref<HTMLDivElement>;
  back: { label: string; run: () => void };
  /** The maps above this one, in front of its title */
  trail?: ReactNode;
  title?: string;
  /** Beside the title, such as whether everything is stored */
  line?: ReactNode;
  /** One short line below the title on phones, where the map has no room for it */
  phoneLine?: string;
  /** Who else is here: behind the names, and at the edge on phones */
  people?: ReactNode;
  tools?: ReactNode;
  /** The tools once more, for phones in a fight, whose bar takes the room at the foot */
  menu?: ReactNode;
  /** Column beside the map */
  side?: ReactNode;
  /** The next click on the map belongs to a tool: on phones its sheet makes room */
  placing?: boolean;
  /** Another page lies over this one */
  covered?: boolean;
  onKeyDown?: (event: KeyboardEvent) => void;
  children: ReactNode;
}

export default function MapPage({ ref, back, trail, title, line, phoneLine, people, tools, menu, side, placing = false, covered = false, onKeyDown, children }: MapPageProps) {
  // On phones the strip of what runs lies fixed upon the map, so it has to know where the page begins: a notice may stand above it
  const top = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const page = top.current?.parentElement;
    if (!page) return;
    const root = document.documentElement.style;
    const measure = () => root.setProperty('--realm-map-top', `${Math.max(0, Math.round(page.getBoundingClientRect().top))}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(page);
    return () => {
      watch.disconnect();
      root.removeProperty('--realm-map-top');
    };
  }, []);
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Escape closes what is open; everything in here has its own controls
    <div ref={ref} className="realm-map-page" data-placing={placing || undefined} inert={covered} onKeyDown={onKeyDown}>
      <div ref={top} className="realm-map-top">
        <header className="realm-map-head">
          <Button variant="ghost" size="sm" className="realm-map-head__back" data-map-back="" aria-label={back.label} title={back.label} onClick={back.run}>
            <Icon name="arrow-left" />
          </Button>
          <div className="realm-map-head__names">
            {trail}
            {title !== undefined && <h2 className="realm-map-head__title">{title}</h2>}
            {line && <div className="realm-map-head__line">{line}</div>}
            {phoneLine && <p className="realm-map-head__line realm-map-head__line--phone">{phoneLine}</p>}
          </div>
          {people && <div className="ml-2 shrink-0">{people}</div>}
          {menu && <div className="realm-map-head__menu">{menu}</div>}
        </header>
        {tools && <div className="realm-map-tools">{tools}</div>}
      </div>
      <div className="realm-map-body">
        {children}
        {side && (
          <div className="realm-map-side" data-map-side="">
            {side}
          </div>
        )}
      </div>
    </div>
  );
}

interface MapToolButtonProps {
  icon: IconName;
  label: string;
  /** Its panel or mode is open */
  on?: boolean;
  /** Found again when its panel closes */
  name: string;
  /** Opens a panel beside the map */
  panel?: boolean;
  /** Switches what a click on the map does */
  mode?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function MapToolButton({ icon, label, on = false, name, panel = false, mode = false, disabled, onClick }: MapToolButtonProps) {
  return (
    <button type="button" className={on ? 'realm-map-tool realm-chosen' : 'realm-map-tool'} data-map-tool={name} aria-expanded={panel ? on : undefined} aria-pressed={mode ? on : undefined} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
      {label}
    </button>
  );
}

interface MapPanelProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  /** Takes the focus anew when another one shows */
  id: string;
  /** Beside the way to close it */
  menu?: ReactNode;
  children: ReactNode;
}

/** What stands in the column: a title, the way to close it, its contents */
export function MapPanel({ title, closeLabel, onClose, id, menu, children }: MapPanelProps) {
  const root = useRef<HTMLElement>(null);
  // On phones the column is a sheet over the map
  const side = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    side.current = root.current?.closest<HTMLElement>('[data-map-side]') ?? null;
  }, []);
  useSheetSwipe(side, onClose, id);
  useEffect(() => root.current?.focus({ preventScroll: true }), [id]);
  return (
    <section ref={root} className="realm-map-sheet" aria-label={title} tabIndex={-1}>
      <SheetGrip label={closeLabel} onClose={onClose} />
      <header data-sheet-head="" className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 pt-1 font-serif text-2xl font-medium text-heading wrap-anywhere">{title}</h2>
        <span className="flex shrink-0">
          {menu}
          <Button variant="ghost" size="sm" className="realm-sheet-x" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <Icon name="close" />
          </Button>
        </span>
      </header>
      {children}
    </section>
  );
}

interface MapRowProps {
  icon: IconName;
  title: string;
  /** Its value or what it does */
  line?: ReactNode;
  /** A link; otherwise `onClick` */
  href?: string;
  disabled?: boolean;
  onClick?: () => void;
}

/** A row of the column that opens or changes something; without a link and a press it only says it */
export function MapRow({ icon, title, line, href, disabled, onClick }: MapRowProps) {
  const inside = (
    <>
      <Icon name={icon} />
      <span className="min-w-0 flex-1">
        <strong>{title}</strong>
        {line && <small>{line}</small>}
      </span>
      {(href || onClick) && <Icon name="chevron-right" />}
    </>
  );
  if (href) return <a className="realm-map-row" href={href}>{inside}</a>;
  if (!onClick) return <div className="realm-map-row">{inside}</div>;
  return (
    <button type="button" className="realm-map-row" disabled={disabled} onClick={onClick}>
      {inside}
    </button>
  );
}
