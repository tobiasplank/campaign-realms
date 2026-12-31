import { describe, expect, it } from 'vitest';
import { DOCUMENT_HANDS, DOCUMENT_INKS, DOCUMENT_WEARS } from '../../documents/document';
import type { OpenDocument } from '../../documents';
import type { OpenQuest } from '../../quests';
import { OBJECTIVE_STATES } from '../../quests/quest';
import { GOAL_STATES, PAPER_HANDS, PAPER_INKS, PAPER_LIMITS, PAPER_WEARS, parsePaperPiece, type PaperPiece } from '../paper';
import { agreedTo, documentSheet, mayShow, namesForAll, PAGE_ROOM, pagesIn, pieceOn, questIsOpen, questSheet, splitText, type KnownNames } from '../sheet';
import { clearTable, EMPTY_STAGE, isOnStage, parseStage, reworded, show, shownToday, turned } from '../stage';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-31T18:00:00.000Z');
const names: KnownNames = { world: new Map([[id(1), 'Oakford']]), characters: new Map([[id(2), 'Mira']]), quests: new Map(), srd: new Map([['srd:item:rope', 'Rope']]), unknown: 'Unknown' };

const quest = (change: Record<string, unknown> = {}, row: Record<string, unknown> = {}): OpenQuest =>
  ({
    id: id(20),
    visibility: 'party',
    payload: { v: 1, title: 'The mill', summary: 'Look after it.', text: `Go to @[world:${id(1)}] with @[character:${id(2)}].`, status: 'open', origin: { worldId: null, text: '' }, objectives: [{ id: id(30), text: `Ask @[world:${id(9)}]`, state: 'open' }], ...change },
    stored: { origin: { worldId: null, text: 'A stranger' }, involved: [] },
    secret: { payload: { notes: 'The miller did it', objectives: [{ id: id(31), text: 'Find the hidden cellar', state: 'open' }], links: { originId: id(9) } } },
    fragments: [{ id: id(40), payload: { audience: 'gm', text: 'the miller lies' } }],
    ...row,
  }) as unknown as OpenQuest;

const document = (inside: Record<string, unknown> = {}, seal: unknown = null): OpenDocument =>
  ({
    id: id(50),
    payload: { v: 1, kind: 'letter', cover: 'For Mira', textId: id(51), seal: 'red' },
    record: { visibility: 'gm' },
    seal,
    secret: { payload: { notes: 'Written under duress', folder: 'Oakford' } },
    inside: { state: 'open', row: { payload: { v: 1, documentId: id(50), title: 'Dearest', pages: ['First', 'Second'], ...inside } }, fragments: [{ id: id(40), payload: { audience: 'gm', text: 'to the lighthouse' } }] },
  }) as unknown as OpenDocument;

const sheetOf = (value: OpenQuest) => questSheet(value, names, { category: 'Main quest', reward: '50 gp' });

