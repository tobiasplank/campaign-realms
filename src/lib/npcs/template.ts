/**
 * The creature an NPC's values were copied from (plan
 * 20261229_plan_npc_like_characters.md, section 3, phase 4). The NPC keeps its
 * own copy: a creature that changes never changes an NPC by itself, a DM role
 * is told and decides. DM roles only; `NpcBase` never reaches the sheet.
 */
import { canonicalJson } from '../catalog/model';
import type { CampaignLibrary } from '../campaignContent/library';
import { loadStatBlock } from '../companions/creatures';
import type { LocalizedText } from '../srd/content';
import type { CampaignContentVisibility } from '../../types/database.types';
import { MONSTER_SECTIONS, type CommonerGmData, type MonsterData } from '../srd/schema';
import { keepUses, withoutUses } from './blockUses';
import { copyOf, valuesPrint, type GivenValues, type StatBlockCopy } from './given';
import type { NpcBase } from './secret';
import { npcStatBlockSheet, type NpcStatBlockSheet } from './statBlock';
import { validMonster } from './statBlockSources';

export interface NpcTemplate {
  ref: string;
  /** SRD creatures are never written to ([DOM-SRD-OVERLAY]) */
  kind: 'srd' | 'creature' | 'commoner';
  name: LocalizedText;
  /** With its attacks linked, as an NPC would get it now */
  copy: StatBlockCopy;
  print: string;
}

/** What of the campaign content is needed to find a creature */
export interface TemplateLibrary {
  entries: readonly Pick<CampaignLibrary['entries'][number], 'id' | 'kind' | 'visibility' | 'payload'>[];
}

const SRD = 'srd:';
const CAMPAIGN = 'campaign:';

/** Null when the creature is gone or nobody can read it: the NPC's values stay, there is only nothing to go back to */
export async function loadTemplate(ref: string, library: TemplateLibrary): Promise<NpcTemplate | null> {
  const found = ref.startsWith(SRD) ? await srdTemplate(ref.slice(SRD.length)) : campaignTemplate(ref, library);
  if (!found) return null;
  const copy = await copyOf(ref, found.name, found.data);
  return { ref, kind: found.kind, name: found.name, copy, print: copy.origin!.print! };
}

type Found = Pick<NpcTemplate, 'kind' | 'name'> & { data: MonsterData };

async function srdTemplate(slug: string): Promise<Found | null> {
  const block = await loadStatBlock(slug);
  return block && { kind: 'srd', name: block.name, data: block.data };
}

/** Only SRD creatures and commoners noted without their id have none */
export function campaignTemplate(ref: string, { entries }: TemplateLibrary): (Found & { id: string; visibility: CampaignContentVisibility }) | null {
  if (!ref.startsWith(CAMPAIGN)) return null;
  const id = ref.slice(CAMPAIGN.length);
  const entry = entries.find((other) => other.id === id);
  if (entry?.kind === 'creature' && validMonster(entry.payload.data)) return { id, visibility: entry.visibility, kind: 'creature', name: entry.payload.name, data: entry.payload.data };
  if (entry?.kind !== 'commoner' || entry.payload.data.part !== 'gm') return null;
  const { statBlock, profile } = entry.payload.data as unknown as CommonerGmData;
  return statBlock && validMonster(statBlock) ? { id, visibility: entry.visibility, kind: 'commoner', name: entries.find((other) => other.id === profile)?.payload.name ?? entry.payload.name, data: statBlock } : null;
}

/** The note counts only beside the values it was written for */
export const baseOf = (sheet: Pick<NpcStatBlockSheet, 'assigned'>, base: NpcBase | null): NpcBase | null => (base && base.assigned === sheet.assigned ? base : null);

/** Whether the creature changed since the NPC got its values, or since a DM left them as they are */
export const templateChanged = (base: NpcBase, template: Pick<NpcTemplate, 'print'>): boolean => base.print !== undefined && base.print !== template.print;

/** The creature of the campaign when it changed since. SRD creatures change only with a release, so the page doesn't load them to ask */
export async function changedTemplate(base: NpcBase, library: TemplateLibrary): Promise<Pick<NpcTemplate, 'name' | 'print'> | null> {
  const found = campaignTemplate(base.ref, library);
  if (!found) return null;
  const print = await valuesPrint(found.data);
  return templateChanged(base, { print }) ? { name: found.name, print } : null;
}

/** Whether the NPC's values are the creature's */
export const likeTemplate = (sheet: Pick<NpcStatBlockSheet, 'name' | 'statBlock'>, { copy }: Pick<NpcTemplate, 'copy'>): boolean =>
  canonicalJson(withoutUses(sheet.statBlock)) === canonicalJson(copy.data) && canonicalJson(sheet.name) === canonicalJson(copy.name);

/** What a stat block carries and fights with, as far as its gear depends on it */
const gearLines = (data: MonsterData): string =>
  canonicalJson([data.gear ?? [], data.details.gear ?? {}, MONSTER_SECTIONS.map((section) => (data.sections[section]?.entries ?? []).flatMap(({ item }) => (item ? [item] : [])))]);

/**
 * The NPC with the values of its creature. They stay the same values
 * (`assigned`) while the creature carries the same: what the NPC gave away
 * isn't offered again. What rests goes on resting. `renewed` is a new random id for the other case, so
 * the new gear is offered.
 */
export function fromTemplate(sheet: NpcStatBlockSheet, { ref, copy, print }: NpcTemplate, renewed: string): GivenValues {
  const data = keepUses(sheet.statBlock, copy.data);
  if (copy.unread) return { sheet: npcStatBlockSheet(copy.name, data, sheet.source), base: null };
  const assigned = sheet.assigned && gearLines(sheet.statBlock) === gearLines(copy.data) ? sheet.assigned : renewed;
  return { sheet: npcStatBlockSheet(copy.name, data, sheet.source, assigned), base: { assigned, ref, print } };
}
