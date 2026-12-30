/**
 * The world register as a family tree (plan
 * documentation/20261224_plan_world_tree.md, phase 3): cards with lines on a
 * stage that is dragged and zoomed like a map, and beside it what belongs to
 * nothing yet. Phones show one branch at a time instead (`WorldBranch`).
 * Loads when it is shown.
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Icon, { type IconName } from '../base/Icon';
import ZoomBar from '../base/ZoomBar';
import { useCamera } from '../maps/useCamera';
import { useWide } from '../../lib/ui/useWide';
import type { Folders } from './WorldFolders';
import WorldBranch from './WorldBranch';
import WorldPicture, { type Articles } from './WorldPicture';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { Point } from '../../lib/maps/grid';
import type { CameraSize } from '../../lib/maps/view/camera';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { worldIcon, type WorldGraph, type WorldNode, type WorldTreeNode } from '../../lib/world';
import { foldersTo } from '../../lib/world/folders';
import { CARD, layoutTree, pointOf, treeRoots, type BundleCard, type EntryCard, type TreeLayout } from '../../lib/world/treeLayout';
import styles from '../../styles/world-tree.late.css?url';

export { styles };

const SCALE = { max: 1.5, fit: 1 } as const;
/** Below this the cards show only pictures and names */
const FAR = 0.6;
/** An entry a search found is shown at least this large */
const FOUND_SCALE = 0.8;
/** Room between a shown card and the rims of the stage */
const ROOM = { left: 170, right: 170, top: 90, bottom: 150 } as const;
/** Pictures on a closed bundle */
const FACES = 6;

export interface WorldTreeProps {
  tree: readonly WorldTreeNode[];
  graph: WorldGraph;
  folders: Folders;
  articles: Articles;
  dictionary: TranslationDictionary;
  /** What the search found: its way is golden, everything else steps back */
  found: string | null;
  /** The entry opened last; the tree starts there */
  last: string | null;
  onOpen: (id: string) => void;
}

export default function WorldTree(props: WorldTreeProps) {
  return useWide() ? <Stage {...props} /> : <WorldBranch key={props.found ?? props.last} {...props} />;
}

/** The line under a name: the type, and that only DM roles see the entry */
function Facts({ node, dictionary }: { node: WorldNode; dictionary: TranslationDictionary }) {
  return (
    <span className="realm-tree-type">
      <Icon name={worldIcon(node.payload.type)} />
      <span>{dictionary.codex.types[node.payload.type]}</span>
      {node.visibility !== 'party' && <Icon name="eye-off" aria-label={dictionary.world.page.gmOnly} />}
    </span>
  );
}

interface CardsProps extends Pick<WorldTreeProps, 'articles' | 'dictionary' | 'found' | 'onOpen'> {
  layout: TreeLayout;
  way: ReadonlySet<string> | null;
  onFold: (id: string) => void;
}

