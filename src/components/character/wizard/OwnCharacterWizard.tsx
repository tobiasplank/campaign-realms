/**
 * The wizard for an own character: opens the stored one or starts a new one,
 * with the rules and parties of its campaign, around the editor
 * (CharacterWizard.tsx), which DM roles use as well (PlayerCharacterEditor.tsx,
 * NpcClassEditor.tsx).
 */
import { useEffect, useMemo, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import IdentityGate from '../../identity/IdentityGate';
import EditGate from '../EditGate';
import EditHold from '../EditHold';
import type { CharacterDraft } from './types';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import type { Identity } from '../../../lib/crypto/identity';
import type { CharacterRecord, WizardCampaign } from '../../../lib/characters/wire';
import { wizardRulesOptions, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { showToast } from '../../../lib/ui/toast';
import { localize } from '../../../lib/srd/content';
import { premadeDraftValues, type PremadeCharacter } from '../../../lib/premade/premade';
import { openOwnSection } from '../../../lib/characters/client';
import { withCurrentRefs, type ContentSource } from '../../../lib/rules/srd521/content';
import CampaignRulesGate from '../CampaignRulesGate';
import type { WizardParties } from './StepParty';
import { usePartyData } from '../../campaign/workspace/usePartyData';
import { partiesOf } from '../../../lib/campaign/parties';
import { readDraftCampaign } from '../../../lib/characters/draftCampaign';
import { draftOf, Editor, emptyDraft, type Stored } from './CharacterWizard';

/** Only for a character whose keys changed; it brings the handover of its inventory */
const RekeyNotice = later(() => import('../RekeyNotice'), { spinner: true });

interface OwnCharacterWizardProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  /** Existing character (edit page), or null for a new one */
  record: CharacterRecord | null;
  /** Campaign the character joins when completed (`?campaign=`) */
  campaign: WizardCampaign | null;
  cancelHref: string;
  /** Premade template to start from (`?premade=`); null if none or unknown */
  premade?: PremadeCharacter | null;
  /** True if `?premade=` named a template that doesn't exist (anymore) */
  premadeMissing?: boolean;
  /** Rules of the campaign the character already plays in: saved sheets are checked for the log */
  assignedRules?: CampaignCharacterRules | null;
  /** Campaign the character already plays in: the wizard gets a sharing step */
  assignedCampaign?: { id: string; title: string } | null;
}

/** A new draft from a premade template, adapted to the campaign's ability methods */
function premadeDraft(premade: PremadeCharacter, lang: Locale, campaign: WizardCampaign | null): CharacterDraft {
  const values = premadeDraftValues(premade, lang, campaign ? wizardRulesOptions(campaign.rules).abilityMethods : undefined);
  return { ...emptyDraft(), ...values };
}

/** Decrypts an existing character into a draft */
async function openRecord(record: CharacterRecord, identity: Identity): Promise<{ draft: CharacterDraft; stored: Stored } | null> {
  const [card, sheet, story] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
  ]);
  if ((!card.ok && card.reason === 'damaged') || (!sheet.ok && sheet.reason === 'damaged') || (!story.ok && story.reason === 'damaged')) {
    return null;
  }
  const stored: Stored = { id: record.id, publicId: record.publicId, keyVersion: record.keyVersion, handles: {}, saved: {}, from: {} };
  if (sheet.ok) {
    stored.handles.sheet = sheet.handle;
    stored.saved.sheet = JSON.stringify(sheet.value);
  }
  if (card.ok) {
    stored.handles.card = card.handle;
    stored.saved.card = JSON.stringify(card.value);
  }
  if (story.ok) {
    stored.handles.story = story.handle;
    stored.saved.story = JSON.stringify(story.value);
  }
  stored.from = { ...stored.saved };
  return { draft: draftOf(card.ok ? card.value : null, sheet.ok ? sheet.value : null, story.ok ? story.value : null), stored };
}

