/**
 * Encyclopedia originals (phase E): the live text of an SRD or campaign
 * entry an encyclopedia entry is based on, and the DM's choice of it. The
 * description is loaded when shown, never copied into the entry, and no
 * address names it (lib/srd/entries.ts, [SEC-1]); stat
 * blocks are left out on purpose. SRD texts carry their CC-BY-4.0 notice.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import RulesText from '../base/RulesText';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { loadCampaignLibrary, type CampaignLibrary } from '../../lib/campaignContent/library';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import { localize, parseContentRef, type LocalizedText } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import { WIKI_SOURCE_MODES, type WikiOriginRef, type WikiSourceMode } from '../../lib/wiki/entry';
export { takeOverText } from '../../lib/wiki/origin';
import type { CodexLabels } from './shared';
import { getTranslations, type Locale } from '../../i18n';
import SrdNotice from '../content/SrdNotice';
import '../../i18n/parts/base';
import { fetchSrdNames } from '../../lib/srd/client';
import { srdEntry } from '../../lib/srd/entries';

type Labels = CodexLabels['encyclopedia'];

export interface OriginContext {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  lang: Locale;
}

export interface OriginText {
  name: string;
  description: string;
  source: 'srd' | 'campaign';
  /** SRD entries a platform admin adapted (phase I1) */
  modified?: boolean;
}

/** Campaign entry kinds that make sense as originals */
const CAMPAIGN_KINDS = ['creature', 'commoner', 'spell', 'item', 'species'];
const SRD_KINDS = ['monster', 'spell', 'item', 'species'] as const;

const libraries = new Map<string, Promise<CampaignLibrary>>();
function libraryOf(context: OriginContext): Promise<CampaignLibrary> {
  let pending = libraries.get(context.campaignId);
  if (!pending) {
    pending = loadCampaignLibrary(context.campaignId, context.keys, context.identity);
    pending.catch(() => libraries.delete(context.campaignId));
    libraries.set(context.campaignId, pending);
    // Campaign content changes; keep the cache short
    window.setTimeout(() => libraries.delete(context.campaignId), 60_000);
  }
  return pending;
}

/** The name and description of an original; null when the reader can't open it */
export async function loadOrigin(ref: string, context: OriginContext): Promise<OriginText | null> {
  const text = (value: LocalizedText) => localize(value, context.lang, ['en']);
  if (ref.startsWith('srd:')) {
    const parsed = parseContentRef(ref);
    const entry = parsed?.source === 'srd' ? await srdEntry(parsed.kind, parsed.slug) : null;
    return entry && { name: text(entry.name), description: text(entry.description), source: 'srd', modified: entry.modified === true };
  }
  const id = ref.slice('campaign:'.length);
  const library = await libraryOf(context);
  const entry = library.entries.find((item) => item.id === id);
  return entry ? { name: text(entry.payload.name), description: text(entry.payload.description), source: 'campaign' } : null;
}

