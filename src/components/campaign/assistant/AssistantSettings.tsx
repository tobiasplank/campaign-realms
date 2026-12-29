/**
 * Step "Assistant (MCP)" of the campaign settings wizard (P8.4, plan
 * 20261219_plan_ui_feedback_round.md): the switch for DMs
 * with the list of agreements. It saves on its own, like the currencies step.
 * A file of its own, because every campaign page loads the menu beside it.
 */
import Icon from '../../base/Icon';
import Toggle from '../../base/Toggle';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/assistant';
import { formatMessage } from '../../../lib/ui/format';
import AssistantConsent, { namesOf, useAssistant, type AssistantProps } from './AssistantConsent';

export default function AssistantSettings({ lang, userId, campaignId, members }: AssistantProps) {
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
