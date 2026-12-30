/**
 * Whether the opened sheet of a character waits for a DM role (plan
 * documentation/20261228_plan_edit_for_player_and_approvals.md, section 3),
 * for the owner's page and the review. Judged again when the campaign's rules,
 * experience or granted levels change.
 */
import { useEffect, useState } from 'react';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { approvalNeed, loadApprovalRules, STRICT_APPROVAL, type ApprovalNeed } from '../../lib/characters/approvalNeed';
import type { SectionHandle } from '../../lib/characters/client';
import type { ApprovalTarget } from '../../lib/characters/sharing';
import type { ApprovalMode } from '../../lib/campaign/approvalMode';
import type { CampaignCharacterRules } from '../../lib/campaign/rules';
import type { Identity } from '../../lib/crypto/identity';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheetSection } from '../../lib/rules/srd521/parse';

export interface OpenedSheet {
  value: CharacterSheetSection;
  plaintext: Uint8Array;
  handle: SectionHandle;
}

interface JudgedNeed extends ApprovalNeed {
  mode: ApprovalMode;
  /** The campaign's rules as last loaded; null before the first load worked */
  rules: CampaignCharacterRules | null;
}

const LIVE_TABLES = ['campaigns', 'campaign_content', 'campaign_messages'] as const;

/** null while it isn't known, without a campaign or without a sheet */
export function useApprovalNeed(target: ApprovalTarget | null, sheet: OpenedSheet | null, content: RulesContent, identity: Identity): JudgedNeed | null {
  const [need, setNeed] = useState<JudgedNeed | null>(null);
  const [run, setRun] = useState(0);
  const enabled = target !== null && sheet !== null;
  useRealtime(target?.campaignId ?? '', LIVE_TABLES, () => setRun((count) => count + 1), { enabled, throttleMs: 1500 });

  useEffect(() => {
    if (!target || !sheet) {
      setNeed(null);
      return;
    }
    let active = true;
    (async () => {
      const rules = await ensureCampaignKeys(target.campaignId, identity)
        .then((keys) => loadApprovalRules(target.campaignId, keys, identity))
        .catch((err: unknown) => {
          console.error('[characters] Loading the approval rules failed:', err);
          return STRICT_APPROVAL;
        });
      return { ...(await approvalNeed(target, sheet, content, rules)), mode: rules.mode, rules: rules === STRICT_APPROVAL ? null : rules.rules };
    })()
      .then((next) => active && setNeed((last) => ({ ...next, rules: next.rules ?? last?.rules ?? null })))
      .catch((err: unknown) => console.error('[characters] Checking the approval failed:', err));
    return () => {
      active = false;
    };
  }, [target, sheet, content, identity, run]);

  return need;
}
