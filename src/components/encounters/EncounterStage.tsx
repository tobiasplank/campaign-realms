/**
 * The running fight's stage (plan 20261215_plan_session_one_feedback.md,
 * S1): the turn in the middle at a fixed width, the combatants to its left
 * and the action log to its right. Opening or closing a panel never moves
 * the middle; where the stage has no room beside it, the panels open as
 * drawers instead. The stage's own width decides, not the window.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Icon, { type IconName } from '../base/Icon';
import { formatMessage } from '../../lib/ui/format';
import { parseStagePanels, STAGE_PANELS_DEFAULT, STAGE_STORAGE_KEY, STAGE_WIDE_MIN, type StagePanel, type StagePanels } from '../../lib/encounters/stage';
import '../../styles/fight.css';

export interface StageSide {
  title: string;
  icon: IconName;
  content: ReactNode;
}

interface EncounterStageProps {
  combatants: StageSide;
  log: StageSide;
  /** Stands above the log, and below the turn where the log is a drawer */
  extra?: ReactNode;
  labels: { show: string; hide: string; close: string };
  children: ReactNode;
}

/** Which panels are open on this device */
function useStagePanels(): [StagePanels, (panel: StagePanel) => void] {
  const [open, setOpen] = useState<StagePanels>(STAGE_PANELS_DEFAULT);
  useEffect(() => {
    try {
      setOpen(parseStagePanels(window.localStorage.getItem(STAGE_STORAGE_KEY)));
    } catch {
      // Storage unavailable: both panels stay open
    }
  }, []);
  const toggle = (panel: StagePanel) =>
    setOpen((previous) => {
      const next = { ...previous, [panel]: !previous[panel] };
      try {
        window.localStorage.setItem(STAGE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable: the choice lasts for this page only
      }
      return next;
    });
  return [open, toggle];
}

export default function EncounterStage({ combatants, log, extra, labels, children }: EncounterStageProps) {
  const host = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [open, toggle] = useStagePanels();
  const [drawer, setDrawer] = useState<StagePanel | null>(null);
  const ids = { combatants: useId(), log: useId() };
  const sides: Record<StagePanel, StageSide> = { combatants, log };

  useEffect(() => {
    const element = host.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= STAGE_WIDE_MIN));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // A drawer opened on a narrow stage has no place on a wide one
  useEffect(() => {
    if (wide) setDrawer(null);
  }, [wide]);

  const side = (panel: StagePanel) => {
    const { title, icon, content } = sides[panel];
    return (
      <aside className="realm-stage__side" data-side={panel} aria-labelledby={ids[panel]}>
        <header className="flex items-center justify-between gap-2">
          <h2 id={ids[panel]} className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">
            <Icon name={icon} />
            {title}
          </h2>
          <button
            type="button"
            className="realm-btn realm-btn--ghost realm-btn--sm"
            aria-expanded={open[panel]}
            aria-label={formatMessage(open[panel] ? labels.hide : labels.show, { name: title })}
            onClick={() => toggle(panel)}
          >
            <Icon name={open[panel] ? 'chevron-up' : 'chevron-down'} />
          </button>
        </header>
        {open[panel] && <div className="realm-stage__scroll">{content}</div>}
      </aside>
    );
  };

  return (
    <div ref={host} className={wide ? 'realm-stage realm-stage--wide' : 'realm-stage'}>
      {wide ? (
        <>
          {side('combatants')}
          <div className="realm-stage__main">{children}</div>
          {extra ? (
            <div className="realm-stage__right">
              {extra}
              {side('log')}
            </div>
          ) : (
            side('log')
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(['combatants', 'log'] as const).map((panel) => (
              <Button key={panel} size="sm" variant="secondary" icon={sides[panel].icon} aria-expanded={drawer === panel} onClick={() => setDrawer(drawer === panel ? null : panel)}>
                {sides[panel].title}
              </Button>
            ))}
          </div>
          {children}
          {extra}
          <DetailDrawer open={drawer !== null} title={drawer ? sides[drawer].title : ''} onClose={() => setDrawer(null)} closeLabel={labels.close}>
            {drawer && sides[drawer].content}
          </DetailDrawer>
        </>
      )}
    </div>
  );
}
