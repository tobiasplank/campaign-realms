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
import DetailDrawer from '../base/DetailDrawer';
import EmptyArt from '../base/EmptyArt';
import IdentityGate from '../identity/IdentityGate';
import CampaignRulesGate from './CampaignRulesGate';
import { useAllowances } from './useAllowances';
import CharacterSheetTabs from './sheet/CharacterSheetTabs';
import { stillHead } from './sheet/CoreStats';
import { CharacterHeader } from './CharacterHeader';
import SheetLayout from './SheetLayout';
import PortraitImage from './PortraitImage';
import { createRulesLabels } from './labels';
import { reportSheetSave } from './logReport';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/checkpoints';
import '../../i18n/parts/identity';
import type { TranslationDictionary } from '../../i18n/en';
import { dayLabel } from '../../lib/ui/dayDividers';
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
  /** The whole sheet of the chosen one instead of the list; its address leads there again */
  const [whole, setWhole] = useState(selected !== null);
  const checkpoint = checkpoints.find((candidate) => candidate.id === selected) ?? null;
  const [opened, setOpened] = useState<OpenedCheckpoint | null>(null);
  const [busy, setBusy] = useState<'restore' | 'delete' | 'create' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cards = useCardLines(record, checkpoints, identity);
  /** The character as it is today, beside what it was */
  const [today, setToday] = useState<SectionValues['card'] | null>(null);
  useEffect(() => {
    let active = true;
    void openOwnSection(record.id, 'card', record.sections.card, identity, false).then((result) => active && result.ok && setToday(result.value));
    return () => {
      active = false;
    };
  }, [record, identity]);
  const { points: allowed } = useAllowances();
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, opened?.sheet?.references), [dictionary, lang, content, opened]);
  const sheet = useMemo(() => (opened?.sheet ? deriveCharacterSheet(opened.sheet.build, content) : null), [opened, content]);
  const time = useMemo(() => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }), [lang]);
  const size = (bytes: number) => formatBytes(bytes, lang);
  const moment = (entry: StoredCheckpoint) => `${dayLabel(entry.createdAt, lang)}, ${time.format(new Date(entry.createdAt))}`;
  const levelOf = (card: SectionValues['card'] | null | undefined) => (card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null);

  const select = (id: string | null) => {
    setSelected(id);
    setError(null);
  };
  const showWhole = (id: string | null) => {
    select(id);
    setWhole(id !== null);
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

  const restoreButton = checkpoint && (
    <Button
      variant="primary"
      busy={busy === 'restore'}
      disabled={busy !== null || !opened || opened.unreadable || !opened.sheet || checkpoint.matchesCurrent}
      title={checkpoint.matchesCurrent ? t.currentHint : undefined}
      onClick={() => void restore()}
    >
      {busy === 'restore' ? t.restoring : t.restore}
    </Button>
  );
  const deleteButton = (
    <ConfirmButton variant="danger" confirmLabel={t.deleteConfirm} busy={busy === 'delete'} disabled={busy !== null} onConfirm={remove}>
      {t.delete}
    </ConfirmButton>
  );

  if (checkpoint && whole) {
    const name = opened?.card?.name ?? dictionary.characters.card.unnamed;
    return (
      <div className="space-y-6">
        <div className="realm-checkpoint-island">
          <div className="flex min-w-0 items-center gap-2">
            <Button icon="arrow-left" className="realm-btn--icon" aria-label={t.all} title={t.all} onClick={() => showWhole(null)} disabled={busy !== null} />
            <div className="min-w-0">
              <p className="font-serif text-lg leading-tight font-medium text-heading">{t.reasons[checkpoint.reason]}</p>
              <p className="text-2xs text-fg-secondary">{[moment(checkpoint), size(checkpoint.bytes), checkpoint.matchesCurrent ? t.current : null].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {deleteButton}
            {restoreButton}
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
            <SheetLayout
              head={
                <CharacterHeader
                  dictionary={dictionary}
                  parts={sheet ? stillHead(sheet, labels, dictionary) : undefined}
                  portrait={<PortraitImage portrait={opened.card?.portrait ?? null} art={opened.card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} className="realm-sheet-head__image" />}
                  name={name}
                  subtitle={opened.card && [opened.card.speciesLabel, opened.card.classLabel, formatMessage(dictionary.characters.card.level, { level: opened.card.level })].filter(Boolean).join(', ')}
                >
                  {!checkpoint.matchesCurrent && <p className="text-2xs text-fg-muted">{t.restoreHint}</p>}
                </CharacterHeader>
              }
            >
              {sheet && opened.sheet && (
                <CharacterSheetTabs
                  brief={{ name }}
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
              )}
            </SheetLayout>
          </>
        )}
      </div>
    );
  }

  const totalBytes = checkpoints.reduce((sum, entry) => sum + entry.bytes, 0);
  const canCreate = record.status === 'complete' && !record.rekeyRequired;
  const then = checkpoint ? (opened?.card ?? cards[checkpoint.id]) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <BackLink labels={dictionary.ui} fallback={characterPath(record.publicId)} fallbackName={t.character} />
      <header className="space-y-2">
        <h1 className="font-serif text-3xl leading-tight font-medium text-heading">{t.heading}</h1>
        <p className="text-sm text-fg-secondary">{t.intro}</p>
      </header>
      {error && !checkpoint && <Alert tone="danger">{error}</Alert>}
      {checkpoints.length === 0 ? (
        <EmptyArt size="stage" title={t.empty}>
          {t.emptyText}
        </EmptyArt>
      ) : (
        <ul className="realm-surface realm-list-rule px-4">
          {checkpoints.map((entry) => (
            <li key={entry.id}>
              <button type="button" className="realm-point-row" aria-haspopup="dialog" aria-expanded={entry.id === selected} onClick={() => select(entry.id)}>
                <Icon name="history" className="shrink-0 text-xl text-fg-secondary" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-fg">{t.reasons[entry.reason]}</span>
                  <span className="block text-2xs text-fg-secondary">{[moment(entry), levelOf(cards[entry.id]), entry.matchesCurrent ? t.current : null].filter(Boolean).join(', ')}</span>
                </span>
                <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col items-center gap-3">
        {canCreate && (
          <Button variant="primary" className="w-full max-w-80" busy={busy === 'create'} disabled={busy !== null} onClick={() => void create()}>
            {t.create}
          </Button>
        )}
        <p className="text-center text-2xs text-fg-secondary">
          {formatMessage(t.limit, { max: MAX_CHECKPOINTS })}
          {checkpoints.length > 0 && ` ${formatMessage(t.total, { count: checkpoints.length, size: size(totalBytes) })}`}
        </p>
      </div>
      <DetailDrawer
        open={checkpoint !== null}
        title={checkpoint ? t.reasons[checkpoint.reason] : ''}
        subtitle={checkpoint ? `${moment(checkpoint)} · ${size(checkpoint.bytes)}` : undefined}
        onClose={() => busy === null && select(null)}
        closeLabel={dictionary.ui.close}
        footer={
          checkpoint && (
            <div className="flex w-full flex-col items-center gap-1">
              {restoreButton}
              {deleteButton}
            </div>
          )
        }
      >
        {checkpoint && (
          <div className="space-y-4">
            {then && (
              <div className="flex items-center gap-4">
                <PortraitImage portrait={today?.portrait ?? null} art={today?.art ?? then.art} alt="" className="realm-point-picture realm-painted-picture" />
                <div className="min-w-0">
                  <p className="font-serif text-xl leading-tight font-medium text-heading break-words">{then.name}</p>
                  <p className="text-sm text-fg-secondary">{[then.speciesLabel, then.classLabel].filter(Boolean).join(', ')}</p>
                  <p className="text-sm font-semibold">{today && today.level !== then.level ? formatMessage(t.levelToday, { level: then.level, today: today.level }) : levelOf(then)}</p>
                </div>
              </div>
            )}
            {error && <Alert tone="danger">{error}</Alert>}
            {opened?.unreadable && <Alert tone="warning">{t.unreadable}</Alert>}
            <p className="text-sm text-fg-secondary">{checkpoint.matchesCurrent ? t.currentHint : t.restoreHint}</p>
            <Button icon="scroll-text" className="-ml-2.5" onClick={() => showWhole(checkpoint.id)}>
              {t.wholeSheet}
            </Button>
          </div>
        )}
      </DetailDrawer>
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
