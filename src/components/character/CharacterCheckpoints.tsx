/**
 * Checkpoints of an own character: the states kept at fixed moments
 * (completed, joined a campaign, before a level up, before a restore, on
 * request), with the storage they take, their character sheet, restoring
 * and deleting. Checkpoints are opened in the browser like the live
 * sections; the server only sees sizes and timestamps.
 */
import { useEffect, useMemo, useState } from 'react';
import { withRules } from '../base/withRules';
import Alert from '../base/Alert';
import BackLink from '../base/BackLink';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import IdentityGate from '../identity/IdentityGate';
import CampaignRulesGate from './CampaignRulesGate';
import { useAllowances } from './useAllowances';
import CharacterSheetTabs from './sheet/CharacterSheetTabs';
import CoreStats from './sheet/CoreStats';
import PortraitImage from './PortraitImage';
import { createRulesLabels } from './labels';
import { reportSheetSave } from './logReport';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/checkpoints';
import '../../i18n/parts/identity';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { queueToast, showToast } from '../../lib/ui/toast';
import { formatBytes } from '../../lib/storage/quota';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import { characterPath } from '../../lib/characters/paths';
import { CharacterApiError, createCheckpoint, deleteCheckpoint, openOwnSection, saveSectionWithLog, type SectionValues } from '../../lib/characters/client';
import { CHECKPOINT_SECTIONS, MAX_CHECKPOINTS, type CheckpointSection, type StoredCheckpoint } from '../../lib/characters/checkpoints';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { toConformRules, toRulesOptions, type CampaignCharacterRules } from '../../lib/campaign/rules';
import type { ContentSource, RulesContent } from '../../lib/rules/srd521/content';
import '../../styles/sheet.css';

interface CharacterCheckpointsProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CharacterRecord;
  checkpoints: StoredCheckpoint[];
  /** Rules of the campaign the character plays in: a restored sheet is checked for the log */
  campaignRules: CampaignCharacterRules | null;
}

/** Opened sections of one checkpoint; null where a section can't be opened */
interface OpenedCheckpoint {
  sheet: SectionValues['sheet'] | null;
  card: SectionValues['card'] | null;
  story: SectionValues['story'] | null;
  unreadable: boolean;
}

const CHECKPOINT_PARAM = 'checkpoint';

async function openCheckpoint(record: CharacterRecord, checkpoint: StoredCheckpoint, identity: Identity): Promise<OpenedCheckpoint> {
  let unreadable = false;
  const open = async <S extends CheckpointSection>(section: S): Promise<SectionValues[S] | null> => {
    const stored = checkpoint.sections[section];
    if (!stored) return null;
    const result = await openOwnSection(record.id, section, stored, identity, false);
    if (result.ok) return result.value;
    unreadable = true;
    return null;
  };
  const [sheet, card, story] = await Promise.all([open('sheet'), open('card'), open('story')]);
  return { sheet, card, story, unreadable };
}

/** Name and level of every checkpoint for the list (cards are small) */
function useCardLines(record: CharacterRecord, checkpoints: StoredCheckpoint[], identity: Identity) {
  const [cards, setCards] = useState<Record<string, SectionValues['card'] | null>>({});
  useEffect(() => {
    let active = true;
    void (async () => {
      const next: Record<string, SectionValues['card'] | null> = {};
      for (const checkpoint of checkpoints) {
        const result = await openOwnSection(record.id, 'card', checkpoint.sections.card, identity, false);
        next[checkpoint.id] = result.ok ? result.value : null;
      }
      if (active) setCards(next);
    })();
    return () => {
      active = false;
    };
  }, [record.id, checkpoints, identity]);
  return cards;
}

