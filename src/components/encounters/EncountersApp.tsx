/**
 * Encounters pages (phase P5): DM roles prepare encounters (P5c), start a
 * prepared or a quick one and run it (P5d); players follow the running one
 * and roll their own initiative. The running fight lives on its own page
 * (`view` 'fight', plan session one feedback S1); the list page points there.
 * Prepared encounters are DM-only campaign content; running encounters are
 * encrypted events. Everything is decrypted in the browser.
 *
 * This file opens the reader's identity and picks the page, which loads on its
 * own (laterViews.ts) (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): DM roles DmEncounters.tsx,
 * players PlayerEncounters.tsx, ended fights HistoryEncounters.tsx.
 */
import { useEffect } from 'react';
import { withRules } from '../base/withRules';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/identity';
import { whenIdle } from '../../lib/ui/whenIdle';
import type { EncountersAppProps } from './encounterPages';
import { loadWatch, useLiveCharacters } from './useLiveCharacters';
import { DmEncounters, HistoryEncounters, PlayerEncounters, preloadViews } from './laterViews';

function EncountersApp(pageProps: EncountersAppProps) {
  const live = useLiveCharacters(pageProps.campaignId, pageProps.userId, pageProps, pageProps.view !== 'history');
  const props = { ...pageProps, ...live };
  const dictionary = getTranslations(props.lang);
  useEffect(() => preloadViews(props.view, props.isDm), [props.view, props.isDm]);
  // A change may arrive while there is no network: its code is here by then
  useEffect(() => (pageProps.view === 'history' ? undefined : whenIdle(() => void loadWatch().catch(() => undefined))), [pageProps.view]);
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