export function useOrigin(ref: string | undefined, context: OriginContext | null) {
  const [state, setState] = useState<{ ref: string; text: OriginText | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!ref || !context) return;
    let active = true;
    loadOrigin(ref, context)
      .then((text) => active && setState({ ref, text, failed: false }))
      .catch((err) => {
        console.warn('[codex] Loading the original failed:', err);
        if (active) setState({ ref, text: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [ref, context, attempt]);
  const retry = () => {
    setState(null);
    setAttempt((count) => count + 1);
  };
  return { state: state && state.ref === ref ? state : null, retry };
}

/** The original did not load: says so and offers to try again */
function OriginFailed({ lang, onRetry, t }: { lang: Locale; onRetry: () => void; t: Labels }) {
  return (
    <div className="space-y-2">
      <Alert tone="warning">{t.failed}</Alert>
      <Button type="button" size="sm" variant="secondary" icon="rotate-ccw" onClick={onRetry}>
        {getTranslations(lang).srdEntry.retry}
      </Button>
    </div>
  );
}

/** The original's text with its notice, as part of the entry */
export function WikiOriginBlock({ source, context, t }: { source: WikiOriginRef; context: OriginContext | null; t: Labels }) {
  const { state, retry } = useOrigin(source.ref, context);
  const [open, setOpen] = useState(false);
  if (!state) return <p className="text-sm text-fg-muted">{t.loading}</p>;
  if (state.failed) return context && <OriginFailed lang={context.lang} onRetry={retry} t={t} />;
  if (!state.text) return <p className="text-sm text-fg-muted">{t.hidden}</p>;
  const notice =
    state.text.source === 'srd' && context ? (
      <SrdNotice dictionary={getTranslations(context.lang)} modified={state.text.modified} />
    ) : (
      <p className="text-2xs text-fg-faint">{formatMessage(t.fromCampaign, { name: state.text.name })}</p>
    );
  if (source.mode === 'replace') {
    return (
      <p className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
        <span>{formatMessage(t.basedOn, { name: state.text.name })}</span>
        <button type="button" className="realm-details-link" onClick={() => setOpen(true)}>
          {t.showOriginal}
        </button>
        {open && (
          <DetailDrawer open title={state.text.name} onClose={() => setOpen(false)} closeLabel={t.close}>
            <div className="space-y-3">
              <RulesText text={state.text.description} className="text-sm text-fg" />
              {notice}
            </div>
          </DetailDrawer>
        )}
      </p>
    );
  }
  return (
    <section className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken p-4" aria-label={state.text.name}>
      {state.text.description ? <RulesText text={state.text.description} className="text-sm text-fg" /> : <p className="text-sm text-fg-muted">{state.text.name}</p>}
      {notice}
    </section>
  );
}

let srdIndex: Promise<SrdIndexEntry[]> | null = null;
function fetchOriginIndex(): Promise<SrdIndexEntry[]> {
  srdIndex ??= fetchSrdNames(true).catch((err) => {
      srdIndex = null;
      throw err;
    });
  return srdIndex;
}

interface OriginOption {
  ref: string;
  name: string;
  kind: keyof Labels['kinds'];
}

/** DM roles: choose, change or take over the original of an entry */
export function WikiOriginEditor(props: {
  value: WikiOriginRef | undefined;
  onChange: (value: WikiOriginRef | undefined) => void;
  onTakeOver: (text: string, mode: WikiSourceMode) => void;
  context: OriginContext;
  t: Labels;
}) {
  const { t, context } = props;
  const [options, setOptions] = useState<OriginOption[] | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const { state: current, retry } = useOrigin(props.value?.ref, context);

  useEffect(() => {
    let active = true;
    Promise.all([fetchOriginIndex().catch(() => [] as SrdIndexEntry[]), libraryOf(context).catch(() => null)]).then(([srd, library]) => {
      if (!active) return;
      const text = (value: LocalizedText) => localize(value, context.lang, ['en']);
      setOptions([
        ...srd.filter((entry) => (SRD_KINDS as readonly string[]).includes(entry.kind)).map((entry) => ({ ref: `srd:${entry.kind}:${entry.slug}`, name: text(entry.name), kind: entry.kind as OriginOption['kind'] })),
        ...(library?.entries ?? []).filter((entry) => CAMPAIGN_KINDS.includes(entry.kind)).map((entry) => ({ ref: `campaign:${entry.id}`, name: text(entry.payload.name), kind: 'campaign' as const })),
      ]);
    });
    return () => {
      active = false;
    };
  }, [context]);

  const found = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle || !options) return [];
    return options.filter((option) => option.name.toLowerCase().includes(needle)).slice(0, 12);
  }, [options, query]);

  const takeOver = async () => {
    if (!props.value) return;
    setBusy(true);
    try {
      const text = await loadOrigin(props.value.ref, context);
      if (text) props.onTakeOver(text.description, props.value.mode);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
      <div>
        <p className="text-xs font-medium text-fg">{t.source}</p>
        <p className="text-2xs text-fg-muted">{t.sourceHint}</p>
      </div>
      {props.value ? (
        <div className="space-y-3">
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
            <Icon name="book-open" className="text-fg-muted" />
            {current?.failed ? null : current ? (current.text?.name ?? t.hidden) : t.loading}
            <span className="text-2xs text-fg-muted">{props.value.ref.startsWith('srd:') ? t.kinds[props.value.ref.split(':')[1] as OriginOption['kind']] : t.kinds.campaign}</span>
          </p>
          {current?.failed && <OriginFailed lang={context.lang} onRetry={retry} t={t} />}
          <SelectField<WikiSourceMode>
            label={t.mode}
            value={props.value.mode}
            options={WIKI_SOURCE_MODES.map((mode) => ({ value: mode, label: t.modes[mode] }))}
            onChange={(mode) => props.onChange({ ref: props.value!.ref, mode })}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" icon="copy" onClick={() => void takeOver()} busy={busy} disabled={!current?.text}>
              {t.takeOver}
            </Button>
            <Button type="button" size="sm" variant="ghost" icon="link-off" onClick={() => props.onChange(undefined)}>
              {t.remove}
            </Button>
          </div>
          <p className="text-2xs text-fg-muted">{t.takeOverHint}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.search} clearLabel={t.clear} hideLabel />
          {query.trim() && (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {options === null ? (
                <li className="text-xs text-fg-muted">{t.loading}</li>
              ) : found.length === 0 ? (
                <li className="text-xs text-fg-muted">{t.noResults}</li>
              ) : (
                found.map((option) => (
                  <li key={option.ref} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-surface-hover">
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-fg">{option.name}</span>
                      <span className="block text-2xs text-fg-muted">{t.kinds[option.kind]}</span>
                    </span>
                    <Button type="button" size="sm" variant="ghost" icon="link" onClick={() => props.onChange({ ref: option.ref, mode: 'after' })}>
                      {t.pick}
                    </Button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
