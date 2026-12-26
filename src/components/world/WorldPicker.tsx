/**
 * World register (phase W0): choosing a place, organization or person, the
 * breadcrumb of a chosen node and its small card for campaigns without the
 * wiki page. DM roles may create a minimal node right here ("New place
 * here"), also without the codex module.
 */
import { useMemo, useState, type ReactElement } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { wikiCode } from '../../lib/wiki/graph';
import { WORLD_LIMITS, type WorldType } from '../../lib/world/node';
import { createWorldNode, searchWorld, typesOf, worldPath, worldTree, type WorldGraph, type WorldKind, type WorldTreeNode } from '../../lib/world';

type Labels = TranslationDictionary['world'];
type TypeLabels = TranslationDictionary['codex']['types'];

/** "Continent > Kingdom > City", or "unknown" for nodes the reader can't open */
export function WorldBreadcrumb({ graph, id, labels, className, unknown = labels.unknown }: { graph: WorldGraph | null; id: string; labels: Labels; className?: string; unknown?: string }) {
  const path = graph ? worldPath(graph, id) : [];
  if (path.length === 0) return <span className={className}>{unknown}</span>;
  return (
    <span className={className}>
      {path.map((item, index) => (
        <span key={item.id}>
          {index > 0 && <span className="text-fg-faint"> › </span>}
          {item.payload.title}
        </span>
      ))}
    </span>
  );
}

/**
 * A chosen node in a list: links to its wiki article when it has one and
 * the codex is on, otherwise opens a small card with type, place and summary.
 * Who can't open the node reads `unknown` ("unknown place"), never its id;
 * nothing shows while the register loads. `shared`: others than DM roles read
 * what names it, so DM roles see which nodes stay hidden from them.
 */
export function WorldLink({ shared = false, ...props }: { graph: WorldGraph | null; id: string; labels: Labels; types: TypeLabels; codexHref: string | null; shared?: boolean; unknown?: string }) {
  if (!props.graph) return null;
  const link = <OpenLink {...props} />;
  if (!shared || props.graph.byId.get(props.id)?.visibility !== 'gm') return link;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      {link}
      <span className="inline-flex items-center gap-1 text-2xs text-fg-muted">
        <Icon name="eye-off" />
        {props.labels.hidden}
      </span>
    </span>
  );
}

function OpenLink(props: { graph: WorldGraph | null; id: string; labels: Labels; types: TypeLabels; codexHref: string | null; unknown?: string }) {
  const [open, setOpen] = useState(false);
  const item = props.graph?.byId.get(props.id);
  const crumb = <WorldBreadcrumb graph={props.graph} id={props.id} labels={props.labels} unknown={props.unknown} />;
  if (!item) return <span className="inline-flex items-center gap-1 text-fg-muted"><Icon name="map-pin" />{crumb}</span>;
  if (props.codexHref && item.payload.wikiId) {
    return (
      <a className="inline-flex items-center gap-1 text-accent hover:underline" href={`${props.codexHref}?entry=${wikiCode(item.payload.wikiId)}`}>
        <Icon name="map-pin" />
        {crumb}
      </a>
    );
  }
  const type = props.types[item.payload.type];
  return (
    <>
      <button type="button" className="realm-details-link inline-flex items-center gap-1" onClick={() => setOpen(true)}>
        <Icon name="map-pin" />
        {crumb}
      </button>
      <DetailDrawer open={open} title={item.payload.title} subtitle={type} onClose={() => setOpen(false)} closeLabel={props.labels.close}>
        <div className="space-y-3 text-sm">
          <p className="text-fg-secondary">
            <WorldBreadcrumb graph={props.graph} id={item.id} labels={props.labels} />
          </p>
          {item.payload.summary ? <p className="whitespace-pre-line text-fg">{item.payload.summary}</p> : <p className="text-fg-muted">{props.labels.noSummary}</p>}
        </div>
      </DetailDrawer>
    </>
  );
}

interface WorldPickerProps {
  label: string;
  graph: WorldGraph | null;
  value: string | null;
  onChange: (id: string | null) => void;
  kind: WorldKind;
  labels: Labels;
  types: TypeLabels;
  /** DM roles: create a node right here */
  create?: { campaignId: string; keys: CampaignKeys; identity: Identity; onCreated: () => Promise<void> };
}

