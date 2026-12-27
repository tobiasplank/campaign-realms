/**
 * A dead character on the sheet (plan 20261215_plan_session_one_feedback.md,
 * S0, B1): healing can't help by the rules, so the panel says why. Whoever
 * runs the character's play without a Dungeon Master above them (DM roles,
 * NPC pages, characters outside a campaign) corrects a death that should
 * not have happened: hit points to set, death saves cleared, Exhaustion 6
 * lowered on request. A quiet painting stands above the panel; it comes from a
 * pack every sheet loads (PlayPanel.tsx), so its address tells nobody of a
 * death ([SEC-1]).
 */
import { useState } from 'react';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { usePicturesEnded, useSrdPicture, useSrdPictures } from '../../lib/srd/useSrdPicture';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { correctDeath, deadOfExhaustion, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

interface CorrectDeathProps {
  state: CharacterPlayState;
  limits: PlayLimits;
  onChange: (next: CharacterPlayState) => void;
  /** The reader may correct the death; otherwise only the reason shows */
  corrects: boolean;
  dictionary: TranslationDictionary;
}

export default function CorrectDeath({ state, limits, onChange, corrects, dictionary }: CorrectDeathProps) {
  const t = dictionary.characters.play.correctDeath;
  const painting = useSrdPicture('death', artPicturePath('event-death'));
  /** Its place stays free while it loads */
  const loading = !usePicturesEnded('death');
  const wanted = useSrdPictures(null);
  const [open, setOpen] = useState(false);
  const [hp, setHp] = useState(1);
  const exhausted = deadOfExhaustion(state);
  const [lower, setLower] = useState(exhausted);

  const confirm = () => {
    onChange(correctDeath(state, limits, hp, lower));
    setOpen(false);
    showToast(formatMessage(t.done, { hp }));
  };

  return (
    <div className="space-y-2">
      {/* A quiet painting marks the death before the facts (plan 20261220 phase 8) */}
      {wanted && (painting || loading) && <div className="realm-art realm-art--brush realm-event-art max-w-md">{painting && <img src={painting} alt="" />}</div>}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-danger-line bg-danger-surface px-3 py-2">
        <Icon name="skull" className="text-danger" />
        <p className="min-w-0 flex-1 text-xs text-fg-secondary">{corrects ? t.hintDm : t.hintPlayer}</p>
        {corrects && (
          <Button
            variant="secondary"
            size="sm"
            icon="heart-pulse"
            onClick={() => {
              setHp(1);
              setLower(exhausted);
              setOpen(true);
            }}
          >
            {t.action}
          </Button>
        )}
        <Dialog
          open={open}
          title={t.title}
          description={t.text}
          onClose={() => setOpen(false)}
          closeLabel={dictionary.ui.close}
          footer={
            <>
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                {dictionary.ui.cancel}
              </Button>
              <Button variant="primary" size="sm" icon="heart-pulse" disabled={exhausted && !lower} onClick={confirm}>
                {t.confirm}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <NumberStepper label={t.hp} decreaseLabel={dictionary.characters.play.hpDown} increaseLabel={dictionary.characters.play.hpUp} value={hp} min={1} max={limits.maxHp} onChange={setHp} typeable />
            {exhausted && <Checkbox checked={lower} onChange={setLower} label={t.lowerExhaustion} description={t.lowerExhaustionHint} />}
          </div>
        </Dialog>
      </div>
    </div>
  );
}
