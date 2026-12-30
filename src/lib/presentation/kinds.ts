/**
 * Kinds of campaign content the table enters (campaignContent/registry.ts,
 * plan 07b). The state of the table stands apart: players' pages ask for
 * nothing else.
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseAlbums } from './albums';
import { parseScenePicture } from './piece';
import { parseStage, parseStageQueue } from './stage';

export const STAGE_CONTENT = {
  stage: strict(parseStage),
} as const satisfies ContentKinds;

export const PICTURE_CONTENT = {
  scene_picture: strict(parseScenePicture),
  stage_queue: strict(parseStageQueue),
  picture_albums: strict(parseAlbums),
} as const satisfies ContentKinds;
