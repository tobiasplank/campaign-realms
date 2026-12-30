/**
 * Search within the current wizard step (character wizard): a field above
 * the step (beside its title) filters its options with the word rules of the sheet search
 * (`textsMatch`) and never changes the step. Ctrl+F (Cmd+F) focuses it; a
 * second Ctrl+F in the field opens the browser search. Steps filter their
 * lists with `useWizardFilter` or wrap single options in `WizardSearchHit`.
 */
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import SearchField from '../SearchField';
import { textsMatch } from '../../../lib/sheetSearch/search';
import '../../../styles/wizard.css';

export interface WizardSearchLabels {
  label: string;
  placeholder: string;
  clearLabel: string;
}

type Texts = readonly (string | null | undefined)[];

interface WizardFilter {
  /** A query is entered */
  active: boolean;
  matches: (texts: Texts) => boolean;
}

const ALL: WizardFilter = { active: false, matches: () => true };
const WizardSearchContext = createContext<WizardFilter>(ALL);

/** The filter of the current step; matches everything outside a searching wizard */
export const useWizardFilter = (): WizardFilter => useContext(WizardSearchContext);

/** Renders `children` only while they match the query */
export function WizardSearchHit({ texts, children }: { texts: Texts; children: ReactNode }) {
  return useWizardFilter().matches(texts) ? <>{children}</> : null;
}

/** Shows everything inside, e.g. all options of a group whose title matched */
export function WizardSearchAll({ children }: { children: ReactNode }) {
  return <WizardSearchContext.Provider value={ALL}>{children}</WizardSearchContext.Provider>;
}

function WizardSearchProvider({ query, children }: { query: string; children: ReactNode }) {
  const value = useMemo<WizardFilter>(() => (query.trim() ? { active: true, matches: (texts) => textsMatch(query, texts) } : ALL), [query]);
  return <WizardSearchContext.Provider value={value}>{children}</WizardSearchContext.Provider>;
}

function WizardSearchField({ value, onChange, labels }: { value: string; onChange: (value: string) => void; labels: WizardSearchLabels }) {
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return;
      if (document.activeElement === input.current) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="realm-wizard-head__search">
      <SearchField label={labels.label} hideLabel value={value} onChange={onChange} placeholder={labels.placeholder} clearLabel={labels.clearLabel} inputRef={input} />
    </div>
  );
}

/** What a searching wizard hands to `Wizard`, so the others load none of it */
export const wizardSearch = (labels: WizardSearchLabels) => ({ labels, Field: WizardSearchField, Provider: WizardSearchProvider });
