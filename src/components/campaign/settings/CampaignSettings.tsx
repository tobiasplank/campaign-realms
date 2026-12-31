/**
 * CampaignSettings: the settings of a campaign for DM roles, in six parts
 * (redesign, stage 10 of plan
 * documentation/20261230_plan_redesign_foundation.md). Title, modules,
 * character rules and storage are one form with one save button; currencies,
 * wear, the assistant and the crowns save on their own. Whoever leaves a form
 * with changes is asked first.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Artwork from '../../base/Artwork';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import { later } from '../../base/Later';
import Tabs, { tabPanelProps } from '../../base/Tabs';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaignWizard';
import '../../../i18n/parts/crowns';
import '../../../i18n/parts/imageUpload';
import type { ArtId, BannerPreset } from '../../../lib/art';
import { campaignPath } from '../../../lib/campaign/invites';
import { countsAtOnce } from '../../../lib/campaign/rules';
import { saveCampaign, validateCampaignBasics } from '../../../lib/campaign/wizard';
import { formatMessage } from '../../../lib/ui/format';
import { formatBytes } from '../../../lib/storage/quota';
import { queueToast } from '../../../lib/ui/toast';
import { useWide } from '../../../lib/ui/useWide';
import BasicFields from '../wizard/BasicFields';
import EncounterFields from '../wizard/EncounterFields';
import JournalFields from '../wizard/JournalFields';
import ModuleRows, { modulesSummary } from '../wizard/ModuleRows';
import OpenProposalsNote from '../wizard/OpenProposalsNote';
import RuleFolds from '../wizard/RuleFolds';
import { toInitialData, toPayload } from '../wizard/form';
import type { CampaignFormData } from '../wizard/types';
import type { CrownsData } from './CrownsSection';
import OpenRow from './OpenRow';
import StorageSection, { type CampaignStorageInfo } from './StorageSection';
import { SettingsActions, SettingsFrameProvider, type SettingsUnit, type SettingsView } from './frame';
import { RULE_TABS, SECTIONS, formOf, placeQuery, readPlace, type SettingsPlace, type SettingsSection } from './sections';
import '../../../styles/campaign.css';
import '../../../styles/campaign-setup.css';

const CurrencyEditor = later(() => import('../currency/CurrencyEditor'), { spinner: true });
const ConditionEditor = later(() => import('../conditions/ConditionEditor'), { spinner: true });
const AssistantSettings = later(() => import('../assistant/AssistantSettings'), { spinner: true });
const CrownsSection = later(() => import('./CrownsSection'), { spinner: true });
const DeletionSection = later(() => import('./DeletionSection'));

const SECTION_ICONS: Record<SettingsSection, IconName> = { general: 'pencil', modules: 'list', rules: 'book-open', storage: 'save', assistant: 'sparkles', crowns: 'crown' };

export interface CampaignSettingsProps {
  lang: Locale;
  campaignId: string;
  userId: string;
  publicId: string;
  canDelete: boolean;
  /** Missing: it could not be read */
  storage?: CampaignStorageInfo;
  crowns: CrownsData;
  members: readonly { id: string; name: string; avatarUrl: string | null }[];
  /** Parts with a release note this account hasn't seen yet */
  newParts: readonly string[];
  /** What the campaign shows without a picture of its own */
  banner: BannerPreset | null;
  initialData: Partial<CampaignFormData>;
}

/** A part with a painting beside it where there is room */
function Beside({ picture, children }: { picture: ArtId; children: ReactNode }) {
  return (
    <div className="realm-setup-beside">
      <div className="space-y-6">{children}</div>
      <div className="realm-setup-beside__picture" aria-hidden="true">
        <Artwork id={picture} sizes="22rem" />
      </div>
    </div>
  );
}

const firstOf = (section: SettingsSection): SettingsPlace => (section === 'modules' ? { section, part: null } : section === 'rules' ? { section, part: 'characters' } : { section });

