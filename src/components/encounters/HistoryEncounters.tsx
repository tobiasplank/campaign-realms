/** The history page of the encounters module (S1b; split from EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9) */
import { useEffect, useMemo, useState } from 'react';
import '../../i18n/parts/encounters';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { listHref, type OpenEncountersProps } from './encounterPages';
import { FightHistory } from './laterViews';
import { useCharacterPortraits } from './useCharacterPortraits';
import { useFightHistory } from './useFightReports';

/** Ended fights for every member; DM browsers fill in missing reports (S1b) */
export default function HistoryEncounters({ identity, dictionary, ...props }: OpenEncountersProps) {
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [keysFailed, setKeysFailed] = useState(false);
  useEffect(() => {
    void ensureCampaignKeys(props.campaignId, identity)
      .then(setKeys)
      .catch((err) => {
        console.error('[encounters] Opening the keys failed:', err);
        setKeysFailed(true);
      });
  }, [props.campaignId, identity]);
  const portraits = useCharacterPortraits(props.records, keys);
  const own = useMemo(() => new Set(props.isDm ? [] : props.ownRecords.map((record) => record.id)), [props.isDm, props.ownRecords]);
  const { history, failed, reload } = useFightHistory(props.campaignId, keys, identity, props.isDm && props.history !== 0, dictionary.encounters.history.blocked);
  return <FightHistory dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} keys={keys} identity={identity} sources={props.sources} isDm={props.isDm} onChanged={reload} history={history} failed={failed || keysFailed} portraits={portraits} listHref={listHref(props.campaignBase)} own={own} />;
}