export default function WorldPicker(props: WorldPickerProps) {
  const { labels, graph } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const results = useMemo(() => (graph && query.trim() ? searchWorld(graph, query, props.kind) : []), [graph, query, props.kind]);
  const tree = useMemo(() => (graph ? worldTree(graph, props.kind) : []), [graph, props.kind]);

  const choose = (id: string | null) => {
    props.onChange(id);
    setOpen(false);
    setQuery('');
  };

  const row = (id: string, title: string, depth: number) => (
    <li key={id}>
      <button
        type="button"
        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-hover ${props.value === id ? 'text-accent' : 'text-fg'}`}
        style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}
        onClick={() => choose(id)}
      >
        <Icon name={props.value === id ? 'check' : 'map-pin'} className="text-fg-muted" />
        <span className="truncate">{title}</span>
      </button>
    </li>
  );
  const renderTree = (nodes: WorldTreeNode[], depth: number): ReactElement[] =>
    nodes.flatMap((node) => [row(node.node.id, node.node.payload.title, depth), ...renderTree(node.children, depth + 1)]);

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-fg">{props.label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="realm-input flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          <Icon name="map-pin" className="text-fg-muted" />
          {props.value ? <WorldBreadcrumb graph={graph} id={props.value} labels={labels} className="truncate" /> : <span className="text-fg-muted">{labels.none}</span>}
        </button>
        {props.value && (
          <Button size="sm" variant="ghost" icon="close" onClick={() => choose(null)}>
            {labels.clear}
          </Button>
        )}
      </div>
      {open && (
        <div className="space-y-2 rounded-lg border border-line bg-surface-sunken p-3">
          <SearchField label={labels.search} value={query} onChange={setQuery} placeholder={labels.search} clearLabel={labels.clearSearch} hideLabel />
          {!graph ? (
            <p className="text-xs text-fg-muted">{labels.loading}</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto">
              {query.trim() ? results.map((item) => row(item.id, worldPath(graph, item.id).map((node) => node.payload.title).join(' › '), 0)) : renderTree(tree, 0)}
            </ul>
          )}
          {graph && (query.trim() ? results.length === 0 : tree.length === 0) && <p className="text-xs text-fg-muted">{labels.empty}</p>}
          {props.create && !creating && (
            <Button size="sm" variant="ghost" icon="plus" onClick={() => setCreating(true)}>
              {props.value ? labels.createHere : labels.create}
            </Button>
          )}
          {props.create && creating && (
            <CreateNode
              labels={labels}
              types={props.types}
              kind={props.kind}
              parentId={props.value}
              graph={graph}
              initialTitle={query}
              onCancel={() => setCreating(false)}
              onCreate={async (input) => {
                const id = await createWorldNode({ campaignId: props.create!.campaignId, ...input }, props.create!.keys, props.create!.identity);
                await props.create!.onCreated();
                setCreating(false);
                choose(id);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

function CreateNode(props: {
  labels: Labels;
  types: TypeLabels;
  kind: WorldKind;
  parentId: string | null;
  graph: WorldGraph | null;
  initialTitle: string;
  onCancel: () => void;
  onCreate: (input: { title: string; type: WorldType; parentId: string | null; visibility: 'party' | 'gm' }) => Promise<void>;
}) {
  const { labels } = props;
  const types = typesOf(props.kind);
  const [title, setTitle] = useState(props.initialTitle);
  const [type, setType] = useState<WorldType>(types[0]);
  const [visibility, setVisibility] = useState<'party' | 'gm'>('party');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!title.trim()) return setError(labels.titleRequired);
    setBusy(true);
    setError(null);
    try {
      await props.onCreate({ title, type, parentId: props.parentId, visibility });
    } catch (err) {
      setError(err instanceof ContentRequestError && err.status === 403 ? labels.forbidden : labels.failed);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-line-subtle pt-3">
      {error && <Alert tone="danger">{error}</Alert>}
      {props.parentId && (
        <p className="text-xs text-fg-secondary">
          {labels.parent}: <WorldBreadcrumb graph={props.graph} id={props.parentId} labels={labels} />
        </p>
      )}
      <TextField label={labels.title} value={title} onChange={setTitle} maxLength={WORLD_LIMITS.title} required />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={labels.type} value={type} options={types.map((value) => ({ value, label: props.types[value] }))} onChange={setType} />
        <SelectField
          label={labels.visibility}
          value={visibility}
          options={[
            { value: 'party', label: labels.visibilityParty },
            { value: 'gm', label: labels.visibilityGm },
          ]}
          onChange={setVisibility}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" icon="plus" busy={busy} onClick={() => void submit()}>
          {labels.createSubmit}
        </Button>
        <Button size="sm" variant="ghost" onClick={props.onCancel} disabled={busy}>
          {labels.cancel}
        </Button>
      </div>
    </div>
  );
}
