/**
 * No view fetches the campaign's keys only once: after a key was handed on or
 * replaced it would open nothing and look empty. Views that keep keys open
 * use `useCampaignKeys`; every other component that fetches them stands here
 * with the reason why its keys are fresh.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = join(import.meta.dirname, '../../../components');

/** Fetches them in every load, and loads on live signals */
const EVERY_LOAD = [
  'campaign/cockpit/CockpitPlan.tsx',
  'campaign/dashboard/CampaignDashboard.tsx',
  'campaign/dashboard/WorldLine.tsx',
  'campaign/distribution/PartyStorage.tsx',
  'campaign/distribution/useDistributionLedger.ts',
  'campaign/players/NpcPage.tsx',
  'campaign/players/PlayerManagement.tsx',
  'campaign/players/useAdvancementFlags.ts',
  'campaign/players/useNpcs.ts',
  'campaign/workspace/CampaignCharacters.tsx',
  'campaign/workspace/CampaignKeyStatus.tsx',
  'campaign/workspace/CampaignNpcs.tsx',
  'campaign/workspace/useCampaignKeys.ts',
  'campaign/workspace/useDmAutomat.ts',
  'campaign/workspace/usePartyData.ts',
  'character/CampaignRulesGate.tsx',
  'character/CharacterReview.tsx',
  'character/useApprovalNeed.ts',
  'character/useInventoryLedger.ts',
  'character/useRepairOffers.ts',
  'codex/CodexApp.tsx',
  'content/ContentManager.tsx',
  'documents/useDocuments.ts',
  'encounters/DmEncounters.tsx',
  'journal/JournalApp.tsx',
  'planning/PlanningApp.tsx',
  'play/useAdvancement.ts',
  'quests/useQuestMarks.ts',
];

/** Fetches them for one step the member takes, or for a form that says it could not load */
const ONE_STEP = [
  'campaign/conditions/ConditionEditor.tsx',
  'campaign/currency/CurrencyEditor.tsx',
  // Runs with every live load of CampaignCharacters, which hands it the characters
  'campaign/dashboard/Vitals.tsx',
  'campaign/distribution/HandoverBoard.tsx',
  'campaign/distribution/DistributionWizard.tsx',
  // Reads the papers once when the wizard opens; what moves later is read afresh
  'campaign/distribution/PlunderPapers.tsx',
  // Answers one entry
  'campaign/players/CharacterOverview.tsx',
  'campaign/players/NpcClassEditor.tsx',
  'campaign/players/NpcBlockEditor.tsx',
  'campaign/welcome/BringCharacter.tsx',
  'campaign/wizard/CampaignWizard.tsx',
  'campaign/wizard/OpenProposalsNote.tsx',
  'campaign/workspace/CampaignParties.tsx',
  'campaign/workspace/KeyFingerprints.tsx',
  'campaign/workspace/SessionEndDialog.tsx',
  'character/AssignCompanion.tsx',
  'character/CampaignSharing.tsx',
  'character/CharacterDialogs.tsx',
  'character/PlayerCharacterEditor.tsx',
  'character/ProposalView.tsx',
  'character/CharacterPage.tsx',
  'character/ConvertToNpcDialog.tsx',
  'character/HandoverDialog.tsx',
  'character/RekeyNotice.tsx',
  'character/conform/RulesConform.tsx',
  'character/trades/TradePapers.tsx',
  'character/wizard/CharacterWizard.tsx',
  'content/wizard/ContentWizard.tsx',
  'encounters/useEncounterLink.ts',
  'settings/AccountClosingDialog.tsx',
];

const files = readdirSync(COMPONENTS, { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => /\.tsx?$/.test(path) && !path.includes('__tests__'));
const source = (path: string) => readFileSync(join(COMPONENTS, path), 'utf8');

describe('keys of campaign views', () => {
  it('are never fetched only once: use useCampaignKeys, or say here why the keys are fresh', () => {
    const fetching = files.filter((path) => source(path).includes('ensureCampaignKeys('));
    expect(fetching.sort()).toEqual([...EVERY_LOAD, ...ONE_STEP].sort());
  });

  it('come with every load of views that hear of changes', () => {
    expect(EVERY_LOAD.filter((path) => !source(path).includes('useRealtime('))).toEqual([]);
  });

  it('are not kept in a state that nothing renews', () => {
    const kept = files.filter((path) => source(path).includes('useState<CampaignKeys'));
    expect(kept.filter((path) => !EVERY_LOAD.includes(path))).toEqual([]);
  });
});
