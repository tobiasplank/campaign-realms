import { describe, expect, it } from 'vitest';
import { ledgerLines, type LedgerSide } from '../ledgerLines';

const side = (holder: string, coins: LedgerSide['coins'], items: LedgerSide['items'] = []): LedgerSide => ({ holder, coins, items });
const rope = (quantity: number) => ({ name: 'Rope', quantity });

describe('what an entry of the log says', () => {
  it('names everyone who got the same in one sentence', () => {
    expect(ledgerLines([side('a', { gp: 5 }), side('b', { gp: 5 }), side('c', { gp: 6 })])).toEqual([
      { form: 'came', holders: ['a', 'b'], things: { coins: { gp: 5 }, items: [] } },
      { form: 'came', holders: ['c'], things: { coins: { gp: 6 }, items: [] } },
    ]);
  });

  it('puts both sides of a handover together, whichever comes first', () => {
    const moved = [{ form: 'moved', from: 'a', to: 'party:x', things: { coins: { gp: 5 }, items: [rope(1)] } }];
    expect(ledgerLines([side('a', { gp: -5 }, [rope(-1)]), side('party:x', { gp: 5 }, [rope(1)])])).toEqual(moved);
    expect(ledgerLines([side('party:x', { gp: 5 }, [rope(1)]), side('a', { gp: -5 }, [rope(-1)])])).toEqual(moved);
  });

  it('says what each side of a trade gives', () => {
    expect(ledgerLines([side('a', { gp: 12 }, [rope(-2)]), side('b', { gp: -12 }, [rope(2)])])).toEqual([
      { form: 'trade', first: 'a', second: 'b', given: { coins: {}, items: [rope(2)] }, received: { coins: { gp: 12 }, items: [] } },
    ]);
  });

  it('keeps sides apart that do not fit together', () => {
    expect(ledgerLines([side('a', { gp: -5 }), side('b', { gp: 6 })]).map(({ form }) => form)).toEqual(['went', 'came']);
  });

  it('shows what one holder gave for something else, and an empty table', () => {
    expect(ledgerLines([side('a', { gp: -5 }, [rope(1)])])).toEqual([{ form: 'swap', holder: 'a', given: { coins: { gp: 5 }, items: [] }, received: { coins: {}, items: [rope(1)] } }]);
    expect(ledgerLines([side('a', {}), side('b', {})])).toEqual([{ form: 'nothing', holders: ['a', 'b'] }]);
  });
});
