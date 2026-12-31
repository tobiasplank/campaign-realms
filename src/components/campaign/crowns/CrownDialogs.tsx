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
import ChoiceRows from '../../base/ChoiceRows';
import ConfirmButton from '../../base/ConfirmButton';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import Toggle from '../../base/Toggle';
import UserAvatar from '../../base/UserAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/crowns';
import { CROWN_TERMS, passCrown, setDeputy } from '../../../lib/campaign/crowns';
import { TRANSFER_PREVIOUS_ROLES, type TransferPreviousRole } from '../../../lib/campaign/roles';
import { formatMessage } from '../../../lib/ui/format';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { CROWN_CLASS } from './CrownTag';
import '../../../styles/party.css';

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

const Points = ({ points }: { points: { icon: IconName; title: string; text?: string }[] }) => (
  <ul className="realm-surface realm-list-rule px-4">
    {points.map((point) => (
      <li key={point.title} className="flex items-center gap-3 py-3 text-xs">
        <Icon name={point.icon} className="shrink-0 text-xl text-fg-secondary" />
        <span>
          <strong className="block text-sm">{point.title}</strong>
          {point.text}
        </span>
      </li>
    ))}
  </ul>
);

/** Whom the crown goes to: a row with the picture, a choice among several */
function Choice({ label, person, deputyId, candidates, unnamed, busy, onChoose, dictionary }: { label: string; person: CrownPerson; deputyId: string | null; candidates: CrownPerson[]; unnamed: string; busy: boolean; onChoose: (id: string) => void; dictionary: TranslationDictionary }) {
  return (
    <ChoiceRows
      label={label}
      value={person.id}
      onChange={onChoose}
      options={candidates.map((candidate) => ({
        value: candidate.id,
        label: candidate.name || unnamed,
        detail: candidate.id === deputyId ? dictionary.crowns.carriesSilver : dictionary.roles.dm,
        disabled: busy,
        picture: <UserAvatar src={candidate.avatarUrl} name={candidate.name || unnamed} size="md" className="realm-member__picture" />,
      }))}
    />
  );
}

/** The chosen DM */
function useChoice(candidates: CrownPerson[], unnamed: string) {
  const [id, setId] = useState(candidates[0]?.id ?? '');
  const person = candidates.find((candidate) => candidate.id === id) ?? candidates[0];
  return { person, name: person?.name || unnamed, setId };
}

export function PassCrownDialog({ campaignId, candidates, deputyId, deputyName, dictionary, onClose, onPassed }: CrownDialogProps & { onPassed: (name: string) => void }) {
  const c = dictionary.crowns;
  const t = c.pass;
  const { person, name, setId } = useChoice(candidates, c.unnamed);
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
    <Dialog open size="sm" title={t.heading} description={t.about} icon="crown" iconClassName={CROWN_CLASS.gold} onClose={onClose} closeLabel={c.close}>
      <div className="space-y-5 pb-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <Choice label={t.choose} person={person} deputyId={deputyId} candidates={candidates} unnamed={c.unnamed} busy={busy} onChoose={setId} dictionary={dictionary} />
        <div>
          <h3 className="font-serif text-xl font-semibold">{formatMessage(t.only, { name })}</h3>
          <p className="text-sm">{t.rights}</p>
        </div>
        <ChoiceRows<TransferPreviousRole> label={t.role} value={role} onChange={setRole} options={TRANSFER_PREVIOUS_ROLES.map((value) => ({ value, label: dictionary.roles[value], disabled: busy }))} hint={role === 'dm' ? undefined : t.roleHint} />
        {role === 'dm' && (
          <div className="realm-surface px-4 py-3">
            <Toggle checked={becomeDeputy} onChange={setBecomeDeputy} label={t.deputy} description={deputyHint} disabled={busy} />
          </div>
        )}
        <div className="flex flex-col items-center gap-1">
          <ConfirmButton variant="primary" className="w-full max-w-80" confirmLabel={t.confirm} busy={busy} onConfirm={pass}>
            {t.button}
          </ConfirmButton>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {c.cancel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function SilverCrownDialog({ campaignId, candidates, deputyId, deputyName, dictionary, onClose, onGiven }: CrownDialogProps & { onGiven: (id: string, name: string) => void }) {
  const c = dictionary.crowns;
  const t = c.silver;
  const { person, name, setId } = useChoice(candidates, c.unnamed);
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
    <Dialog open size="sm" title={t.heading} description={t.about} icon="crown" iconClassName={CROWN_CLASS.silver} onClose={onClose} closeLabel={c.close}>
      <div className="space-y-5 pb-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <Choice label={t.choose} person={person} deputyId={deputyId} candidates={candidates} unnamed={c.unnamed} busy={busy} onChoose={setId} dictionary={dictionary} />
        <p className="text-sm">{formatMessage(t.text, { name })}</p>
        <Points
          points={[
            { icon: 'log-out', title: t.leave, text: formatMessage(t.leaveThen, { name }) },
            { icon: 'hourglass', title: formatMessage(t.away, { days: CROWN_TERMS.deputy.absent }), text: formatMessage(t.awayThen, { name, answer: CROWN_TERMS.deputy.answer }) },
            { icon: 'undo', title: t.back },
            ...(deputyId && deputyId !== person.id ? [{ icon: 'info' as const, title: formatMessage(t.replaces, { name: deputyName || c.unnamed }) }] : []),
          ]}
        />
        <div className="flex flex-col items-center gap-1">
          <Button variant="primary" className="w-full max-w-80" busy={busy} onClick={() => void give()}>
            {t.button}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {c.cancel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
