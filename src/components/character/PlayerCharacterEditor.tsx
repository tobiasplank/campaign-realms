/**
 * A DM role edits a player's character with the player's own wizard
 * (documentation/20261228_plan_edit_for_player_and_approvals.md, section 1).
 * Only what differs is stored, as an edit the owner's browser takes over
 * (src/lib/characters/edits.ts); an edit that still waits is laid over the
 * sheet, so nobody starts again.
 */
import { useEffect, useMemo, useState } from 'react';
import { withRules } from '../base/withRules';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import CampaignRulesGate from './CampaignRulesGate';
import { draftOf, Editor, toSections, type ForPlayer, type Stored } from './wizard/CharacterWizard';
import type { CharacterDraft } from './wizard/types';
import { createRulesLabels, type RulesLabels } from './labels';
import { reportSheetSave } from './logReport';
import { useAllowances } from './useAllowances';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import '../../i18n/parts/identity';
import type { TranslationDictionary } from '../../i18n/en';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { toConformRules, toRulesOptions, type CampaignCharacterRules } from '../../lib/campaign/rules';
import { applyEdit, editConflicts, makeEdit, type CharacterEdit, type EditableSections, type EditPart } from '../../lib/characters/edits';
import { CharacterApiError, fetchCampaignCharacter } from '../../lib/characters/client';
import { fetchEdit, isUnsure, openEditAsDm, saveEdit, withdrawEdit } from '../../lib/characters/editStore';
import { openGrantedSection } from '../../lib/characters/sharing';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import { withCurrentRefs, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import { SECTION_VERSION } from '../../lib/rules/srd521/parse';
import { formatMessage } from '../../lib/ui/format';
import { queueToast } from '../../lib/ui/toast';

interface PlayerCharacterEditorProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CampaignCharacterRecord;
  rules: CampaignCharacterRules;
  /** The character's page in the campaign */
  doneHref: string;
}

type LoaderProps = Omit<PlayerCharacterEditorProps, 'userId' | 'sources'> & { identity: Identity; content: RulesContent; dictionary: TranslationDictionary };

/** What the wizard makes of a draft; without a story when the DM roles can't read it */
function editableOf(draft: CharacterDraft, labels: RulesLabels, content: RulesContent, withStory: boolean): EditableSections {
  const { card, sheet, story } = toSections(draft, labels, resolveBuild(draft.build, content), content);
  if (!card) throw new Error('missing-name');
  return { card, sheet, story: withStory ? (story ?? { version: SECTION_VERSION, fields: draft.story }) : null };
}

async function load({ record: { id, publicId, campaignId }, identity, content }: Pick<LoaderProps, 'record' | 'identity' | 'content'>) {
  const [keys, response] = await Promise.all([ensureCampaignKeys(campaignId, identity), fetchEdit(campaignId, id)]);
  // After the edit: the player's browser takes edits over at any time, and one that is gone stands in the character by then
  const record = await fetchCampaignCharacter(campaignId, publicId);
  const ownerKeys = record.owner.signingKeys;
  const [card, sheet, story] = await Promise.all([
    openGrantedSection(record.id, 'card', record.sections.card, ownerKeys, keys),
    openGrantedSection(record.id, 'sheet', record.sections.sheet, ownerKeys, keys),
    openGrantedSection(record.id, 'story', record.sections.story, ownerKeys, keys),
  ]);
  if (!card.ok || !sheet.ok) throw new Error('sheet-locked');
  const stored: EditableSections = { card: card.value, sheet: sheet.value, story: story.ok ? story.value : null };
  const sectionKeys = { sheet: sheet.handle.key, story: story.ok ? story.handle.key : null };
  const former = response.edit ? await openEditAsDm(response.edit, { characterId: record.id, campaignId: record.campaignId }, keys, sectionKeys) : null;
  const shown = former ? applyEdit(stored, former) : stored;
  const current = (sections: EditableSections): CharacterDraft => {
    const draft = draftOf(sections.card, sections.sheet, sections.story);
    return { ...draft, build: withCurrentRefs(draft.build, content) };
  };
  return {
    keys,
    stored,
    shown,
    sheetRevision: sheet.handle.revision,
    sectionKeys,
    response,
    former,
    /** The player changed the same parts since the waiting edit was made */
    conflicts: former ? await editConflicts(record.id, stored, former) : [],
    opened: current(stored),
    draft: current(shown),
  };
}

type Loaded = Awaited<ReturnType<typeof load>>;

const partNames = (parts: readonly EditPart[], dictionary: TranslationDictionary, lang: Locale): string =>
  new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts.map((part) => dictionary.characterEdits.parts[part]));