function Checkpoints({
  record,
  checkpoints,
  campaignRules,
  identity,
  content,
  dictionary,
  lang,
}: Omit<CharacterCheckpointsProps, 'userId' | 'sources'> & { identity: Identity; content: RulesContent; dictionary: TranslationDictionary }) {
  const t = dictionary.checkpoints;
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get(CHECKPOINT_PARAM));
  const checkpoint = checkpoints.find((candidate) => candidate.id === selected) ?? null;
  const [opened, setOpened] = useState<OpenedCheckpoint | null>(null);
  const [busy, setBusy] = useState<'restore' | 'delete' | 'create' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cards = useCardLines(record, checkpoints, identity);
  const { points: allowed } = useAllowances();
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, opened?.sheet?.references), [dictionary, lang, content, opened]);
  const sheet = useMemo(() => (opened?.sheet ? deriveCharacterSheet(opened.sheet.build, content) : null), [opened, content]);
  const dateTime = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }), [lang]);
  const size = (bytes: number) => formatBytes(bytes, lang);
  const cardLine = (card: SectionValues['card'] | null | undefined) =>
    card ? [card.name, formatMessage(dictionary.characters.card.level, { level: card.level })].join(' · ') : null;

  const select = (id: string | null) => {
    setSelected(id);
    setError(null);
    const url = new URL(window.location.href);
    if (id === null) url.searchParams.delete(CHECKPOINT_PARAM);
    else url.searchParams.set(CHECKPOINT_PARAM, id);
    window.history.replaceState(window.history.state, '', url);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    setOpened(null);
    if (!checkpoint) return;
    let active = true;
    void openCheckpoint(record, checkpoint, identity).then((value) => active && setOpened(value));
    return () => {
      active = false;
    };
  }, [record, checkpoint, identity]);

  const fail = (err: unknown, fallback: string) => {
    setError(err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : fallback);
    setBusy(null);
  };

  const create = async () => {
    setBusy('create');
    setError(null);
    try {
      const id = await createCheckpoint(record.id, 'manual');
      if (!id) {
        showToast(t.unchanged);
        setBusy(null);
        return;
      }
      queueToast(t.created);
      window.location.reload();
    } catch (err) {
      fail(err, t.createFailed);
    }
  };

  /** Keeps the current state as a checkpoint, then writes the checkpoint's sections as new revisions */
  const restore = async () => {
    if (!checkpoint || !opened) return;
    setBusy('restore');
    setError(null);
    try {
      await createCheckpoint(record.id, 'before_restore');
      for (const section of CHECKPOINT_SECTIONS) {
        const value = opened[section];
        if (!value) continue;
        const current = await openOwnSection(record.id, section, record.sections[section], identity);
        if (!current.ok) throw new CharacterApiError(422, 'damaged');
        // Portraits of older states may be deleted: the current one stays, and so does the painted one chosen with it
        const next = section === 'card' ? withCurrentPicture(value as SectionValues['card'], current.value as SectionValues['card']) : value;
        if (JSON.stringify(next) === JSON.stringify(current.value)) continue;
        const saved = await saveSectionWithLog(record.id, section, next as SectionValues[typeof section], current.handle, identity);
        if (section === 'sheet' && saved.logId && record.campaignId && campaignRules) {
          const after = next as SectionValues['sheet'];
          await reportSheetSave({
            campaignId: record.campaignId,
            logId: saved.logId,
            identity,
            characterName: opened.card?.name ?? null,
            before: current.value as SectionValues['sheet'],
            after,
            content,
            labels,
            dictionary,
            options: { ...toRulesOptions(campaignRules), maxStartingLevel: undefined, maxLevel: after.build.level },
            conform: toConformRules(campaignRules, false),
            allowed,
          });
        }
      }
      queueToast(t.restored);
      window.location.assign(characterPath(record.publicId));
    } catch (err) {
      console.error('[characters] Restoring a checkpoint failed:', err);
      fail(err, t.restoreFailed);
    }
  };

  const remove = async () => {
    if (!checkpoint) return;
    setBusy('delete');
    setError(null);
    try {
      await deleteCheckpoint(record.id, checkpoint.id);
      queueToast(t.deleted);
      const url = new URL(window.location.href);
      url.searchParams.delete(CHECKPOINT_PARAM);
      window.location.assign(url.toString());
    } catch (err) {
      fail(err, t.deleteFailed);
    }
  };

  if (checkpoint) {
    const name = opened?.card?.name ?? dictionary.characters.card.unnamed;
    return (
      <div className="space-y-6">
        <div className="realm-checkpoint-island">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="ghost" size="sm" icon="arrow-left" onClick={() => select(null)} disabled={busy !== null}>
              {t.all}
            </Button>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-serif font-bold text-heading">
                {t.reasons[checkpoint.reason]}
                {checkpoint.matchesCurrent && <Tag variant="primary">{t.current}</Tag>}
              </p>
              <p className="text-2xs text-fg-muted">{[dateTime.format(new Date(checkpoint.createdAt)), size(checkpoint.bytes)].join(' · ')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ConfirmButton variant="ghost" size="sm" icon="trash" confirmLabel={t.deleteConfirm} busy={busy === 'delete'} disabled={busy !== null} onConfirm={remove}>
              {t.delete}
            </ConfirmButton>
            <Button
              variant="primary"
              size="sm"
              icon="history"
              busy={busy === 'restore'}
              disabled={busy !== null || !opened || opened.unreadable || !opened.sheet || checkpoint.matchesCurrent}
              title={checkpoint.matchesCurrent ? t.currentHint : undefined}
              onClick={() => void restore()}
            >
              {busy === 'restore' ? t.restoring : t.restore}
            </Button>
          </div>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}
        {!opened ? (
          <p className="flex items-center justify-center py-16 text-fg-muted">
            <Icon name="loader" className="animate-spin text-accent" />
          </p>
        ) : (
          <>
            {opened.unreadable && <Alert tone="warning">{t.unreadable}</Alert>}
            <header className="flex items-center gap-5 p-5 rounded-xl border border-line realm-surface">
              <PortraitImage portrait={opened.card?.portrait ?? null} art={opened.card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} className="w-20 h-20 shrink-0" />
              <div className="min-w-0 space-y-1">
                <h1 className="font-serif text-2xl font-bold text-heading truncate">{name}</h1>
                {opened.card && (
                  <p className="text-sm text-fg-muted">
                    {[opened.card.speciesLabel, opened.card.classLabel, formatMessage(dictionary.characters.card.level, { level: opened.card.level })].filter(Boolean).join(' · ')}
                  </p>
                )}
                {!checkpoint.matchesCurrent && <p className="text-2xs text-fg-muted">{t.restoreHint}</p>}
              </div>
            </header>
            {sheet && opened.sheet && (
              <>
                <div className="flex flex-wrap items-stretch gap-2">
                  <CoreStats sheet={sheet} labels={labels} dictionary={dictionary} />
                </div>
                <CharacterSheetTabs
                  sheet={sheet}
                  build={opened.sheet.build}
                  story={opened.story}
                  notes={opened.sheet.notes}
                  references={opened.sheet.references}
                  content={content}
                  labels={labels}
                  dictionary={dictionary}
                  lang={lang}
                  userId={identity.userId}
                  companions={opened.sheet.companions ?? []}
                />
              </>
            )}
          </>
        )}
      </div>
    );
  }

  const totalBytes = checkpoints.reduce((sum, entry) => sum + entry.bytes, 0);
  const canCreate = record.status === 'complete' && !record.rekeyRequired;

  return (
    <div className="space-y-6">
      <BackLink labels={dictionary.ui} fallback={characterPath(record.publicId)} fallbackName={t.character} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 font-serif text-2xl font-bold text-heading">
            <Icon name="history" className="text-accent" />
            {t.heading}
          </h1>
          <p className="text-sm text-fg-muted">{formatMessage(t.intro, { max: MAX_CHECKPOINTS })}</p>
          {checkpoints.length > 0 && <p className="text-xs text-fg-muted">{formatMessage(t.total, { count: checkpoints.length, size: size(totalBytes) })}</p>}
        </div>
        {canCreate && (
          <Button variant="secondary" size="sm" icon="plus" busy={busy === 'create'} disabled={busy !== null} onClick={() => void create()}>
            {t.create}
          </Button>
        )}
      </header>
      {error && <Alert tone="danger">{error}</Alert>}
      {checkpoints.length === 0 && <Alert tone="info">{t.empty}</Alert>}
      <ul className="space-y-2">
        {checkpoints.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-line realm-surface px-4 py-3 text-left transition-colors hover:bg-surface-hover"
              onClick={() => select(entry.id)}
            >
              <span className="min-w-0 space-y-0.5">
                <span className="flex flex-wrap items-center gap-2 font-semibold text-heading">
                  {t.reasons[entry.reason]}
                  {entry.matchesCurrent && <Tag variant="primary">{t.current}</Tag>}
                </span>
                <span className="block text-2xs text-fg-muted">{[dateTime.format(new Date(entry.createdAt)), cardLine(cards[entry.id])].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="flex items-center gap-3 text-xs text-fg-muted">
                <span className="flex items-center gap-1.5">
                  <Icon name="hard-drive" />
                  {size(entry.bytes)}
                </span>
                <Icon name="chevron-right" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CharacterCheckpoints({ lang, userId, sources, record, checkpoints, campaignRules }: CharacterCheckpointsProps) {
  const dictionary = getTranslations(lang);
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <CampaignRulesGate sources={sources} campaignId={record.campaignId} characterId={record.id} identity={identity} dictionary={dictionary}>
          {(content) => <Checkpoints record={record} checkpoints={checkpoints} campaignRules={campaignRules} identity={identity} content={content} dictionary={dictionary} lang={lang} />}
        </CampaignRulesGate>
      )}
    </IdentityGate>
  );
}

/** A restored card keeps the current picture: the own portrait and the painted species portrait */
function withCurrentPicture(restored: SectionValues['card'], current: SectionValues['card']): SectionValues['card'] {
  const { art: _art, ...rest } = restored;
  return { ...rest, portrait: current.portrait, ...(current.art ? { art: current.art } : {}) };
}

export default withRules(CharacterCheckpoints);