describe('what everyone sees of a quest', () => {
  it('names what every member knows and nothing else', () => {
    const sheet = sheetOf(quest());
    expect(sheet.pages?.[0]).toMatchObject({ title: 'The mill', text: 'Look after it.\n\nGo to Oakford with Mira.', goals: [{ text: 'Ask Unknown', state: 'open' }], reward: '50 gp' });
  });

  it('holds no note, hidden objective, secret passage or hidden link', () => {
    const sheet = sheetOf(quest({ text: `Rest here @[veil:${id(40)}] tonight.`, origin: { worldId: id(9), text: '' }, veils: { [id(40)]: 'a smudge' } }));
    expect(sheet.pages?.[0]?.text).toContain('Rest here tonight.');
    const written = JSON.stringify(pieceOn(sheet, 0, NOW));
    for (const secret of ['miller', 'cellar', 'smudge', id(40), id(9), '@[']) expect(written).not.toContain(secret);
  });

  it('knows by name only places and quests that are open to all', () => {
    const nodes = [{ id: id(1), visibility: 'party', payload: { title: 'Oakford' } }, { id: id(9), visibility: 'gm', payload: { title: 'The lair' } }, { id: id(8), visibility: 'selected', payload: { title: 'The den' } }] as unknown as Parameters<typeof namesForAll>[0];
    const known = namesForAll(nodes, [quest(), quest({ title: 'Betrayal' }, { id: id(21), visibility: 'gm' })]);
    expect([...known.world.values()]).toEqual(['Oakford']);
    expect([...known.quests.values()]).toEqual(['The mill']);
    expect(questIsOpen(quest({}, { visibility: 'selected' }))).toBe(false);
  });

  it('puts many objectives on pages of their own', () => {
    const objectives = Array.from({ length: PAGE_ROOM.goals + 1 }, (_, n) => ({ id: id(60 + n), text: `Step ${n}`, state: 'done' }));
    const { pages } = sheetOf(quest({ objectives }));
    expect(pages?.map((page) => page.goals?.length ?? 0)).toEqual([0, PAGE_ROOM.goals, 1]);
    expect(pages?.map((page) => page.reward)).toEqual([undefined, undefined, '50 gp']);
  });

  it('makes only pieces its parser reads', () => {
    const objectives = Array.from({ length: 50 }, (_, n) => ({ id: id(60 + n), text: 'x'.repeat(200), state: 'open' }));
    const sheet = sheetOf(quest({ text: 'word '.repeat(4000), objectives }));
    for (let page = 0; page < pagesIn(sheet); page += 1) expect(parsePaperPiece(JSON.parse(JSON.stringify(pieceOn(sheet, page, NOW))))).toEqual(pieceOn(sheet, page, NOW));
  });
});

describe('what everyone sees of a document', () => {
  it('shows one page at a time', () => {
    const sheet = documentSheet(document({ sign: 'E.' }), names);
    expect(sheet && pagesIn(sheet)).toBe(2);
    const piece = sheet && pieceOn(sheet, 0, NOW);
    expect(piece).toMatchObject({ page: 0, count: 2, writing: { title: 'Dearest', text: 'First' } });
    expect(JSON.stringify(piece)).not.toContain('Second');
    expect(sheet && pieceOn(sheet, 7, NOW)).toMatchObject({ page: 1, writing: { text: 'Second', sign: 'E.' } });
  });

  it('leaves out notes and secret passages', () => {
    const written = JSON.stringify(documentSheet(document({ pages: [`Come @[veil:${id(40)}] now.`], puzzle: { plainFor: [id(2)] } }), names));
    expect(written).toContain('Come now.');
    for (const secret of ['lighthouse', 'duress', 'plainFor', id(2), id(40)]) expect(written).not.toContain(secret);
  });

  it('shows only the envelope while the seal is whole', () => {
    const sheet = documentSheet(document({}, { brokenAt: null }), names);
    const piece = sheet && pieceOn(sheet, 0, NOW);
    expect(piece).toMatchObject({ writing: null, cover: 'For Mira', count: 1 });
    expect(JSON.stringify(piece)).not.toMatch(/Dearest|First/);
    expect(parsePaperPiece(piece)).toEqual(piece);
    expect(documentSheet(document({}, { brokenAt: '2026-12-30T10:00:00Z' }), names)).toMatchObject({ outside: { broken: true } });
  });

  it('shows nothing of a document this browser cannot open', () => {
    expect(documentSheet({ ...document(), inside: { state: 'unreadable' } } as OpenDocument, names)).toBeNull();
  });
});

describe('asking before something is shown', () => {
  const sealed = documentSheet(document({}, { brokenAt: null }), names)!;
  const broken = documentSheet(document({}, { brokenAt: '2026-12-31T10:00:00Z' }), names)!;

  it('shows what is open to all, and the rest only after a yes to exactly that', () => {
    expect(mayShow({ open: true, sheet: broken }, null)).toBe(true);
    expect(mayShow({ open: false, sheet: broken }, null)).toBe(false);
    expect(mayShow({ open: false, sheet: broken }, agreedTo(broken))).toBe(true);
    expect(mayShow({ open: false, sheet: sealed }, agreedTo(sealed))).toBe(true);
  });

  it('asks again when the seal was broken after a yes to the envelope', () => {
    expect(mayShow({ open: false, sheet: broken }, agreedTo(sealed))).toBe(false);
  });
});

