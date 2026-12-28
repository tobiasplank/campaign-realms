/**
 * Assistant consent (plan 20261215_plan_claude_mcp_server.md, phase M0).
 *
 * `AssistantConsent` sits on the campaign dashboard: while the assistant is
 * switched on it asks the member to agree (the full text in a dialog,
 * factual, with both answers side by side) or shows the agreement with
 * "Withdraw" and who is still missing. Once every member agreed it leaves the
 * dashboard and `AssistantMenu`, a symbol beside the notification bell on
 * every campaign page, holds the guide and "Withdraw". `AssistantSettings` is
 * the switch for DMs on the settings page with the list of agreements.
 * All read `/api/campaigns/<id>/assistant` and follow it live.
 */
import { useCallback, useEffect, useState } from 'react';
import ActionMenu from '../../base/ActionMenu';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import Toggle from '../../base/Toggle';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/assistant';
import '../../../i18n/parts/base';
import type { TranslationDictionary } from '../../../i18n/en';
import { isMadeUpFor } from '../../../lib/api/loadAgain';
import { changeAssistant, fetchAssistantStatus, type AssistantAction, type AssistantStatus } from '../../../lib/campaign/assistant';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showFailure, showToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';

interface Member {
  id: string;
  name: string;
}

export interface AssistantProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  members: readonly Member[];
}

type Labels = TranslationDictionary['assistant'];

const TABLES = ['campaign_assistant_consents', 'campaigns', 'campaign_members'] as const;

/** Loads the status, follows it live and runs the actions */
function useAssistant(campaignId: string, labels: Labels) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, TABLES, reload, { throttleMs: 800 });

  useEffect(() => {
    let active = true;
    fetchAssistantStatus(campaignId)
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch((err: unknown) => {
        console.error('[assistant] Loading the status failed:', err);
        // Out of reach for a while: StaleBar.astro says so for the whole page
        if (active && !isMadeUpFor(err)) showToast(labels.loadFailed, 'danger');
      });
    return () => {
      active = false;
    };
  }, [campaignId, run, labels.loadFailed]);

  const act = async (action: AssistantAction, done: string): Promise<boolean> => {
    setBusy(true);
    try {
      setStatus(await changeAssistant(campaignId, action));
      showToast(done, 'success');
      return true;
    } catch (err) {
      console.error('[assistant] Changing the assistant failed:', err);
      showFailure(err, labels.failed);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { status, busy, act };
}

const namesOf = (ids: readonly string[], members: readonly Member[], labels: Labels, lang: Locale): string =>
  new Intl.ListFormat(lang, { type: 'conjunction' }).format(ids.map((id) => members.find((member) => member.id === id)?.name || labels.unknownMember));

/** The consent text: what the assistant is, which data goes where, what stays, who processes, the choice */
function ConsentText({ labels }: { labels: Labels }) {
  const sections = labels.dialog.sections;
  return (
    <div className="space-y-4 text-sm text-fg-secondary">
      {(['what', 'data', 'same', 'who', 'choice'] as const).map((key) => (
        <section key={key} className="space-y-1">
          <h3 className="font-serif text-base font-semibold text-heading">{sections[key].heading}</h3>
          <p>{sections[key].text}</p>
        </section>
      ))}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <a href="/privacy#assistant" className="text-accent underline" target="_blank" rel="noopener">
          {labels.dialog.privacy}
        </a>
      </p>
    </div>
  );
}

export default function AssistantConsent({ lang, userId, campaignId, members }: AssistantProps) {
  const labels = getTranslations(lang).assistant;
  const close = getTranslations(lang).ui.close;
  const { status, busy, act } = useAssistant(campaignId, labels);
  const [open, setOpen] = useState(false);
  const saving = useDelayedFlag(busy);
  // Complete: the symbol in the navbar takes over (AssistantMenu)
  if (!status?.enabled || status.ready) return null;
  const agreed = !status.missing.includes(userId);
  const others = status.missing.filter((id) => id !== userId);

  return (
    <section className="realm-frame realm-frame--standard mb-6 flex flex-wrap items-start gap-3 p-5" data-drawing="2" aria-labelledby="assistant-consent">
      <Icon name="info" className="mt-0.5 text-accent" />
      <div className="min-w-0 grow basis-60 space-y-1">
        <h2 id="assistant-consent" className="font-serif text-base font-semibold text-heading">
          {labels.title}
        </h2>
        <p className="text-sm text-fg-secondary">{agreed ? labels.agreed : labels.requested}</p>
        {agreed && <p className="text-xs text-fg-muted">{formatMessage(labels.waiting, { names: namesOf(others, members, labels, lang) })}</p>}
        {agreed && (
          <a href="/assistant" className="inline-block text-xs font-medium text-accent hover:underline">
            {labels.setupLink}
          </a>
        )}
      </div>
      {agreed ? (
        <Button variant="secondary" size="sm" disabled={busy} busy={saving} onClick={() => void act('withdraw', labels.withdrawn)}>
          {labels.withdraw}
        </Button>
      ) : (
        <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
          {labels.read}
        </Button>
      )}
      <Dialog
        open={open}
        title={labels.dialog.title}
        description={labels.dialog.description}
        onClose={() => setOpen(false)}
        closeLabel={close}
        size="lg"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {labels.notNow}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              busy={saving}
              onClick={() => {
                void act('consent', labels.consented).then((ok) => ok && setOpen(false));
              }}
            >
              {labels.agree}
            </Button>
          </div>
        }
      >
        <ConsentText labels={labels} />
      </Dialog>
    </section>
  );
}

