/**
 * Hands an island the SRD rules data from files the browser keeps, instead
 * of a copy in every page (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S7). The page names the files
 * (`pageRulesFiles`) and asks for them in its head, so they mostly wait here
 * already.
 */
import { useCallback, useEffect, useState, type ComponentType } from 'react';
import Alert from './Alert';
import Button from './Button';
import Icon from './Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { readRulesSources, readSrdNames } from '../../lib/srd/rulesFiles';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';

interface FileProps {
  /** Addresses of the rules files */
  rulesFiles: string[];
}

function withFiles<P extends { lang: Locale }, T>(read: (files: readonly string[]) => Promise<T>, render: (props: P, data: T) => React.ReactNode) {
  return function WithRules(props: P & FileProps) {
    const [data, setData] = useState<T | null>(null);
    const [failed, setFailed] = useState(false);
    const files = props.rulesFiles.join(' ');
    const waiting = useDelayedFlag(data === null && !failed);

    const load = useCallback(() => {
      let active = true;
      setFailed(false);
      read(files.split(' ')).then(
        (loaded) => active && setData(() => loaded),
        (err: unknown) => {
          console.error('[srd] Loading the rules files failed:', err);
          if (active) setFailed(true);
        },
      );
      return () => {
        active = false;
      };
    }, [files]);
    useEffect(load, [load]);

    if (data !== null) return <>{render(props, data)}</>;
    if (!failed && !waiting) return null;
    const t = getTranslations(props.lang).srdEntry;
    return (
      <div className="mx-auto my-10 max-w-xl space-y-5 rounded-xl border border-line bg-surface p-6">
        {failed ? (
          <>
            <Alert tone="danger">{t.errors.rulesFailed}</Alert>
            <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={load}>
              {t.retry}
            </Button>
          </>
        ) : (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Icon name="loader" className="animate-spin text-accent" />
            {t.rulesLoading}
          </p>
        )}
      </div>
    );
  };
}

/** The island with `rulesFiles` in place of `sources` */
export function withRules<P extends { lang: Locale; sources: ContentSource[] }>(Island: ComponentType<P>) {
  return withFiles<Omit<P, 'sources'> & { lang: Locale }, ContentSource[]>(readRulesSources, (props, sources) => <Island {...(props as unknown as P)} sources={sources} />);
}

/** The island with `rulesFiles` in place of `srd`; `srdKinds` leaves only these kinds */
export function withSrdNames<P extends { lang: Locale; srd: SrdIndexEntry[] }>(Island: ComponentType<P>) {
  return withFiles<Omit<P, 'srd'> & { lang: Locale; srdKinds?: string[] }, SrdIndexEntry[]>(readSrdNames, ({ srdKinds, ...props }, entries) => (
    <Island {...(props as unknown as P)} srd={srdKinds ? entries.filter((entry) => srdKinds.includes(entry.kind)) : entries} />
  ));
}
