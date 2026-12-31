/**
 * An NPC with class levels in the character wizard (plan
 * 20261229_plan_npc_like_characters.md, phase 3): the same steps, checklist
 * and saving as for a character. DM roles only. Picture, role and story are
 * changed on the NPC's page and stay as they are here.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import IdentityGate from '../../identity/IdentityGate';
import { draftOf, Editor, toSections, type ForPlayer, type Stored } from '../../character/wizard/CharacterWizard';
import type { CharacterDraft } from '../../character/wizard/types';
import { createRulesLabels } from '../../character/labels';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/npcs';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { npcPath } from '../../../lib/campaign/paths';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import { CharacterApiError } from '../../../lib/characters/client';
import { commonerContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, withCurrentRefs, type ContentSource } from '../../../lib/rules/srd521/content';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../lib/npcs/client';
import { parseNpcStatBlockSheet } from '../../../lib/npcs/statBlock';

export interface NpcEditorProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  npcPublicId: string;
}

type LoaderProps = NpcEditorProps & { sources: ContentSource[]; identity: Identity; dictionary: TranslationDictionary };

function NpcClassEditor(props: NpcEditorProps & { sources: ContentSource[] }) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

async function load({ campaignId, npcPublicId, sources, identity }: LoaderProps) {
  const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
  const record = list.records.find((entry) => entry.publicId === npcPublicId);
  if (!record || !keys.dmKeypair) throw new Error('npc not found');
  const [card, sheet, context] = await Promise.all([openNpcSection(record, 'card', list, keys, identity), openNpcSection(record, 'sheet', list, keys, identity), loadCampaignContext(campaignId, keys, identity)]);
  if (!card.ok) throw new Error(`card ${card.reason}`);
  // A stat block in the sheet section is replaced by the class levels
  const statBlock = !sheet.ok && sheet.reason === 'damaged' ? await openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity) : null;
  if (!sheet.ok && sheet.reason !== 'missing' && !statBlock?.ok) throw new Error(`sheet ${sheet.reason}`);
  // NPCs are DM content: every campaign option counts as unlocked, as for commoners
  const content = createRulesContent(commonerContentSources(sources, context.library.ruleset.manifest, context.library.entries, context.revisions));
  const draft = draftOf(card.value, sheet.ok ? sheet.value : null, null);
  return {
    record,
    list,
    keys,
    content,
    card: { value: card.value, handle: card.handle },
    /** Null when the class levels are the first, or replace a stat block */
    sheet: sheet.ok ? { handle: sheet.handle } : null,
    replacesStatBlock: Boolean(statBlock?.ok),
    draft: { ...draft, build: withCurrentRefs(draft.build, content) },
  };
}

type Loaded = Awaited<ReturnType<typeof load>>;

function NpcEditor({ loaded, lang, campaignId, campaignPublicId, identity, dictionary }: LoaderProps & { loaded: Loaded }) {
  const { record, content } = loaded;
  const n = dictionary.npcs;
  const doneHref = npcPath(campaignPublicId, record.publicId);
  const initialStored = useMemo((): Stored => ({ id: record.id, publicId: record.publicId, keyVersion: record.keyVersion, handles: {}, saved: {}, from: {} }), [record]);
  // After a sheet that could not be stored the card already is
  const card = useRef(loaded.card);

  const forPlayer = useMemo((): ForPlayer => {
    const { list, keys, sheet: stored, replacesStatBlock } = loaded;
    const name = loaded.card.value.name || n.unnamed;
    const save = async (draft: CharacterDraft) => {
      const labels = createRulesLabels(dictionary, lang, content, draft.references);
      const { sheet } = toSections(draft, labels, resolveBuild(draft.build, content), content);
      // Only saving needs them, so the page opens without
      const [{ changeNpcCard, NpcProfileChanged, withLevel }, { saveNpcSheet }] = await Promise.all([import('../../../lib/npcs/profileStore'), import('../../../lib/npcs/saving')]).catch((err: unknown) => {
        console.error('[npc sheet] Loading failed:', err instanceof Error ? err.name : 'unknown');
        throw new CharacterApiError(500, n.failedAction);
      });
      try {
        card.current = await changeNpcCard(record, card.current, (newest) => withLevel(newest, loaded.card.value.name, draft.name, draft.build.level), keys, identity);
        await saveNpcSheet(record, sheet, stored, null, list, keys, identity);
      } catch (err) {
        console.error('[npc sheet] Saving failed:', err instanceof Error ? err.name : 'unknown');
        if (err instanceof NpcProfileChanged) throw new CharacterApiError(409, dictionary.characters.errors.revisionConflict);
        throw new CharacterApiError(err instanceof CharacterApiError ? err.status : 500, err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : n.failedAction);
      }
      queueToast(n.sheetSaved);
    };
    return {
      playerOnly: { story: n.sheetElsewhere },
      hint: '',
      notice: replacesStatBlock ? n.sheetReplacesStatBlock : null,
      save,
      doneHref,
      npc: { title: formatMessage(stored ? n.sheetEditTitle : n.sheetCreateTitle, { name }), subtitle: n.sheetSubtitle, submitLabel: n.sheetSubmit, create: !stored },
    };
  }, [loaded, record, content, dictionary, lang, identity, n, doneHref]);

  return <Editor lang={lang} identity={identity} content={content} dictionary={dictionary} initial={loaded.draft} initialStored={initialStored} campaign={null} campaignId={campaignId} cancelHref={doneHref} forPlayer={forPlayer} />;
}

function Loader(props: LoaderProps) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; loaded: Loaded }>({ kind: 'loading' });
  useEffect(() => {
    let active = true;
    load(props)
      .then((loaded) => active && setState({ kind: 'ready', loaded }))
      .catch((err: unknown) => {
        console.error('[npc sheet] Loading failed:', err);
        if (active) setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opened once; what others change later is a conflict when it is stored
  }, []);

  const t = props.dictionary.npcs;
  if (state.kind === 'ready') return <NpcEditor {...props} loaded={state.loaded} />;
  if (state.kind === 'failed') return <Alert tone="danger">{t.failed}</Alert>;
  return (
    <p className="flex items-center gap-2 text-sm text-fg-muted">
      <Icon name="loader" className="animate-spin text-accent" />
      {t.loading}
    </p>
  );
}

export default withRules(NpcClassEditor);