/** The assistant in the navbar, left of the notification bell, while it may serve the campaign */
export function AssistantMenu({ lang, campaignId }: Pick<AssistantProps, 'lang' | 'campaignId'>) {
  const labels = getTranslations(lang).assistant;
  const { status, busy, act } = useAssistant(campaignId, labels);
  if (!status?.ready) return null;
  return (
    <ActionMenu
      label={labels.menu.label}
      heading={labels.menu.heading}
      busy={busy}
      trigger={{ icon: 'assistant', className: 'realm-notification-trigger realm-dropdown-trigger' }}
      items={[
        { id: 'guide', label: labels.menu.guide, icon: 'book-open', href: '/assistant' },
        { id: 'withdraw', label: labels.withdraw, icon: 'undo', onSelect: () => void act('withdraw', labels.withdrawn) },
      ]}
    />
  );
}

/**
 * Step "Assistant (MCP)" of the campaign settings wizard (P8.4, plan
 * 20261219_plan_ui_feedback_round.md): the switch for DMs
 * with the list of agreements. It saves on its own, like the currencies step.
 */
export function AssistantSettings({ lang, userId, campaignId, members }: AssistantProps) {
  const labels = getTranslations(lang).assistant;
  const { status, busy, act } = useAssistant(campaignId, labels);
  const agreedIds = new Set(status ? status.members.filter((id) => !status.missing.includes(id)) : []);
  return (
    <div className="space-y-5">
      <WizardStepHeader title={labels.settings.heading} description={labels.settings.intro} />
      {status && (
        <>
          <Toggle
            checked={status.enabled}
            disabled={busy || !status.canManage}
            label={labels.settings.toggle}
            description={labels.settings.toggleHint}
            onChange={(checked) => void act(checked ? 'enable' : 'disable', labels.settings.saved)}
          />
          {status.enabled && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{labels.settings.agreements}</h3>
              <ul className="grid gap-1 text-sm">
                {status.members.map((id) => {
                  const agreed = agreedIds.has(id);
                  return (
                    <li key={id} className="flex items-center gap-2">
                      <Icon name={agreed ? 'check' : 'circle'} className={agreed ? 'text-success' : 'text-fg-muted'} />
                      <span className="min-w-0 flex-1 truncate text-fg">{members.find((member) => member.id === id)?.name || labels.unknownMember}</span>
                      <span className="text-xs text-fg-muted">{agreed ? labels.settings.agreedState : labels.settings.openState}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-fg-muted">{status.ready ? labels.ready : formatMessage(labels.waiting, { names: namesOf(status.missing, members, labels, lang) })}</p>
              <a href="/assistant" className="inline-block text-xs font-medium text-accent hover:underline">
                {labels.setupLink}
              </a>
              {status.missing.includes(userId) && <AssistantConsent lang={lang} userId={userId} campaignId={campaignId} members={members} />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
