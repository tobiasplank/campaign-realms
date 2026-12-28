/**
 * Document structure of the planning text (phases P and R), shared by the
 * browser editor (`PlanTextEditor`) and the assistant's live writes (plan
 * 20261215_plan_claude_mcp_server.md, D7): the TipTap extensions that make
 * up the schema, the Yjs field, seeding a shared document from a stored
 * revision, and appending blocks to a shared document. Works without a DOM.
 */
import { Extension, Mark, getSchema, mergeAttributes, type AnyExtension } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { Placeholder } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { safeHref } from '../wiki/doc';
import { tableExtensions } from '../wiki/tableEditing';
import { newHeadingId, type PlanDoc } from './doc';
import '../../styles/writing.css';

export const HEADINGS = [1, 2, 3, 4] as const;
/** Yjs field the editor binds to */
export const LIVE_FIELD = 'default';
/** Client id of seeded items; identical seeds merge */
export const SEED_CLIENT_ID = 1;

/** Stable ids on headings; new and duplicated headings get a fresh one */
export const HeadingIds = Extension.create({
  name: 'headingIds',
  addGlobalAttributes() {
    return [
      {
        types: ['heading'],
        attributes: {
          id: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-section'),
            renderHTML: (attributes) => (attributes.id ? { 'data-section': attributes.id } : {}),
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _old, state) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;
          const used = new Set<string>();
          const tr = state.tr;
          let changed = false;
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'heading') return;
            let id = node.attrs.id as string | null;
            if (!id || used.has(id)) {
              do id = newHeadingId();
              while (used.has(id));
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, id });
              changed = true;
            }
            used.add(id);
          });
          return changed ? tr : null;
        },
      }),
    ];
  },
});

/** A link to another entry or one of its sections: `{ type: 'planLink', attrs: { entry, heading } }` */
export const PlanLink = Mark.create({
  name: 'planLink',
  inclusive: false,
  addAttributes() {
    return {
      entry: { default: null, parseHTML: (element) => element.getAttribute('data-plan-entry'), renderHTML: (attributes) => ({ 'data-plan-entry': attributes.entry }) },
      heading: { default: null, parseHTML: (element) => element.getAttribute('data-plan-heading'), renderHTML: (attributes) => (attributes.heading ? { 'data-plan-heading': attributes.heading } : {}) },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-plan-entry]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'realm-wiki-link' }), 0];
  },
});

/** Extensions shared by the editor and the seed schema */
export function planExtensions(placeholder: string, live: boolean): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [...HEADINGS] },
      code: false,
      codeBlock: false,
      // Collaboration brings its own undo, which only undoes one's own changes
      ...(live ? { undoRedo: false as const } : {}),
      link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'], isAllowedUri: (url) => safeHref(url) !== null },
    }),
    ...tableExtensions(),
    HeadingIds,
    PlanLink,
    Placeholder.configure({ placeholder }),
  ];
}

/**
 * Whether somebody else wrote in the shared document since it was filled,
 * also when nothing of it is left. Another window of the same person and the
 * assistant count as others: the document doesn't tell who they are.
 */
export const othersWrote = (doc: Y.Doc): boolean => [...doc.store.clients.keys()].some((client) => client !== doc.clientID && client !== SEED_CLIENT_ID);

const liveSchema = () => getSchema(planExtensions('', true));

/**
 * Fills an empty shared document from the stored text. The items get a
 * fixed client id, so two editors seeding the same revision at once create
 * the same items, which Yjs merges.
 */
export function seedDoc(doc: Y.Doc, initial: PlanDoc) {
  if (doc.getXmlFragment(LIVE_FIELD).length > 0) return;
  const seed = new Y.Doc();
  seed.clientID = SEED_CLIENT_ID;
  prosemirrorJSONToYXmlFragment(liveSchema(), initial, seed.getXmlFragment(LIVE_FIELD));
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed));
  seed.destroy();
}

/**
 * Appends blocks (top-level nodes of a planning document) to the end of a
 * shared document and returns the Yjs update to send to the other editors.
 */
export function appendBlocks(doc: Y.Doc, blocks: PlanDoc['content']): Uint8Array {
  const scratch = new Y.Doc();
  prosemirrorJSONToYXmlFragment(liveSchema(), { type: 'doc', content: blocks }, scratch.getXmlFragment(LIVE_FIELD));
  const before = Y.encodeStateVector(doc);
  const fragment = doc.getXmlFragment(LIVE_FIELD);
  // y-tiptap builds only elements and texts; hooks never occur in a planning text
  const items = scratch
    .getXmlFragment(LIVE_FIELD)
    .toArray()
    .flatMap((item) => (item instanceof Y.XmlElement || item instanceof Y.XmlText ? [item.clone()] : []));
  doc.transact(() => fragment.insert(fragment.length, items));
  scratch.destroy();
  return Y.encodeStateAsUpdate(doc, before);
}
