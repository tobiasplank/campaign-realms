/**
 * Every kind of campaign content with its parser, collected from the
 * `kinds.ts` files of all modules. Only tests need all of them at once; the
 * application opens rows with the list of the module that owns them.
 */
import { CAMPAIGN_CONTENT_KINDS } from '../../../types/database.types';
import { isObject } from '../../validate';
import type { ContentKinds } from '../registry';

type Entered = Required<ContentKinds>;

/** File -> its lists, by the name they are exported under */
export const KIND_FILES = import.meta.glob<Record<string, unknown>>(['../../**/kinds.ts', '../../**/*Kinds.ts', '!../../**/__tests__/**'], { eager: true });

/** Every list of every file, with the name of the file */
export const KIND_LISTS = Object.entries(KIND_FILES).flatMap(([file, exported]) => Object.values(exported).filter(isObject).map((list) => ({ file, list })));

export const ALL_CONTENT = Object.assign({}, ...KIND_LISTS.map(({ list }) => list)) as Entered;

export const missingKinds = () => CAMPAIGN_CONTENT_KINDS.filter((kind) => !Object.hasOwn(ALL_CONTENT, kind));
