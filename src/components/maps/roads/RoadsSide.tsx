/** The column of the tool "Roads" (plan 10): the list, one road, or a route. Loaded when it is opened. */
import { useLayoutEffect, useRef } from 'react';
import type { Locale } from '../../../i18n';
import type { MapScale } from '../../../lib/maps/network/route';
import type { MapAccess } from '../OpenMapPage';
import MeansForm from './MeansForm';
import MeansPanel from './MeansPanel';
import RoadList from './RoadList';
import RoadPanel from './RoadPanel';
import RoutePanel from './RoutePanel';
import { useMeans } from './useMeans';
import type { Roads } from './useRoads';

interface RoadsSideProps {
  lang: Locale;
  access: MapAccess;
  roads: Roads;
  scale: MapScale | null;
  drawn: boolean;
  busy: boolean;
  onScale?: () => void;
  onClose: () => void;
}

export default function RoadsSide({ lang, access, roads, scale, drawn, busy, onScale, onClose }: RoadsSideProps) {
  const { mode, setMode } = roads;
  const own = useMeans(access);
  const page = mode?.kind === 'plan' ? mode.page : undefined;
  const edited = typeof page === 'object' && roads.canEdit ? page.edit : undefined;
  const stored = own.all.find(({ means }) => means.id === edited);
  // The form stays when another DM deletes what it is about, to say so
  const form = useRef<string>(undefined);
  form.current = stored?.means.id ?? (form.current === edited ? form.current : undefined);
  const id = mode?.kind === 'road' || mode?.kind === 'course' ? mode.id : null;
  const line = id === null ? undefined : roads.roads.lines.find((one) => one.id === id);
  // Each of them begins at its top; on phones the sheet would stay where the last one was left. Before a route scrolls to its answer.
  const root = useRef<HTMLDivElement>(null);
  const shown = `${mode?.kind} ${id} ${JSON.stringify(page)}`;
  useLayoutEffect(() => {
    // In braces: newer browsers answer a scroll with a promise, which React would call as its clean-up
    root.current?.closest('[data-map-side]')?.scrollTo(0, 0);
  }, [shown]);
  return (
    // While a road is set point by point the column only shows where it leads back to
    <div ref={root} inert={roads.busy}>
      {page && (edited === null || (edited !== undefined && form.current === edited)) ? (
        <MeansForm
          key={edited}
          lang={lang}
          own={own}
          opened={stored ?? null}
          onDone={(id) => {
            if (id !== null) roads.change({ means: id });
            setMode({ kind: 'plan', picking: null, page: 'means' });
          }}
          onClose={onClose}
        />
      ) : page ? (
        <MeansPanel lang={lang} roads={roads} own={own} onClose={onClose} />
      ) : mode?.kind === 'plan' ? (
        <RoutePanel lang={lang} roads={roads} own={own.all} scale={scale} onScale={onScale} onClose={onClose} />
      ) : line && roads.canEdit ? (
        <RoadPanel key={line.source ?? line.id} lang={lang} roads={roads} line={line} scale={scale} busy={busy} onClose={onClose} />
      ) : (
        <RoadList lang={lang} roads={roads} scale={scale} drawn={drawn} onClose={onClose} />
      )}
    </div>
  );
}
