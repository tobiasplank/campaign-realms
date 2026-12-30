/**
 * "New content" of the campaign's library (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 10): every kind the content
 * wizard writes, and the ready-made pack of repair materials.
 */
import Artwork from '../base/Artwork';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import HomebrewPacks from './HomebrewPacks';
import LibraryPicture from './LibraryPicture';
import type { ContentWorkspace } from './workspace';
import type { WizardKind } from '../../lib/campaignContent/drafts';
import { srdKey } from '../../lib/campaignContent/resolve';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import '../../styles/library.css';

const FOR_CHARACTERS = ['class', 'subclass', 'species', 'background', 'feat', 'language'] as const satisfies readonly WizardKind[];
/** The picture of a well-known SRD entry stands for its kind */
const FOR_THE_WORLD = [
  { kind: 'spell', example: { kind: 'spell', slug: 'light' } },
  { kind: 'item', example: { kind: 'item', slug: 'longsword' } },
  { kind: 'creature', example: { kind: 'monster', slug: 'wolf' } },
  { kind: 'commoner', example: null },
] as const satisfies readonly { kind: WizardKind; example: unknown }[];

interface NewContentProps {
  workspace: ContentWorkspace;
  onAdded: () => void;
  onClose: () => void;
}

export default function NewContent({ workspace, onAdded, onClose }: NewContentProps) {
  const { dictionary, publicId } = workspace;
  const t = dictionary.contentManager;
  const href = (kind: WizardKind) => `/campaigns/${publicId}/content/new?kind=${kind}`;
  return (
    <Dialog open title={t.create.title} description={t.create.question} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-6">
        <section className="space-y-2" aria-labelledby="new-for-characters">
          <h3 id="new-for-characters" className="font-serif text-xl font-medium">{t.groups.character}</h3>
          <ul className="realm-library-kinds realm-surface">
            {FOR_CHARACTERS.map((kind) => (
              <li key={kind}>
                <a href={href(kind)}>
                  {t.kindTags[kind]}
                  <Icon name="chevron-right" />
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-2" aria-labelledby="new-for-the-world">
          <h3 id="new-for-the-world" className="font-serif text-xl font-medium">{t.create.world}</h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {FOR_THE_WORLD.map(({ kind, example }) => (
              <PictureRow
                key={kind}
                href={href(kind)}
                picture={
                  example ? (
                    <LibraryPicture entry={{ kind: example.kind, srdKey: srdKey(example.kind, example.slug), facts: {} }} />
                  ) : (
                    <Artwork id="species-human-2" sizes="4rem" className="realm-library__picture realm-picture-rows__picture" />
                  )
                }
                name={t.create.kinds[kind].name}
                detail={t.create.kinds[kind].hint}
              />
            ))}
          </ul>
        </section>
        <HomebrewPacks workspace={workspace} onAdded={onAdded} />
      </div>
    </Dialog>
  );
}