function Loader({
  identity,
  record,
  premade,
  premadeMissing,
  assignedCampaign = null,
  ...rest
}: Omit<Parameters<typeof Editor>[0], 'initial' | 'initialStored' | 'sharing'> & {
  record: CharacterRecord | null;
  premade?: PremadeCharacter | null;
  premadeMissing?: boolean;
  assignedCampaign?: { id: string; title: string } | null;
}) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; draft: CharacterDraft; stored: Stored | null }>(() =>
    record
      ? { kind: 'loading' }
      : { kind: 'ready', draft: premade ? premadeDraft(premade, rest.lang, rest.campaign) : emptyDraft(), stored: null },
  );
  // Tell the player where the values come from, once per page load.
  useEffect(() => {
    if (record) return;
    const t = rest.dictionary.premade;
    if (premade) showToast(formatMessage(t.wizardNotice, { name: localize(premade.name, rest.lang) }), 'info', 8000);
    else if (premadeMissing) showToast(t.wizardUnavailable, 'warning', 8000);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the notice shows once per page load
  }, []);
  useEffect(() => {
    if (!record || record.rekeyRequired) return;
    void openRecord(record, identity).then((result) =>
      setState(
        result
          ? // Campaign content may have changed since the last save: picks name its current revision
            { kind: 'ready', draft: { ...result.draft, build: withCurrentRefs(result.draft.build, rest.content) }, stored: result.stored }
          : { kind: 'failed' },
      ),
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the content is fixed while the wizard is open
  }, [record, identity]);

  // Edits must not be saved with keys the former campaign still holds.
  if (record?.rekeyRequired) {
    return (
      <div className="max-w-xl mx-auto my-10">
        <RekeyNotice record={record} identity={identity} labels={rest.dictionary.characters.campaign} handoverLabels={rest.dictionary.characters.handover} />
      </div>
    );
  }
  if (state.kind === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div className="max-w-xl mx-auto my-10">
        <Alert tone="danger">{rest.dictionary.characterWizard.loadFailed}</Alert>
      </div>
    );
  }
  const sharing = record?.campaignId && assignedCampaign && assignedCampaign.id === record.campaignId ? { record, campaign: assignedCampaign } : null;
  return (
    <Editor
      {...rest}
      identity={identity}
      initial={state.draft}
      initialStored={state.stored}
      initialReserve={Boolean(record?.reserveCampaignId)}
      levelLocked={record?.status === 'complete'}
      sharing={sharing}
    />
  );
}

type BodyProps = Omit<OwnCharacterWizardProps, 'userId'> & { identity: Identity; dictionary: TranslationDictionary };

/** In a campaign: parties first, so the options follow the chosen parties */
function CampaignBody({ campaignId, ...props }: BodyProps & { campaignId: string }) {
  const data = usePartyData(campaignId, props.identity, props.lang);
  const memberId = props.record?.campaignId === campaignId ? props.record.id : null;
  // Parties chosen for this draft before it was closed (draftCampaign.ts)
  const [chosen, setChosen] = useState<string[]>(() => {
    const note = props.record && !memberId ? readDraftCampaign(props.record.id) : null;
    return note && note.campaign === props.campaign?.publicId ? note.parties : [];
  });
  // Requested memberships count in the wizard; the DM review counts accepted ones
  const partyIds = useMemo(() => (memberId ? partiesOf(memberId, data.memberships) : chosen), [memberId, data.memberships, chosen]);
  if (!data.ready && !data.failed) {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  return <Body {...props} campaignId={campaignId} partyIds={partyIds} parties={{ campaignId, data, memberId, chosen, setChosen }} />;
}

function Body({
  lang,
  identity,
  dictionary,
  sources,
  record,
  campaign,
  cancelHref,
  campaignId,
  partyIds,
  parties,
  premade,
  premadeMissing,
  assignedRules,
  assignedCampaign,
}: BodyProps & { campaignId: string | null; partyIds?: readonly string[]; parties?: WizardParties }) {
  return (
    <CampaignRulesGate sources={sources} campaignId={campaignId} characterId={record?.id ?? null} partyIds={partyIds} identity={identity} dictionary={dictionary}>
      {(content) => (
        <Loader
          lang={lang}
          identity={identity}
          content={content}
          dictionary={dictionary}
          record={record}
          campaign={campaign}
          cancelHref={cancelHref}
          parties={parties}
          campaignId={campaignId}
          premade={premade}
          premadeMissing={premadeMissing}
          assignedRules={assignedRules}
          assignedCampaign={assignedCampaign}
        />
      )}
    </CampaignRulesGate>
  );
}

function OwnCharacterWizard({ userId, ...props }: OwnCharacterWizardProps) {
  const dictionary = getTranslations(props.lang);
  const campaignId = props.campaign?.id ?? props.record?.campaignId ?? null;
  // A draft opened without `?campaign=` goes back to the campaign it was started for;
  // the server checks the membership again
  const [returning] = useState(() => {
    const { record } = props;
    if (props.campaign || !record || record.campaignId || record.status === 'complete') return null;
    const note = readDraftCampaign(record.id);
    if (!note) return null;
    const url = new URL(window.location.href);
    if (url.searchParams.has('campaign')) return null;
    url.searchParams.set('campaign', note.campaign);
    return url.pathname + url.search;
  });
  useEffect(() => {
    if (returning) window.location.replace(returning);
  }, [returning]);
  if (returning) {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <EditGate record={props.record} identity={identity} lang={props.lang} hold={EditHold}>
          {campaignId ? (
            <CampaignBody {...props} identity={identity} dictionary={dictionary} campaignId={campaignId} />
          ) : (
            <Body {...props} identity={identity} dictionary={dictionary} campaignId={null} />
          )}
        </EditGate>
      )}
    </IdentityGate>
  );
}

export default withRules(OwnCharacterWizard);
