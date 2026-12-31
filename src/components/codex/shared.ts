/**
 * Small helpers shared by the codex views: display names of types and
 * statuses, and the addresses inside the codex page.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { WikiPayload, WikiRelationKind } from '../../lib/wiki/entry';
import type { AudienceOptions } from './AudiencePicker';

export type CodexLabels = TranslationDictionary['codex'];

/** How secret passages are named and shown to the current reader */
export interface SecretView {
  options: AudienceOptions;
  /** Display name of an audience key (DM roles) */
  labelOf: (audience: string) => string;
  /** Tooltip of a secret passage */
  title: (audience: string) => string;
  veilLabel: string;
}

export const CODEX_VIEWS = ['list', 'encyclopedia', 'geography', 'organization', 'relations'] as const;
export type CodexView = (typeof CODEX_VIEWS)[number];

export type CodexRoute = { page: 'home'; view: CodexView } | { page: 'entry'; code: string; /** The view it was opened from stands beside it */ view?: CodexView } | { page: 'edit'; code: string | null };

export function typeName(payload: WikiPayload, t: CodexLabels): string {
  return payload.type === 'custom' ? (payload.typeLabel ?? t.types.custom) : t.types[payload.type];
}

export function statusName(payload: WikiPayload, t: CodexLabels): string | null {
  if (!payload.status) return null;
  return payload.status === 'custom' ? (payload.statusLabel ?? t.statuses.custom) : t.statuses[payload.status];
}

/** Lost, dead, destroyed: what a reader should notice */
export const isGrave = (payload: WikiPayload): boolean => payload.status === 'dead' || payload.status === 'missing' || payload.status === 'destroyed';

/** A status inside a line: "missing". Names the DM wrote stay as they are */
export function statusInLine(payload: WikiPayload, t: CodexLabels, lang: string): string | null {
  const name = statusName(payload, t);
  return name && payload.status !== 'custom' ? name.charAt(0).toLocaleLowerCase(lang) + name.slice(1) : name;
}

/** How someone regards an entry, as a color beside the word */
export const relationTone = (kind: WikiRelationKind): 'good' | 'bad' | undefined =>
  kind === 'allied' || kind === 'friendly' || kind === 'loves' ? 'good' : kind === 'hostile' || kind === 'hates' ? 'bad' : undefined;

const asView = (value: string | null): CodexView | undefined => CODEX_VIEWS.find((view) => view === value);

export function parseRoute(search: string): CodexRoute {
  const params = new URLSearchParams(search);
  const edit = params.get('edit');
  if (edit !== null) return { page: 'edit', code: edit === 'new' ? null : edit };
  const entry = params.get('entry');
  const view = asView(params.get('view'));
  if (entry) return { page: 'entry', code: entry, ...(view && { view }) };
  return { page: 'home', view: view ?? 'list' };
}

export function routeQuery(route: CodexRoute): string {
  switch (route.page) {
    case 'entry':
      return `?entry=${route.code}${route.view && route.view !== 'list' ? `&view=${route.view}` : ''}`;
    case 'edit':
      return `?edit=${route.code ?? 'new'}`;
    default:
      return route.view === 'list' ? '' : `?view=${route.view}`;
  }
}

/** Knowledge: everything the player's characters see together */
export const ALL_KNOWN = 'all';