describe('cutting a text into pages', () => {
  it('loses no word and keeps to the room', () => {
    const text = Array.from({ length: 400 }, (_, n) => `word${n}${n % 9 === 0 ? '.' : ''}`).join(' ');
    const pages = splitText(`${text}\n${text}`, 300, 500);
    expect(pages.join(' ').split(/\s+/)).toEqual(`${text} ${text}`.split(' '));
    expect(pages.every((page, at) => page.length <= (at === 0 ? 300 : 500))).toBe(true);
  });

  it('starts a long paragraph below a short one, and a whole one on a new page', () => {
    const long = 'One more sentence. '.repeat(20).trim();
    expect(splitText(`Short.\n\n${long}`, 100, 100)[0]).toBe('Short.\n\nOne more sentence. One more sentence. One more sentence. One more sentence.');
    expect(splitText(`${'a'.repeat(60)}\n${'b'.repeat(60)}`, 100, 100)).toEqual(['a'.repeat(60), 'b'.repeat(60)]);
  });

  it('cuts words without a gap, but no character', () => {
    const pages = splitText('\u{1D4D0}'.repeat(101), 51, 51);
    expect(pages.join('')).toBe('\u{1D4D0}'.repeat(101));
    expect(pages.every((page) => page.length % 2 === 0)).toBe(true);
    expect(splitText('', 10, 10)).toEqual(['']);
  });
});

describe('a paper on the table', () => {
  const piece = (page = 0): PaperPiece => ({ type: 'paper', id: id(50), at: NOW.toISOString(), source: 'document', paper: 'letter', page, count: 3, writing: { title: 'Dearest', text: 'First' } });

  it('knows the same looks as documents and quests', () => {
    expect([PAPER_WEARS, PAPER_HANDS, PAPER_INKS, GOAL_STATES]).toEqual([DOCUMENT_WEARS, DOCUMENT_HANDS, DOCUMENT_INKS, OBJECTIVE_STATES]);
  });

  it('refuses everything unexpected', () => {
    const { writing } = piece();
    const wrong: Record<string, unknown>[] = [
      { note: 'x' }, { id: 'x' }, { at: 'today' }, { source: 'map' }, { paper: 'leaf' }, { page: 3 }, { page: -1 }, { page: 0.5 }, { count: PAPER_LIMITS.pages + 1 }, { wear: 'x' }, { seal: 'x' }, { broken: false }, { cover: 'For Mira' }, { writing: undefined }, { writing: null },
      ...[{ extra: 1 }, { title: '' }, { text: 'x'.repeat(PAPER_LIMITS.text + 1) }, { hand: 'x' }, { puzzle: false }, { goals: [] }, { goals: [{ text: 'x', state: 'hidden' }] }, { goals: [{ id: id(1), text: 'x', state: 'open' }] }, { lines: [{ text: 'x' }] }, { signatures: [{ name: 'x', role: 'x', id: 1 }] }, { image: { path: '../a', key: `${'A'.repeat(43)}=`, ink: true } }].map((change) => ({ writing: { ...writing, ...change } })),
    ];
    expect(parsePaperPiece(piece())).toEqual(piece());
    for (const change of wrong) expect(parsePaperPiece({ ...piece(), ...change }), JSON.stringify(change)).toBeNull();
  });

  it('is gone as soon as it is taken off', () => {
    const stage = show(EMPTY_STAGE, piece(), id(900), NOW);
    expect(parseStage({ ...stage })).toEqual(stage);
    expect(parseStage({ ...stage, today: [piece()] })).toBeNull();
    expect(shownToday(stage, id(900), NOW)).toEqual([]);
    expect(isOnStage(clearTable(stage), id(50))).toBe(false);
  });

  it('turns only the paper that lies there', () => {
    const stage = show(EMPTY_STAGE, piece(), null, NOW);
    expect(turned(stage, piece(1)).shown).toMatchObject({ page: 1 });
    expect(turned(stage, piece())).toBe(stage);
    expect(turned(stage, { ...piece(1), id: id(51) })).toBe(stage);
    expect(turned(EMPTY_STAGE, piece(1))).toBe(EMPTY_STAGE);
    expect(reworded(stage, id(50), 'x')).toBe(stage);
  });
});