export default function CampaignSettings({ lang, campaignId, userId, publicId, canDelete, storage, crowns, members, newParts, banner, initialData }: CampaignSettingsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignWizard;
  const wide = useWide('56rem');

  const [initial] = useState(() => toInitialData(lang, initialData));
  const [data, setData] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [place, setPlace] = useState<SettingsPlace>(() => readPlace(window.location.search));
  // Where the reader wants to go while something is not saved
  const [wanted, setWanted] = useState<SettingsPlace | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [view, setView] = useState<SettingsView | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  const changed = JSON.stringify(data) !== JSON.stringify(initial);
  const update = (patch: Partial<CampaignFormData>) => {
    setError(null);
    setData((before) => ({ ...before, ...patch }));
  };
  const show = useCallback((next: SettingsPlace) => {
    window.history.pushState(null, '', `${window.location.pathname}${placeQuery(next)}`);
    setPlace(next);
  }, []);

  /** Saves the campaign and leaves for its overview, or stays with the settings at `next` */
  const save = async (next?: string): Promise<boolean> => {
    setError(null);
    const invalid = validateCampaignBasics(data, t.validation);
    if (invalid) {
      setError(invalid);
      if (place.section !== 'general') show({ section: 'general' });
      return false;
    }
    setSaving(true);
    const result = await saveCampaign('settings', toPayload(data), campaignId);
    if (!result.ok) {
      setError(result.error || t.notifications.genericError);
      setSaving(false);
      return false;
    }
    queueToast(t.notifications.updateSuccess);
    done.current = true;
    // The page loads again: the menu shows the modules that are on now
    window.location.assign(next === undefined ? campaignPath(publicId) : `${window.location.pathname}${next}`);
    return true;
  };
  const discard = () => {
    setError(null);
    setData(initial);
  };

  // What is not saved: this form, or the one of an open part
  const own = formOf(place) === 'campaign';
  const partUnit = useRef<SettingsUnit | null>(null);
  const unit = useRef<SettingsUnit | null>(null);
  // Saved, deleted or passed on: the page may go
  const done = useRef(false);
  useEffect(() => {
    unit.current = { changed, save, discard };
  });
  const openUnit = useCallback((from: SettingsPlace) => (formOf(from) === 'campaign' ? unit.current : partUnit.current), []);

  const closeOpenView = useRef<(() => void) | null>(null);
  const frame = useMemo(
    () => ({
      wide,
      slot,
      setUnit: (next: SettingsUnit | null) => {
        partUnit.current = next;
      },
      openView: (next: SettingsView, close: () => void) => {
        if (!closeOpenView.current) window.history.pushState(null, '', window.location.href);
        closeOpenView.current = close;
        setView(next);
      },
      closeView: () => {
        closeOpenView.current = null;
        setView(null);
      },
    }),
    [wide, slot],
  );

  const go = (next: SettingsPlace) => {
    if (placeQuery(next) === placeQuery(place)) return;
    if (formOf(next) !== formOf(place) && openUnit(place)?.changed) setWanted(next);
    else show(next);
  };
  const link = (next: SettingsPlace) => ({
    href: `${campaignPath(publicId)}/settings${placeQuery(next)}`,
    onClick: (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      go(next);
    },
  });

  useEffect(() => {
    const onPopState = () => {
      if (closeOpenView.current) {
        closeOpenView.current();
        return;
      }
      const next = readPlace(window.location.search);
      if (formOf(next) !== formOf(place) && openUnit(place)?.changed) {
        window.history.pushState(null, '', `${window.location.pathname}${placeQuery(place)}`);
        setWanted(next);
      } else setPlace(next);
    };
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!done.current && openUnit(place)?.changed) event.preventDefault();
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [place, openUnit]);

  // Another part starts at its top
  const top = useRef<HTMLDivElement>(null);
  const query = placeQuery(place);
  const shown = useRef(query);
  useEffect(() => {
    if (shown.current === query) return;
    shown.current = query;
    top.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [query]);

  // So does a view within it; closed, the reader is back at the row it opened from
  const inView = view !== null;
  useEffect(() => {
    const scroller = top.current?.closest('[data-area-scroll]');
    if (!inView || !scroller) return;
    const before = scroller.scrollTop;
    scroller.scrollTop = 0;
    return () => {
      scroller.scrollTop = before;
    };
  }, [inView]);

  const current: SettingsPlace = place.section === null && wide ? { section: 'general' } : place;
  const labelOf = (at: SettingsPlace): string =>
    at.section === null ? t.settingsTitle : at.section === 'modules' && at.part ? t.modules[at.part].name : at.section === 'rules' && at.part !== 'characters' ? t.rules.tabs[at.part] : t.steps[at.section];
  const owner = crowns.dms.find((dm) => dm.id === crowns.ownerId)?.name || dictionary.crowns.unnamed;
  const summaries: Record<SettingsSection, string> = {
    general: t.settings.general,
    modules: modulesSummary(data.modules, t, true),
    rules: t.settings.rules,
    storage: storage ? formatMessage(t.storage.images, { used: formatBytes(storage.usage.mediaBytes, lang), limit: formatBytes(storage.limits.mediaBytes, lang) }) : t.settings.storage,
    assistant: t.settings.assistant,
    crowns: formatMessage(t.settings.crownsOwner, { name: owner }),
  };

  // Narrow windows: where the reader is, and one step back
  const backTo: { label: string; place: SettingsPlace } | null =
    current.section === null ? null : current.section === 'modules' && current.part ? { label: t.steps.modules, place: { section: 'modules', part: null } } : { label: t.settingsTitle, place: { section: null } };

  let content: ReactNode;
  if (current.section === null) {
    content = (
      <nav aria-label={t.settings.nav} className="realm-surface realm-setup-rows">
        {SECTIONS.map((section) => (
          <OpenRow key={section} label={t.steps[section]} hint={summaries[section]} {...link(firstOf(section))} />
        ))}
      </nav>
    );
  } else if (current.section === 'general') {
    content = <BasicFields data={data} update={update} t={t} labels={dictionary.imageUpload} closeLabel={dictionary.ui.close} campaignId={campaignId} given={banner} />;
  } else if (current.section === 'modules') {
    content =
      current.part === null ? (
        <ModuleRows data={data} update={update} t={t} newParts={newParts} onSetUp={(part) => go({ section: 'modules', part })} />
      ) : (
        <Beside picture={current.part === 'journal' ? 'place-writing-desk' : 'event-combat'}>
          {wide && (
            <div>
              <a className="realm-setup-back" {...link({ section: 'modules', part: null })}>
                <Icon name="arrow-left" />
                {t.modules.all}
              </a>
              <h2 className="realm-setup-heading">{labelOf(current)}</h2>
            </div>
          )}
          {current.part === 'journal' ? <JournalFields data={data} update={update} t={t} /> : <EncounterFields data={data} update={update} lang={lang} t={t} />}
        </Beside>
      );
  } else if (current.section === 'rules') {
    content = (
      <div className="space-y-5">
        {!view && <Tabs tabs={RULE_TABS.map((id) => ({ id, label: t.rules.tabs[id] }))} value={current.part} onChange={(part) => go({ section: 'rules', part })} label={t.steps.rules} idPrefix="settings-rules" className="realm-setup-tabs" />}
        <div {...(view ? {} : tabPanelProps('settings-rules', current.part, true))}>
          {current.part === 'characters' && (
            <RuleFolds
              data={data}
              update={update}
              t={t}
              open={!wide}
              // Proposals wait only where a DM role answered them so far
              playerEntryNote={countsAtOnce(initial.rules, { kind: 'xp' }) ? undefined : <OpenProposalsNote campaignId={campaignId} userId={userId} t={t} />}
            />
          )}
          {current.part === 'currencies' && <CurrencyEditor campaignId={campaignId} userId={userId} lang={lang} />}
          {current.part === 'wear' && <ConditionEditor campaignId={campaignId} userId={userId} lang={lang} />}
        </div>
      </div>
    );
  } else if (current.section === 'storage') {
    content = <StorageSection storage={storage} lang={lang} data={data} update={update} t={t} />;
  } else if (current.section === 'assistant') {
    content = (
      <Beside picture="place-library">
        <AssistantSettings lang={lang} userId={userId} campaignId={campaignId} members={members} />
      </Beside>
    );
  } else {
    const finished = () => {
      done.current = true;
    };
    content = (
      <Beside picture="place-letters">
        <CrownsSection campaignId={campaignId} userId={userId} crowns={crowns} dictionary={dictionary} onPassed={finished} redirectHref={campaignPath(publicId)} />
        <DeletionSection campaignId={campaignId} campaignTitle={initial.title} canDelete={canDelete} t={t} onDeleted={finished} />
      </Beside>
    );
  }

  const answer = (leave: boolean) => async () => {
    const next = wanted;
    const open = openUnit(place);
    if (!next || !open) return;
    if (leave) open.discard();
    else {
      setLeaving(true);
      const saved = await open.save(placeQuery(next) || '?');
      setLeaving(false);
      if (!saved || own) return setWanted(null);
    }
    setWanted(null);
    show(next);
  };

  return (
    <SettingsFrameProvider value={frame}>
      <div ref={top} className="realm-setup-page">
        <header className="realm-module-header realm-on-picture">
          <div className="min-w-0 max-w-2xl space-y-2">
            {wide || !backTo ? null : view ? (
              <button type="button" className="realm-setup-back" onClick={() => window.history.back()}>
                <Icon name="arrow-left" />
                {view.back}
              </button>
            ) : (
              <a className="realm-setup-back" {...link(backTo.place)}>
                <Icon name="arrow-left" />
                {backTo.label}
              </a>
            )}
            <h1 className="realm-module-header__title">{wide ? t.settingsTitle : (view?.title ?? labelOf(current))}</h1>
            {(wide || !backTo) && <p className="text-fg">{initial.title}</p>}
          </div>
          {wide && <div ref={setSlot} className="realm-setup-actions" />}
        </header>
        <div className="realm-setup-body">
          {wide && (
            <nav aria-label={t.settings.nav} className="realm-setup-nav">
              {SECTIONS.map((section) => (
                <a key={section} aria-current={section === current.section ? 'page' : undefined} {...link(firstOf(section))}>
                  <Icon name={SECTION_ICONS[section]} />
                  <span className={section === current.section ? 'realm-chosen' : undefined}>{t.steps[section]}</span>
                </a>
              ))}
            </nav>
          )}
          <div className="realm-setup-content">
            {error && own && (
              <Alert tone="danger" title={t.notifications.failedTitle} className="mb-5">
                {error}
              </Alert>
            )}
            {content}
            {own && (current.section !== null || changed) && (
              <SettingsActions label={t.actions.save} short={t.settings.leaveSave} busy={saving} disabled={!changed} onSave={() => void save()} other={changed ? { label: t.actions.discard, onClick: discard, danger: true } : null} />
            )}
          </div>
        </div>
      </div>
      <Dialog
        open={wanted !== null}
        title={t.settings.leaveTitle}
        onClose={() => setWanted(null)}
        closeLabel={dictionary.ui.close}
        size="sm"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="danger" disabled={leaving} onClick={() => void answer(true)()}>
              {t.actions.discard}
            </Button>
            <Button variant="primary" busy={leaving} onClick={() => void answer(false)()}>
              {t.settings.leaveSave}
            </Button>
          </div>
        }
      >
        <p className="text-sm">{t.settings.leaveText}</p>
      </Dialog>
    </SettingsFrameProvider>
  );
}
