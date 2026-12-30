/**
 * Campaign wizard step (settings mode) "Crowns" (plan
 * 20261221_plan_next_stage/03_roles.md, section 3): who the owner is and who
 * takes over. Only the owner changes something here, other DMs read it.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/crowns';
import { CROWN_TERMS, setDeputy } from '../../../lib/campaign/crowns';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast, showFailure, showToast } from '../../../lib/ui/toast';
import { PassCrownDialog, SilverCrownDialog, type CrownPerson } from '../crowns/CrownDialogs';
import { CrownMark } from '../crowns/CrownTag';

/** The crowns and the DMs who can carry them, as the settings page loads them */
export interface CrownsData {
  ownerId: string;
  deputyId: string | null;
  dms: CrownPerson[];
  /** The DMs could not be loaded: says so instead of offering a choice without them */
  unread?: string;
}

interface StepCrownsProps {
  campaignId: string;
  userId: string;
  crowns: CrownsData;
  dictionary: TranslationDictionary;
  /** Called after the gold crown moved, before the page changes */
  onPassed: () => void;
  /** Where the former owner goes afterwards */
  redirectHref: string;
}

export default function StepCrowns({ campaignId, userId, crowns, dictionary, onPassed, redirectHref }: StepCrownsProps) {
  const c = dictionary.crowns;
  const t = c.step;
  const [deputyId, setDeputyId] = useState(crowns.deputyId);
  const [open, setOpen] = useState<'gold' | 'silver' | null>(null);
  const [busy, setBusy] = useState(false);
  const isOwner = crowns.ownerId === userId;
  const others = crowns.dms.filter((dm) => dm.id !== crowns.ownerId);
  const nameOf = (id: string | null) => crowns.dms.find((dm) => dm.id === id)?.name || c.unnamed;
  const me = crowns.dms.find((dm) => dm.id === userId) ?? { id: userId, name: '', avatarUrl: null };
  // The holder of the silver crown first: most likely the next owner
  const heirs = [...others].sort((a, b) => Number(b.id === deputyId) - Number(a.id === deputyId));

  const takeBack = async () => {
    setBusy(true);
    try {
      await setDeputy(campaignId, null);
      setDeputyId(null);
      showToast(c.silver.takenBack);
    } catch (err) {
      showFailure(err, c.errors.failed);
    } finally {
      setBusy(false);
    }
  };

  const row = 'flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5';
  if (crowns.unread) {
    return (
      <div className="space-y-6">
        <WizardStepHeader title={t.title} description={t.description} />
        <Alert tone="warning">{crowns.unread}</Alert>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.title} description={t.description} />
      {!isOwner && <p className="text-xs text-fg-muted">{t.readOnly}</p>}
      <ul className="divide-y divide-line-subtle rounded-xl border border-line bg-surface">
        <li className={row}>
          <CrownMark kind="gold" className="text-xl" />
          <div className="min-w-0 flex-1 basis-48">
            <p className="font-semibold text-fg">
              {formatMessage(t.owner, { name: nameOf(crowns.ownerId) })}
              {isOwner && <span className="ml-2 text-2xs font-normal text-fg-muted">({c.pass.you})</span>}
            </p>
            <p className="text-xs text-fg-muted">{t.ownerHint}</p>
          </div>
          {isOwner && others.length > 0 && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setOpen('gold')}>
              {t.pass}
            </Button>
          )}
        </li>
        <li className={row}>
          <CrownMark kind="silver" className="text-xl" />
          <div className="min-w-0 flex-1 basis-48">
            <p className="font-semibold text-fg">
              {deputyId ? formatMessage(t.deputy, { name: nameOf(deputyId) }) : t.none}
              {deputyId === userId && <span className="ml-2 text-2xs font-normal text-fg-muted">({c.pass.you})</span>}
            </p>
            <p className="text-xs text-fg-muted">{deputyId ? formatMessage(t.deputyHint, { days: CROWN_TERMS.deputy.absent }) : formatMessage(t.noneHint, { days: CROWN_TERMS.dm.absent })}</p>
          </div>
          {isOwner && others.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {deputyId && (
                <Button size="sm" variant="ghost" busy={busy} onClick={() => void takeBack()}>
                  {t.takeBack}
                </Button>
              )}
              {others.some((dm) => dm.id !== deputyId) && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setOpen('silver')}>
                  {deputyId ? t.change : t.give}
                </Button>
              )}
            </div>
          )}
        </li>
      </ul>
      {isOwner && others.length === 0 && <Alert tone="info">{t.noDms}</Alert>}

      {open === 'gold' && (
        <PassCrownDialog
          campaignId={campaignId}
          candidates={heirs}
          deputyId={deputyId}
          deputyName={deputyId ? nameOf(deputyId) : null}
          me={me}
          dictionary={dictionary}
          onClose={() => setOpen(null)}
          onPassed={(name) => {
            queueToast(formatMessage(c.pass.done, { name }));
            onPassed();
            window.location.assign(redirectHref);
          }}
        />
      )}
      {open === 'silver' && (
        <SilverCrownDialog
          campaignId={campaignId}
          candidates={others.filter((dm) => dm.id !== deputyId)}
          deputyId={deputyId}
          deputyName={deputyId ? nameOf(deputyId) : null}
          dictionary={dictionary}
          onClose={() => setOpen(null)}
          onGiven={(id, name) => {
            showToast(formatMessage(c.silver.done, { name }));
            setDeputyId(id);
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}
