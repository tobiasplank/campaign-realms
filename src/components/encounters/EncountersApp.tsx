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
import { useEffect, useState } from 'react';
import { later } from '../base/Later';
import { withRules } from '../base/withRules';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/identity';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { whenIdle } from '../../lib/ui/whenIdle';
import type { EncountersAppProps, HeldCharacters } from './encounterPages';
import { DmEncounters, HistoryEncounters, PlayerEncounters, preloadViews } from './laterViews';

const LiveCharacters = later(() => import('./LiveCharacters'));
const EDIT_TABLES = ['character_edits'] as const;

function EncountersApp(pageProps: EncountersAppProps) {
  const { campaignId, view } = pageProps;
  const [held, setHeld] = useState<HeldCharacters>({ records: pageProps.records, ownRecords: pageProps.ownRecords });
  const props = { ...pageProps, ...held };
  // An edit that was taken over leaves the table; ended fights keep the characters as they were
  const [look, setLook] = useState(0);
  useRealtime(campaignId, EDIT_TABLES, (signals) => {
    if (signals.length === 0 || signals.some(({ op }) => op === 'DELETE')) setLook((count) => count + 1);
  }, { throttleMs: 1500, enabled: view !== 'history' });
  const dictionary = getTranslations(props.lang);
  useEffect(() => preloadViews(props.view, props.isDm), [props.view, props.isDm]);
  // A change may arrive while there is no network: its code is here by then
  useEffect(() => whenIdle(LiveCharacters.preload), []);
  return (
    <>
    {look > 0 && <LiveCharacters campaignId={campaignId} own={pageProps.ownRecords.length > 0} look={look} onFresh={setHeld} />}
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
    </>
  );
}

export default withRules(EncountersApp);
