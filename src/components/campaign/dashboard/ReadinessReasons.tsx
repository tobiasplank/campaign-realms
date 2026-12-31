/**
 * Why a player is not ready for the session, and what helps (S7, plan
 * documentation/20261215_plan_session_one_feedback.md; redesign, stage 5):
 * opened from "Not ready" at a character of the group. Loaded when opened.
 */
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/dashboards';
import type { PlayerReadiness } from '../../../lib/campaign/readiness';
import { formatMessage } from '../../../lib/ui/format';

interface Props {
  line: PlayerReadiness;
  /** The player */
  name: string;
  character: string;
  /** Where the character is reviewed */
  reviewHref?: string;
  onClose: () => void;
  dictionary: TranslationDictionary;
}

export default function ReadinessReasons({ line, name, character, reviewHref, onClose, dictionary }: Props) {
  const t = dictionary.campaignDashboard.readiness;
  const reasons = [
    ...(line.character ? line.character.issues.map((issue) => ({ key: issue as string, text: formatMessage(t.issues[issue], { character }), fix: t.fix[issue] })) : [{ key: 'none', text: t.noCharacter, fix: t.fix.noCharacter }]),
    ...(line.online === false ? [{ key: 'offline', text: t.offline, fix: t.fix.offline }] : []),
  ];
  const reviews = line.character?.issues.includes('approval') === true && reviewHref !== undefined;
  return (
    <Dialog
      open
      size="sm"
      title={formatMessage(t.reasonsTitle, { name })}
      description={t.reasonsIntro}
      closeLabel={dictionary.campaignDashboard.banner.close}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {dictionary.campaignDashboard.banner.close}
          </Button>
          {reviews && (
            <a href={reviewHref} className="realm-btn realm-btn--primary realm-btn--md">
              {t.review}
            </a>
          )}
        </>
      }
    >
      <ul className="realm-list-rule">
        {reasons.map(({ key, text, fix }) => (
          <li key={key} className="py-3">
            <p className="font-semibold text-fg">{text}</p>
            <p className="text-fg-secondary">{fix}</p>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
