/**
 * Encounters pages (phase P5): DM roles prepare encounters (P5c), start a
 * prepared or a quick one and run it (P5d); players follow the running one
 * and roll their own initiative. The running fight lives on its own page
 * (`view` 'fight', plan session one feedback S1); the list page points there.
 * Prepared encounters are DM-only campaign content; running encounters are
 * encrypted events. Everything is decrypted in the browser.
 *
 * This file opens the reader's identity and picks the page (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): DM roles DmEncounters.tsx,
 * players PlayerEncounters.tsx, ended fights HistoryEncounters.tsx.
 */
import { useEffect } from 'react';
import { later } from '../base/Later';
import { withRules } from '../base/withRules';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/identity';
import DmEncounters from './DmEncounters';
import type { EncountersAppProps } from './encounterPages';
import EncounterRun from './EncounterRunLater';

// DM roles, whose page is the largest, need neither of them; for the others the file comes while the keys load
const PlayerEncounters = later(() => import('./PlayerEncounters'), { spinner: true });
const HistoryEncounters = later(() => import('./HistoryEncounters'), { spinner: true });

function EncountersApp(props: EncountersAppProps) {
  const dictionary = getTranslations(props.lang);
  useEffect(() => {
    if (props.view === 'history') HistoryEncounters.preload();
    else if (!props.isDm) PlayerEncounters.preload();
  }, [props.view, props.isDm]);
  // The fight page opens the fight in any case: its file comes while the keys and events load
  useEffect(() => {
    if (props.view === 'fight') EncounterRun.preload();
  }, [props.view]);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (
        <SheetLinkProvider records={props.records} userId={props.userId} campaignPublicId={props.campaignPublicId} dictionary={dictionary}>
          {props.view === 'history' ? (
            <HistoryEncounters {...props} identity={identity} dictionary={dictionary} />
          ) : props.isDm ? (
            <DmEncounters {...props} identity={identity} dictionary={dictionary} />
          ) : (
            <PlayerEncounters {...props} identity={identity} dictionary={dictionary} />
          )}
        </SheetLinkProvider>
      )}
    </IdentityGate>
  );
}

export default withRules(EncountersApp);
