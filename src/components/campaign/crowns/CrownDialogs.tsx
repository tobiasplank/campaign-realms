/**
 * Giving the crowns away (plan 20261221_plan_next_stage/03_roles.md, section
 * 3): the gold crown with what changes for both sides and a second question,
 * the silver one short, because it can be taken back at any time. Opened
 * from the role menu for one DM, or from the settings, where the DM is
 * chosen in the dialog.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import ConfirmButton from '../../base/ConfirmButton';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import UserAvatar from '../../base/UserAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/crowns';
import { CROWN_TERMS, passCrown, setDeputy } from '../../../lib/campaign/crowns';
import { TRANSFER_PREVIOUS_ROLES, type TransferPreviousRole } from '../../../lib/campaign/roles';
import { formatMessage } from '../../../lib/ui/format';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { CROWN_CLASS, CrownMark } from './CrownTag';

/** A DM who can carry a crown */
export interface CrownPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

interface CrownDialogProps {
  campaignId: string;
  /** The DMs to choose from; one of them needs no choice */
  candidates: CrownPerson[];
  /** Holder of the silver crown */
  deputyId: string | null;
  deputyName: string | null;
  dictionary: TranslationDictionary;
  onClose: () => void;
}

const Points = ({ points }: { points: { icon: IconName; text: string }[] }) => (
  <ul className="space-y-2 text-sm text-fg-secondary">
    {points.map((point) => (
      <li key={point.text} className="flex items-start gap-2.5">
        <Icon name={point.icon} className="mt-0.5 shrink-0 text-accent" />
        <span>{point.text}</span>
      </li>
    ))}
  </ul>
);

/** The chosen DM, with a choice when there are several */
function useChoice(candidates: CrownPerson[], unnamed: string) {
  const [id, setId] = useState(candidates[0]?.id ?? '');
  const person = candidates.find((candidate) => candidate.id === id) ?? candidates[0];
  return { person, name: person?.name || unnamed, setId, options: candidates.map((candidate) => ({ value: candidate.id, label: candidate.name || unnamed })) };
}

export function PassCrownDialog({ campaignId, candidates, deputyId, deputyName, me, dictionary, onClose, onPassed }: CrownDialogProps & { me: CrownPerson; onPassed: (name: string) => void }) {
  const c = dictionary.crowns;
  const t = c.pass;
  const { person, name, setId, options } = useChoice(candidates, c.unnamed);
  const [role, setRole] = useState<TransferPreviousRole>('dm');
  const [becomeDeputy, setBecomeDeputy] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!person) return null;

  const deputyHint = deputyId === person.id ? formatMessage(t.deputyHintFrom, { name }) : deputyId ? formatMessage(t.deputyHintReplaces, { name: deputyName || c.unnamed }) : t.deputyHint;
  const pass = async () => {
    setBusy(true);
    setError(null);
    try {
      await passCrown(campaignId, person.id, role, role === 'dm' && becomeDeputy);
      onPassed(name);
    } catch (err) {
      setError(shownMessage(err, c.errors.failed));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={candidates.length > 1 ? t.titleOpen : formatMessage(t.title, { name })}
      icon="crown"
      iconClassName={CROWN_CLASS.gold}
      onClose={onClose}
      closeLabel={c.close}
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {c.cancel}
          </Button>
          <ConfirmButton size="sm" variant="danger" icon="crown" confirmLabel={t.confirm} busy={busy} onConfirm={pass}>
            {t.button}
          </ConfirmButton>
        </>
      }
    >
      <div className="space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}
        {candidates.length > 1 && <SelectField label={t.choose} value={person.id} options={options} onChange={setId} disabled={busy} />}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center text-sm">
          <div className="flex min-w-0 flex-col items-center gap-1">
            <UserAvatar src={me.avatarUrl} name={me.name || c.unnamed} size="lg" />
            <span className="font-semibold text-fg">{t.you}</span>
            <span className="text-xs text-fg-muted">{role === 'dm' ? t.staysDm : role === 'player' ? t.becomesPlayer : t.becomesGuest}</span>
          </div>
          <div className="flex flex-col items-center gap-1 text-fg-muted">
            <CrownMark kind="gold" className="text-2xl" />
            <Icon name="arrow-right" />
          </div>
          <div className="flex min-w-0 flex-col items-center gap-1">
            <UserAvatar src={person.avatarUrl} name={name} size="lg" />
            <span className="max-w-full truncate font-semibold text-fg">{name}</span>
            <span className="text-xs text-fg-muted">{t.becomesOwner}</span>
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-fg">{formatMessage(t.only, { name })}</p>
          <Points
            points={[
              { icon: 'shield', text: t.appoint },
              { icon: 'crown', text: t.give },
              { icon: 'trash', text: t.delete },
            ]}
          />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-fg">{t.role}</p>
          <SegmentedControl<TransferPreviousRole> label={t.role} value={role} onChange={setRole} options={TRANSFER_PREVIOUS_ROLES.map((value) => ({ value, label: dictionary.roles[value] }))} />
          {role !== 'dm' && <p className="text-xs text-warning">{t.roleHint}</p>}
        </div>
        {role === 'dm' && <Checkbox checked={becomeDeputy} onChange={setBecomeDeputy} label={t.deputy} description={deputyHint} disabled={busy} />}
      </div>
    </Dialog>
  );
}

export function SilverCrownDialog({ campaignId, candidates, deputyId, deputyName, dictionary, onClose, onGiven }: CrownDialogProps & { onGiven: (id: string, name: string) => void }) {
  const c = dictionary.crowns;
  const t = c.silver;
  const { person, name, setId, options } = useChoice(candidates, c.unnamed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!person) return null;

  const give = async () => {
    setBusy(true);
    setError(null);
    try {
      await setDeputy(campaignId, person.id);
      onGiven(person.id, name);
    } catch (err) {
      setError(shownMessage(err, c.errors.failed));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={candidates.length > 1 ? t.titleOpen : formatMessage(t.title, { name })}
      icon="crown"
      iconClassName={CROWN_CLASS.silver}
      onClose={onClose}
      closeLabel={c.close}
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {c.cancel}
          </Button>
          <Button size="sm" variant="primary" icon="crown" busy={busy} onClick={() => void give()}>
            {t.button}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {candidates.length > 1 && <SelectField label={t.choose} value={person.id} options={options} onChange={setId} disabled={busy} />}
        <p className="text-sm text-fg-secondary">{formatMessage(t.text, { name })}</p>
        <Points
          points={[
            { icon: 'log-out', text: formatMessage(t.leave, { name }) },
            { icon: 'hourglass', text: formatMessage(t.away, { name, days: CROWN_TERMS.deputy.absent, answer: CROWN_TERMS.deputy.answer }) },
            { icon: 'undo', text: t.back },
            ...(deputyId && deputyId !== person.id ? [{ icon: 'info' as const, text: formatMessage(t.replaces, { name: deputyName || c.unnamed }) }] : []),
          ]}
        />
      </div>
    </Dialog>
  );
}
