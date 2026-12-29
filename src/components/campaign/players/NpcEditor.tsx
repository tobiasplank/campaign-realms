/**
 * The editor for the values of an NPC (plan
 * 20261229_plan_npc_like_characters.md, phase 3): the character wizard or the
 * creature editor. Each loads on its own, so the page never brings both.
 */
import type { ComponentProps } from 'react';
import { later } from '../../base/Later';

const NpcClassEditor = later(() => import('./NpcClassEditor'), { spinner: true });
const NpcBlockEditor = later(() => import('./NpcBlockEditor'), { spinner: true });

type Props = ({ values: 'build' } & ComponentProps<typeof NpcClassEditor>) | ({ values: 'statblock' } & ComponentProps<typeof NpcBlockEditor>);

export default function NpcEditor(props: Props) {
  return props.values === 'build' ? <NpcClassEditor {...props} /> : <NpcBlockEditor {...props} />;
}
