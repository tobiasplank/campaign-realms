/** Wire format of trade negotiations (GET /api/campaigns/<id>/trades) */
export type TradeSide = 'from' | 'to';

export interface StoredTrade {
  id: string;
  /** The character that started the negotiation */
  fromId: string;
  toId: string;
  /** Empty when that account is gone */
  createdBy: string;
  /** The pair of pending entries that shows the current table */
  distributionId: string;
  /** The side that put the current state on the table */
  changedBy: TradeSide;
  fromConfirmed: boolean;
  toConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}
