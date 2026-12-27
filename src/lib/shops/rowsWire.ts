/**
 * Body of `POST /api/campaigns/<id>/shop-rows`: the rows of one shop, each as
 * a save of campaign content sends it, with the order they book and the entry
 * of the DM role they record. The server reads it in rowsServer.ts.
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

export interface ShopRowsBody {
  /** The shop, its secret row or both */
  rows: ShopRow[];
  order?: ShopOrderDecision;
  /** What the customer gets or gives back with it; only together with the secret row, whose journal says so */
  entry?: CharacterEntryWrite;
}
