/**
 * NPCs of a campaign as a table or as cards (player management, tab "NPCs";
 * plan 20261211_plan_phaseP2e_npcs). DM roles create NPCs, reveal or hide
 * them, assign them to a member and add them to parties. Members see the
 * NPCs that are revealed, assigned to them or in one of their parties; an
 * unrevealed NPC shows as "unknown member".
 */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import Tag from '../../base/Tag';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { showToast } from '../../../lib/ui/toast';
import CharacterAvatar from '../../character/CharacterAvatar';
import { formatMessage } from '../../../lib/ui/format';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { loadCampaignLibrary } from '../../../lib/campaignContent/library';
import { localize } from '../../../lib/srd/content';
import { validateContentData, type CommonerGmData, type CommonerProfileData } from '../../../lib/srd/schema';
import { parseCharacterBuild } from '../../../lib/rules/srd521/parse';
import { SECTION_VERSION, STORY_FIELDS, type CharacterCardSection, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import { assignNpc, createNpc, fetchNpcs, NpcNotesKept, npcCard, openNpcSection, setNpcRevealed } from '../../../lib/npcs/client';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import type { NpcCombatCopy } from '../../../lib/npcs/giveStore';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { PartyAssign, PartyLine } from '../workspace/CampaignParties';
import type { usePartyData } from '../workspace/usePartyData';
import { canBringCharacters } from '../../../lib/rbac';
import ViewToggle, { useOverviewView } from './ViewToggle';

const LIVE_TABLES = ['characters', 'campaign_npcs', 'character_key_grants', 'campaign_party_members'] as const;

interface NpcRow {
  record: NpcRecord;
  /** null when the card can't be opened (hidden from this member) */
  card: CharacterCardSection | null;
}

interface Props {
  campaignId: string;
  campaignPublicId: string;
  lang: string;
  isDm: boolean;
  identity: Identity;
  members: CampaignPlayer[];
  parties: ReturnType<typeof usePartyData>;
  /** NPC parties, shown above the NPCs that are in no party */
  partySection?: ReactNode;
  dictionary: TranslationDictionary;
}

/** A commoner profile to start a new NPC from */
interface Template {
  id: string;
  name: string;
  role: string;
  appearance: string;
  /** The commoner's stat block or class levels, copied when the DM keeps them */
  combat: NpcCombatCopy | null;
}

const STORY_INPUTS = ['appearance', 'personality', 'ideals', 'bonds', 'flaws', 'backstory'] as const;
type StoryInput = (typeof STORY_INPUTS)[number];

export default function NpcOverview({ campaignId, campaignPublicId, lang, isDm, identity, members, parties, partySection, dictionary }: Props) {
  const t = dictionary.npcs;
  const [view, setView] = useOverviewView('realm.players.npcs.view');
  const [list, setList] = useState<NpcListResponse | null>(null);
  const [rows, setRows] = useState<NpcRow[] | null>(null);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[] | null>(null);

  // "Create NPC" on the campaign dashboard links here with ?new=1
  useEffect(() => {
    if (!isDm) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('new') !== '1') return;
    setCreating(true);
    url.searchParams.delete('new');
    window.history.replaceState(null, '', url);
  }, [isDm]);

  // Commoner profiles as templates, loaded once the DM starts a new NPC
  useEffect(() => {
    if (!creating || templates || !keys) return;
    loadCampaignLibrary(campaignId, keys, identity)
      .then((library) =>
        setTemplates(
          library.entries
            .filter((entry) => entry.kind === 'commoner' && entry.payload.data.part === 'profile')
            .map((entry) => {
              const data = entry.payload.data as unknown as CommonerProfileData;
              const gm = library.entries.find((other) => other.kind === 'commoner' && other.payload.data.part === 'gm' && (other.payload.data as unknown as CommonerGmData).profile === entry.id);
              const gmData = gm ? (gm.payload.data as unknown as CommonerGmData) : null;
              const build = gmData?.build ? parseCharacterBuild(gmData.build) : null;
              const combat: NpcCombatCopy | null =
                gm && gmData?.statBlock && validateContentData('monster', gmData.statBlock, []).length === 0
                  ? { kind: 'statblock', ref: `campaign:${gm.id}`, name: entry.payload.name, data: gmData.statBlock }
                  : build
                    ? { kind: 'build', build }
                    : null;
              return {
                id: entry.id,
                name: localize(entry.payload.name, lang),
                role: data.role ? localize(data.role, lang) : '',
                appearance: data.appearance ? localize(data.appearance, lang) : '',
                combat,
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name, lang)),
        ),
      )
      .catch((err) => {
        console.warn('[npcs] Loading commoners failed:', err);
        setTemplates([]);
      });
  }, [creating, templates, keys, campaignId, identity, lang]);

  const load = useCallback(async () => {
    try {
      const [next, campaignKeys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const opened = await Promise.all(
        next.records.map(async (record): Promise<NpcRow> => {
          const card = await openNpcSection(record, 'card', next, campaignKeys, identity).catch(() => null);
          return { record, card: card?.ok ? card.value : null };
        }),
      );
      setList(next);
      setKeys(campaignKeys);
      setRows(opened);
      setFailed(false);
    } catch (err) {
      console.error('[npcs] Loading failed:', err);
      setFailed(true);
    }
  }, [campaignId, identity]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(campaignId, LIVE_TABLES, () => void load(), { throttleMs: 1500 });

  // With a party section the list below it holds the NPCs in no party
  const inParty = new Set(parties.memberships.map((membership) => membership.characterId));
  const shown = rows && partySection ? rows.filter((row) => !inParty.has(row.record.id)) : rows;

  const memberName = (id: string | null) => (id ? members.find((member) => member.id === id)?.name || dictionary.players.unnamedMember : null);
  const nameOf = (row: NpcRow) => (row.card ? row.card.name || t.unnamed : t.unknown);
  // Hidden NPCs stay plain text: there is nothing to open
  const nameLink = (row: NpcRow) =>
    row.card ? (
      <a className="font-semibold text-fg underline-offset-4 hover:text-accent hover:underline" href={`${campaignPlayersPath(campaignPublicId)}/npcs/${row.record.publicId}`}>
        {nameOf(row)}
      </a>
    ) : (
      nameOf(row)
    );

  const act = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action();
      showToast(message);
      await load();
    } catch (err) {
      console.error('[npcs] Action failed:', err);
      showToast(err instanceof NpcNotesKept ? t.notesKept : t.failedAction, 'danger');
    }
  };

  const assignment = (row: NpcRow) => {
    const name = memberName(row.record.settings.controllerId);
    return name ? formatMessage(t.playedBy, { name }) : t.withDm;
  };

  const visibility = (row: NpcRow) =>
    // A tag only marks what differs from the normal case
    row.record.settings.revealed ? null : <Tag variant="neutral">{t.hidden}</Tag>;

  // Opened by few, so it loads with the click
  const remove = async (record: NpcRecord) => {
    if (keys) await (await import('../../../lib/npcs/secretStore')).deleteNpcWithSecret(record, keys, identity);
  };

  const actions = (row: NpcRow) =>
    isDm ? (
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="realm-details-link" aria-expanded={open === row.record.id} onClick={() => setOpen(open === row.record.id ? null : row.record.id)}>
          {t.assign}
        </button>
        {keys && list && (
          <Button
            size="sm"
            variant="ghost"
            icon={row.record.settings.revealed ? 'eye-off' : 'eye'}
            onClick={() =>
              void act(
                () => setNpcRevealed(row.record, !row.record.settings.revealed, list, keys, identity),
                row.record.settings.revealed ? t.hiddenToast : t.revealedToast,
              )
            }
          >
            {row.record.settings.revealed ? t.hide : t.reveal}
          </Button>
        )}
        <ConfirmButton size="sm" variant="danger" icon="trash" confirmLabel={t.deleteConfirm} onConfirm={() => act(() => remove(row.record), t.deleted)}>
          {t.delete}
        </ConfirmButton>
      </div>
    ) : null;

  const details = (row: NpcRow) =>
    keys && list ? (
      <AssignPanel
        row={row}
        members={members.filter((member) => canBringCharacters(member.role))}
        dictionary={dictionary}
        campaignId={campaignId}
        parties={parties}
        onSave={(target, canPlay) => act(() => assignNpc(row.record, target, canPlay, list, keys, identity), t.assigned)}
      />
    ) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted max-w-3xl">{isDm ? t.intro : t.introPlayer}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle value={view} onChange={setView} labels={dictionary.players.view} />
          {isDm && !creating && (
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              {t.create}
            </Button>
          )}
        </div>
      </div>

      {failed && <Alert tone="danger">{t.failed}</Alert>}

      {creating && keys && (
        <CreateForm
          dictionary={dictionary}
          templates={templates ?? []}
          onCancel={() => setCreating(false)}
          onCreate={async (card, story, revealed, combat) => {
            try {
              const store = combat && (await (await import('../../../lib/npcs/giveStore')).readyCombat(combat));
              const created = await createNpc(campaignId, keys, identity, combat?.kind === 'build' ? { ...card, level: combat.build.level } : card, story, revealed);
              await store?.(campaignId, created.id, keys, identity);
              showToast(t.created);
              setCreating(false);
              await load();
            } catch (err) {
              console.error('[npcs] Creating failed:', err);
              showToast(t.failedAction, 'danger');
            }
          }}
        />
      )}

      {partySection}

      {partySection && shown && shown.length > 0 && <h2 className="font-serif text-lg font-bold text-heading">{t.withoutParty}</h2>}

      {!rows && !failed ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.loading}
        </p>
      ) : rows && rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{isDm ? t.empty : t.emptyPlayer}</p>
      ) : !shown || shown.length === 0 ? null : view === 'table' ? (
        <div className="overflow-x-auto rounded-xl border border-line realm-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-fg-muted whitespace-nowrap">
                <th className="px-4 py-2 font-medium">{t.columns.name}</th>
                <th className="px-4 py-2 font-medium">{t.columns.role}</th>
                <th className="px-4 py-2 font-medium">{t.columns.assigned}</th>
                <th className="px-4 py-2 font-medium">{t.columns.parties}</th>
                {isDm && <th className="px-4 py-2 font-medium">{t.columns.state}</th>}
                {isDm && (
                  <th className="px-4 py-2 font-medium">
                    <span className="sr-only">{t.columns.actions}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <Fragment key={row.record.id}>
                  <tr className="border-t border-line-subtle align-top">
                    <td className="px-4 py-3 font-semibold text-fg">{nameLink(row)}</td>
                    <td className="px-4 py-3 text-fg-secondary">{row.card?.classLabel ?? ''}</td>
                    <td className="px-4 py-3 text-fg-secondary">{assignment(row)}</td>
                    <td className="px-4 py-3">
                      <PartyLine characterId={row.record.id} data={parties} labels={dictionary.parties} />
                    </td>
                    {isDm && <td className="px-4 py-3">{visibility(row)}</td>}
                    {isDm && <td className="px-4 py-3">{actions(row)}</td>}
                  </tr>
                  {isDm && open === row.record.id && (
                    <tr>
                      <td colSpan={6} className="px-4 pb-3">
                        {details(row)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((row) => (
            <li key={row.record.id} className="rounded-xl border border-line realm-surface p-4 space-y-3">
              <div className="flex items-start gap-3">
                <CharacterAvatar portrait={row.card?.portrait ?? null} art={row.card?.art} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-semibold text-fg truncate">{nameLink(row)}</p>
                  {row.card?.classLabel && <p className="text-xs text-fg-muted">{row.card.classLabel}</p>}
                  <p className="flex items-center gap-1.5 text-xs text-fg-secondary">
                    <Icon name="user" className="text-fg-faint" />
                    {assignment(row)}
                  </p>
                  <PartyLine characterId={row.record.id} data={parties} labels={dictionary.parties} />
                </div>
                {isDm && visibility(row)}
              </div>
              {actions(row)}
              {isDm && open === row.record.id && details(row)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateForm({
  dictionary,
  templates,
  onCancel,
  onCreate,
}: {
  dictionary: TranslationDictionary;
  templates: Template[];
  onCancel: () => void;
  onCreate: (card: CharacterCardSection, story: CharacterStorySection, revealed: boolean, combat: NpcCombatCopy | null) => Promise<void>;
}) {
  const t = dictionary.npcs;
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [story, setStory] = useState<Record<StoryInput, string>>({ appearance: '', personality: '', ideals: '', bonds: '', flaws: '', backstory: '' });
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState('');
  const [copyCombat, setCopyCombat] = useState(true);
  const chosen = templates.find((entry) => entry.id === template) ?? null;

  // An independent copy: later changes to the commoner don't reach the NPC
  const applyTemplate = (id: string) => {
    setTemplate(id);
    const chosen = templates.find((entry) => entry.id === id);
    if (!chosen) return;
    setName(chosen.name);
    setRole(chosen.role);
    setStory((current) => ({ ...current, appearance: chosen.appearance }));
  };

  const submit = async () => {
    setBusy(true);
    const fields = Object.fromEntries(STORY_FIELDS.map((field) => [field, field === 'secrets' ? '' : story[field as StoryInput].trim()])) as CharacterStorySection['fields'];
    await onCreate(npcCard(name.trim(), role.trim()), { version: SECTION_VERSION, fields }, revealed, copyCombat ? (chosen?.combat ?? null) : null);
    setBusy(false);
  };

  return (
    <form
      className="space-y-4 rounded-xl border border-line-accent realm-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-1">
        <h3 className="font-serif text-lg font-bold text-heading">{t.createTitle}</h3>
        <p className="text-xs text-fg-muted">{t.createIntro}</p>
      </div>
      {templates.length > 0 && (
        <SelectField
          className="max-w-md"
          label={t.template}
          hint={t.templateHint}
          value={template}
          onChange={applyTemplate}
          options={[{ value: '', label: t.noTemplate }, ...templates.map((entry) => ({ value: entry.id, label: entry.role ? `${entry.name} (${entry.role})` : entry.name }))]}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.name} value={name} onChange={setName} required maxLength={80} />
        <TextField label={t.role} value={role} onChange={setRole} hint={t.roleHint} maxLength={80} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {STORY_INPUTS.map((field) => (
          <TextField key={field} label={t[field]} value={story[field]} onChange={(value) => setStory({ ...story, [field]: value })} rows={field === 'backstory' ? 5 : 3} maxLength={4000} />
        ))}
      </div>
      {chosen?.combat && (
        <Toggle
          checked={copyCombat}
          onChange={setCopyCombat}
          label={chosen.combat.kind === 'statblock' ? t.templateStatBlock : t.templateBuild}
          description={t.templateCombatHint}
        />
      )}
      <Toggle checked={revealed} onChange={setRevealed} label={t.revealed} description={t.revealedHint} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="plus" busy={busy} disabled={!name.trim()}>
          {t.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}

function AssignPanel({
  row,
  members,
  dictionary,
  campaignId,
  parties,
  onSave,
}: {
  row: NpcRow;
  members: CampaignPlayer[];
  dictionary: TranslationDictionary;
  campaignId: string;
  parties: ReturnType<typeof usePartyData>;
  onSave: (userId: string | null, canPlay: boolean) => Promise<void>;
}) {
  const t = dictionary.npcs;
  const [target, setTarget] = useState(row.record.settings.controllerId ?? '');
  const [canPlay, setCanPlay] = useState(row.record.settings.canPlay);
  const [busy, setBusy] = useState(false);
  const combat = row.record.settings.combat !== 'none';
  return (
    <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3 space-y-4">
      <div className="space-y-3">
        <p className="text-xs font-semibold text-fg-secondary">{t.assignTitle}</p>
        <p className="text-xs text-fg-muted">{t.assignHint}</p>
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            className="min-w-56"
            label={t.member}
            value={target}
            onChange={setTarget}
            options={[{ value: '', label: t.nobody }, ...members.map((member) => ({ value: member.id, label: member.name || dictionary.players.unnamedMember }))]}
          />
          <Button
            size="sm"
            variant="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              await onSave(target || null, Boolean(target) && combat && canPlay);
              setBusy(false);
            }}
          >
            {t.saveAssignment}
          </Button>
        </div>
        {combat && target && <Toggle checked={canPlay} onChange={setCanPlay} label={t.canPlay} description={t.canPlayHint} />}
      </div>
      <div>
        <p className="text-xs font-semibold text-fg-secondary mb-2">{dictionary.parties.assign}</p>
        <PartyAssign campaignId={campaignId} characterId={row.record.id} isDm data={parties} labels={dictionary.parties} />
      </div>
    </div>
  );
}