/** What stands on the sheet. Zooming changes only the percentage beside it, so hundreds of cards are not rendered again */
const Cards = memo(function Cards({ layout, way, found, articles, dictionary, onOpen, onFold }: CardsProps) {
  const t = dictionary.world.page;
  const onWay = (id: string) => (way ? way.has(id) : undefined);

  const entryCard = ({ entry: { node, children }, x, y, inside, open: isOpen }: EntryCard) => (
    <div key={node.id} className="realm-tree-card" style={{ left: x, top: y, width: CARD.width, height: CARD.height }} data-way={onWay(node.id)} data-found={node.id === found || undefined}>
      <button type="button" className="realm-tree-entry" data-entry={node.id} onClick={() => onOpen(node.id)}>
        <WorldPicture node={node} articles={articles} />
        <span className="min-w-0">
          <span className="realm-tree-title">{node.payload.title}</span>
          <Facts node={node} dictionary={dictionary} />
          {node.payload.summary && <span className="realm-tree-text">{node.payload.summary}</span>}
        </span>
      </button>
      {children.length > 0 && (
        <button type="button" className="realm-tree-fold" aria-expanded={isOpen} aria-label={formatMessage(t.folder, { name: node.payload.title })} onClick={() => onFold(node.id)}>
          <Icon name={isOpen ? 'minus' : 'plus'} />
          {!isOpen && inside}
        </button>
      )}
    </div>
  );

  const bundleCard = ({ id, kind, entries, x, y, width, height, columns, open: isOpen }: BundleCard) => {
    const [name, icon]: [string, IconName] = kind === 'group' ? [t.filterGroups, 'users'] : [t.filterPersons, 'user'];
    return (
      <div key={id} className="realm-tree-bundle" style={{ left: x, top: y, width, height }} data-open={isOpen} data-way={onWay(id)}>
        <button type="button" className="realm-tree-bundle__head" data-entry={id} aria-expanded={isOpen} onClick={() => onFold(id)}>
          <Icon name={icon} className="text-gold" />
          <span className="realm-tree-title">{name}</span>
          <span className="text-fg-muted">{entries.length}</span>
          <span className="realm-tree-bundle__sign">
            <Icon name={isOpen ? 'minus' : 'plus'} />
          </span>
        </button>
        {isOpen ? (
          <div className="realm-tree-tiles" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {entries.map(({ node }) => (
              <button key={node.id} type="button" className="realm-tree-tile" data-entry={node.id} data-found={node.id === found || undefined} onClick={() => onOpen(node.id)}>
                <WorldPicture node={node} articles={articles} />
                <span className="min-w-0">
                  <span className="realm-tree-title">{node.payload.title}</span>
                  <span className="realm-tree-text">{node.payload.summary || dictionary.codex.types[node.payload.type]}</span>
                </span>
                {node.visibility !== 'party' && <Icon name="eye-off" className="ml-auto shrink-0 text-fg-muted" aria-label={t.gmOnly} />}
              </button>
            ))}
          </div>
        ) : (
          <div className="realm-tree-faces" aria-hidden="true">
            {entries.slice(0, FACES).map(({ node }) => (
              <WorldPicture key={node.id} node={node} articles={articles} />
            ))}
            {entries.length > FACES && <span>+{entries.length - FACES}</span>}
          </div>
        )}
      </div>
    );
  };

  const golden = layout.lines.filter((line) => way?.has(line.from) && way.has(line.to));
  return (
    <>
      <svg className="realm-tree-lines" width={layout.width} height={layout.height} aria-hidden="true">
        {layout.lines.map((line) => (
          <path key={`${line.from} ${line.to}`} d={line.d} />
        ))}
        {golden.map((line) => (
          <path key={`way ${line.from} ${line.to}`} d={line.d} className="realm-tree-way" />
        ))}
      </svg>
      {layout.cards.map(entryCard)}
      {layout.bundles.map(bundleCard)}
    </>
  );
});