function PlayerEditor({ loaded, ...props }: LoaderProps & { loaded: Loaded }) {
  const { lang, record, rules, doneHref, identity, content, dictionary } = props;
  const t = dictionary.characterEdits;
  const { name } = record.owner;
  const { points: allowed } = useAllowances();
  const initialStored = useMemo((): Stored => ({ id: record.id, publicId: record.publicId, keyVersion: record.keyVersion, handles: {}, saved: {}, from: {} }), [record]);

  const forPlayer = useMemo((): ForPlayer => {
    const { stored, response, former, conflicts, opened } = loaded;
    const withStory = stored.story !== null;
    const save = async (draft: CharacterDraft) => {
      const labels = createRulesLabels(dictionary, lang, content, draft.references);
      const drafted = editableOf(draft, labels, content, withStory);
      const failed = (err: unknown): never => {
        console.error('[characters] Saving the edit for the player failed:', err);
        throw new CharacterApiError(err instanceof CharacterApiError ? err.status : 500, isUnsure(err) ? t.saveUnsure : err instanceof CharacterApiError && err.status !== 500 ? err.message : t.saveFailed);
      };
      const store = async ({ keys, stored, sheetRevision, sectionKeys, response }: Loaded, edit: CharacterEdit) => ({
        before: stored,
        after: applyEdit(stored, edit),
        logId: await saveEdit({ response, character: record, keys, identity, edit, current: { sections: stored, sheetRevision, keys: sectionKeys } }),
      });
      /** The player's browser took the waiting edit over while this one was made: what was shown here is the character now */
      const storeAnew = async (err: unknown) => {
        if (!former || !(err instanceof CharacterApiError && err.status === 409)) throw err;
        const now = await load({ record, identity, content });
        if (now.response.edit) throw err;
        const rest = await makeEdit(record.id, loaded.shown, editableOf(loaded.draft, labels, content, withStory), drafted, null);
        return rest && store(now, rest);
      };
      const edit = await makeEdit(record.id, stored, editableOf(opened, labels, content, withStory), drafted, former);
      if (!edit) {
        if (response.edit) await withdrawEdit(record.campaignId, record.id, response.edit).catch(failed);
        queueToast(response.edit ? t.withdrawn : t.unchanged);
        return;
      }
      const saved = await store(loaded, edit).catch(storeAnew).catch(failed);
      if (!saved) {
        queueToast(t.unchanged);
        return;
      }
      const { before, after, logId } = saved;
      await reportSheetSave({
        campaignId: record.campaignId,
        logId,
        identity,
        characterName: after.card.name,
        before: before.sheet,
        after: after.sheet,
        content,
        labels,
        dictionary,
        options: { ...toRulesOptions(rules), maxStartingLevel: undefined, maxLevel: after.sheet.build.level },
        conform: toConformRules(rules, false),
        allowed,
      });
      queueToast(formatMessage(t.saved, { name }));
    };
    return {
      playerOnly: { story: withStory ? null : formatMessage(t.storyHidden, { name }) },
      hint: formatMessage(t.hint, { name }),
      notice: response.edit && !former ? t.replaces : conflicts.length > 0 ? formatMessage(t.changedSince, { name, parts: partNames(conflicts, dictionary, lang) }) : null,
      save,
      doneHref,
    };
  }, [loaded, dictionary, lang, content, record, identity, rules, allowed, name, t, doneHref]);

  return (
    <Editor
      lang={lang}
      identity={identity}
      content={content}
      dictionary={dictionary}
      initial={loaded.draft}
      initialStored={initialStored}
      campaign={null}
      campaignId={record.campaignId}
      cancelHref={doneHref}
      levelLocked
      forPlayer={forPlayer}
    />
  );
}

function Loader(props: LoaderProps) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; loaded: Loaded }>({ kind: 'loading' });
  useEffect(() => {
    load(props)
      .then((loaded) => setState({ kind: 'ready', loaded }))
      .catch((err) => {
        console.error('[characters] Opening the character for editing failed:', err);
        setState({ kind: 'failed' });
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- opened once; content that changes later reaches the wizard as its prop
  }, []);

  if (state.kind === 'ready') return <PlayerEditor {...props} loaded={state.loaded} />;
  if (state.kind === 'failed') {
    return (
      <div className="max-w-xl mx-auto my-10">
        <Alert tone="danger">{props.dictionary.characterEdits.loadFailed}</Alert>
      </div>
    );
  }
  return (
    <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
      <Icon name="loader" className="animate-spin text-accent" />
    </p>
  );
}

function PlayerCharacterEditor({ userId, sources, ...props }: PlayerCharacterEditorProps) {
  const dictionary = getTranslations(props.lang);
  const { record } = props;
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <CampaignRulesGate sources={sources} campaignId={record.campaignId} characterId={record.id} identity={identity} dictionary={dictionary}>
          {(content) => <Loader {...props} identity={identity} content={content} dictionary={dictionary} />}
        </CampaignRulesGate>
      )}
    </IdentityGate>
  );
}

export default withRules(PlayerCharacterEditor);
