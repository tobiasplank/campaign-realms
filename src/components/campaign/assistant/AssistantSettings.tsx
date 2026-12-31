/**
 * Campaign settings, "Assistant" (P8.4, plan
 * 20261219_plan_ui_feedback_round.md): the switch for DMs with the list of
 * agreements. It saves on its own.
 * A file of its own, because every campaign page loads the menu beside it.
 */
import PictureRow from '../../base/PictureRow';
import Toggle from '../../base/Toggle';
import UserAvatar from '../../base/UserAvatar';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/assistant';
import { formatMessage } from '../../../lib/ui/format';
import AssistantConsent, { namesOf, useAssistant, type AssistantProps } from './AssistantConsent';
import '../../../styles/campaign-setup.css';

interface AssistantSettingsProps extends AssistantProps {
  members: readonly { id: string; name: string; avatarUrl: string | null }[];
}

export default function AssistantSettings({ lang, userId, campaignId, members }: AssistantSettingsProps) {
  const labels = getTranslations(lang).assistant;
  const s = labels.settings;
  const { status, busy, act } = useAssistant(campaignId, labels);
  const agreed = status ? status.members.filter((id) => !status.missing.includes(id)) : [];
  return (
    <div className="space-y-6">
      <p className="realm-setup-note">{s.intro}</p>
      {status && (
        <div className="realm-surface realm-setup-rows">
          <Toggle checked={status.enabled} disabled={busy || !status.canManage} label={s.toggle} description={s.toggleHint} onChange={(checked) => void act(checked ? 'enable' : 'disable', s.saved)} />
        </div>
      )}
      {status?.enabled && (
        <section className="space-y-3" aria-labelledby="assistant-agreements">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="assistant-agreements" className="realm-setup-heading">{s.agreements}</h2>
            <span className="realm-setup-hint">{formatMessage(s.agreedCount, { agreed: agreed.length, total: status.members.length })}</span>
          </div>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {status.members.map((id) => {
              const member = members.find((entry) => entry.id === id);
              const name = member?.name || labels.unknownMember;
              return (
                <PictureRow
                  key={id}
                  picture={<UserAvatar src={member?.avatarUrl} name={name} size="md" />}
                  name={name}
                  end={agreed.includes(id) ? <strong className="text-xs text-gold">{s.agreedState}</strong> : <span className="text-xs text-fg-secondary">{s.openState}</span>}
                />
              );
            })}
          </ul>
          <p className="realm-setup-note">{status.ready ? labels.ready : formatMessage(labels.waiting, { names: namesOf(status.missing, members, labels, lang) })}</p>
          <a href="/assistant" className="realm-details-link">
            {labels.setupLink}
          </a>
          {status.missing.includes(userId) && <AssistantConsent lang={lang} userId={userId} campaignId={campaignId} members={members} />}
        </section>
      )}
    </div>
  );
}
