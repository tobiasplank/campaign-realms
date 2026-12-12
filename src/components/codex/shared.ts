/**
 * Small helpers shared by the codex views: display names of types and
 * statuses, and the addresses inside the codex page.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { WikiPayload } from '../../lib/wiki/entry';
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

export type CodexRoute = { page: 'home'; view: CodexView } | { page: 'entry'; code: string } | { page: 'edit'; code: string | null };

export function typeName(payload: WikiPayload, t: CodexLabels): string {
  return payload.type === 'custom' ? (payload.typeLabel ?? t.types.custom) : t.types[payload.type];
}

export function statusName(payload: WikiPayload, t: CodexLabels): string | null {
  if (!payload.status) return null;
  return payload.status === 'custom' ? (payload.statusLabel ?? t.statuses.custom) : t.statuses[payload.status];
}

export function parseRoute(search: string): CodexRoute {
  const params = new URLSearchParams(search);
  const edit = params.get('edit');
  if (edit !== null) return { page: 'edit', code: edit === 'new' ? null : edit };
  const entry = params.get('entry');
  if (entry) return { page: 'entry', code: entry };
  const view = params.get('view');
  return { page: 'home', view: (CODEX_VIEWS as readonly string[]).includes(view ?? '') ? (view as CodexView) : 'list' };
}

export function routeQuery(route: CodexRoute): string {
  switch (route.page) {
    case 'entry':
      return `?entry=${route.code}`;
    case 'edit':
      return `?edit=${route.code ?? 'new'}`;
    default:
      return route.view === 'list' ? '' : `?view=${route.view}`;
  }
}
