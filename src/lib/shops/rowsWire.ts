/**
 * Body of `POST /api/campaigns/<id>/shop-rows`: the rows of one shop, each as
 * a save of campaign content sends it, with the order they book, the entry of
 * the DM role they record and the papers that change hands. The server reads it in rowsServer.ts.
 */
import type { SaveContentBody } from '../campaignContent/wire';
import type { CharacterEntryWrite } from '../campaign/inventoryWire';

/** Code of the answer when the order was decided meanwhile */
export const REQUEST_DECIDED = 'request_decided';

export type ShopRow = SaveContentBody & { id: string };

export interface ShopOrderDecision {
  distributionId: string;
  decision: 'applied' | 'declined';
}

/** A document that leaves the shelf or comes back to it: both parts, sealed anew for whoever has it then */
export interface ShopPaperRows {
  outside: ShopRow;
  inside: ShopRow;
  /** Who carries it from now on; missing when it goes back to the DM roles */
  place?: ShopRow;
  /** Rows that said who carried it before */
  drop: string[];
}

/** Papers in one request; plundering sends more of them one after the other */
export const MAX_MOVED_PAPERS = 20;

/** A row as the page knows it; the server compares it, so a page that is out of date stores nothing */
export interface KnownRow {
  id: string;
  revision: number;
}

/** Body of `POST /api/campaigns/<id>/shop-papers`: what customers may read of a paper before buying it (shelfCopy.ts) */
export interface ShopPaperCopyBody {
  shop: KnownRow;
  document: KnownRow;
  /** Its inside */
  text: KnownRow;
  /** The text under the paper's id on the shelf, then its picture */
  rows: ShopRow[];
}

export interface ShopRowsBody {
  /** The shop, its secret row or both */
  rows: ShopRow[];
  order?: ShopOrderDecision;
  /** What the customer gets or gives back with it; only together with the secret row, whose journal says so */
  entry?: CharacterEntryWrite;
  /** Only together with the secret row, which knows the documents, and never with a declined order */
  papers?: ShopPaperRows[];
}