function Stage({ tree, graph, folders, articles, dictionary, found, last, onOpen }: WorldTreeProps) {
  const t = dictionary.world.page;
  const { open, toggle } = folders;
  const { roots, loose } = useMemo(() => treeRoots(tree), [tree]);
  const layout = useMemo(() => layoutTree(roots, open), [roots, open]);
  /** Folded just now: it stays under the pointer */
  const folding = useRef<string | null>(null);
  const fold = useCallback(
    (id: string) => {
      folding.current = id;
      toggle(id);
    },
    [toggle],
  );
  const way = useMemo(() => (found ? new Set([...foldersTo(graph, found), found]) : null), [graph, found]);

  const hint = useId();
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  /** One object while the tree is open: the camera reads its numbers again after every change */
  const [size] = useState<CameraSize>(() => ({ width: CARD.width, height: CARD.height, scaleMax: SCALE.max, fitMax: SCALE.fit }));
  /** Where the layout stands on the sheet */
  const offset = useRef<Point>({ x: 0, y: 0 });
  const { controls, percent } = useCamera({ id: size, size }, root, () => ({
    draw: ({ view: { x, y, scale } }) => {
      if (!root.current || !sheet.current) return;
      sheet.current.style.transform = `translate(${(offset.current.x - x) * scale}px, ${(offset.current.y - y) * scale}px) scale(${scale})`;
      root.current.style.backgroundPosition = `${-x * scale}px ${-y * scale}px`;
      root.current.toggleAttribute('data-far', scale < FAR);
    },
    close: () => undefined,
  }));

  /** Another number: the stage has another size */
  const [resized, setResized] = useState(0);
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    const watch = new ResizeObserver(() => setResized((count) => count + 1));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  // The sheet is at least as large as the stage, so a small tree hangs from its top. What was folded stays under the pointer
  const shown = useRef<TreeLayout | null>(null);
  useLayoutEffect(() => {
    const box = root.current;
    if (!box) return;
    const stage = { width: box.clientWidth, height: box.clientHeight };
    const next = { x: Math.max(0, (stage.width - layout.width) / 2), y: 0 };
    const at = (from: TreeLayout, moved: Point, id: string): Point | null => {
      const point = pointOf(from, id);
      return point && { x: point.x + moved.x, y: point.y + moved.y };
    };
    // The same card in both layouts, as near as possible to where the reader looks
    const near = [found, last].flatMap((id) => (id ? [id, ...foldersTo(graph, id).reverse()] : []));
    let [before, after]: (Point | null)[] = [null, null];
    for (const id of [...(folding.current ? [folding.current] : []), ...near, ...roots.map((entry) => entry.node.id)]) {
      before = shown.current && at(shown.current, offset.current, id);
      after = at(layout, next, id);
      if (after && (before || !shown.current)) break;
    }
    size.width = Math.max(stage.width, layout.width);
    size.height = Math.max(stage.height, layout.height);
    if (!shown.current && after) size.opensAt = { x: after.x, y: Math.max(0, after.y - CARD.height / 2 - (last && pointOf(layout, last) ? stage.height / 3 : 0)) };
    offset.current = next;
    shown.current = layout;
    const folded = folding.current;
    folding.current = null;
    if (!before || !after) return;
    controls.follow(before, after);
    // What came out below it comes into view, too
    if (folded && open.has(folded)) controls.show({ x: after.x, y: after.y + CARD.height * 1.5 }, ROOM);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another layout or stage moves the sheet; `controls` is new with every step of the zoom
  }, [layout, resized, size]);

  // The way to what was found opens first, then the camera goes there; once, so the reader can look elsewhere
  const led = useRef<string | null>(null);
  const looseList = useRef<HTMLUListElement>(null);
  const looseRow = (id: string) => looseList.current?.querySelector(`[data-entry="${id}"]`);
  useEffect(() => {
    if (!found) led.current = null;
    if (!found || led.current === found) return;
    const point = pointOf(layout, found);
    if (!point) {
      const row = looseRow(found);
      if (row) led.current = found;
      row?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
      return;
    }
    led.current = found;
    // What it lies in first, so both are seen where the stage has room for them
    const parent = graph.byId.get(found)?.payload.parentId;
    for (const place of [parent ? pointOf(layout, parent) : null, point]) if (place) controls.show({ x: place.x + offset.current.x, y: place.y + offset.current.y }, ROOM, FOUND_SCALE);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [found, layout]);

  // Back from an entry without a place: its row is where the reader left
  useEffect(() => {
    if (last && !found) looseRow(last)?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the tree opens
  }, []);

  const show = (id: string) => {
    const point = pointOf(layout, id);
    if (point) controls.show({ x: point.x + offset.current.x, y: point.y + offset.current.y }, ROOM);
  };
  return (
    <div className="realm-tree" data-loose={loose.length > 0}>
      <div className="realm-tree-stage" data-searched={way !== null || undefined}>
        <p id={hint} className="sr-only">
          {t.tree.keys}
        </p>
        <div
          ref={root}
          className="realm-tree-screen"
          role="application"
          aria-label={t.tree.label}
          aria-describedby={hint}
          // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- arrow keys move the tree
          tabIndex={0}
          onFocus={(event) => {
            const id = event.target.matches(':focus-visible') ? event.target.closest('[data-entry]')?.getAttribute('data-entry') : null;
            if (id) show(id);
          }}
        >
          <div ref={sheet} className="realm-tree-sheet">
            <Cards layout={layout} way={way} found={found} articles={articles} dictionary={dictionary} onOpen={onOpen} onFold={fold} />
          </div>
        </div>
        <ZoomBar labels={t.tree} controls={controls} percent={percent} className="realm-tree-zoom" named />
      </div>
      {loose.length > 0 && (
        <section className="realm-tree-loose" aria-label={t.looseFolder}>
          <h2 className="realm-tree-loose__title">
            <Icon name="map-pin" className="text-gold" />
            {t.loose} <span className="text-fg-muted">{loose.length}</span>
          </h2>
          <ul ref={looseList}>
            {loose.map(({ node }) => (
              <li key={node.id}>
                <button type="button" className="realm-tree-tile" data-entry={node.id} data-found={node.id === found || undefined} onClick={() => onOpen(node.id)}>
                  <WorldPicture node={node} articles={articles} />
                  <span className="min-w-0">
                    <span className="realm-tree-title">{node.payload.title}</span>
                    <Facts node={node} dictionary={dictionary} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
