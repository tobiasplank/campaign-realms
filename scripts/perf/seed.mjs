/**
 * Test campaigns for measuring (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P1): accounts of their own (`perf-*@example.test`), one small campaign
 * and one large one with 5 players and 6 characters, 200 wiki articles, 100 quests, 3,000 log
 * entries, 2,000 ledger entries, characters of level 1, 5, 10 and 20 and a
 * running fight with 25 combatants and 1,500 events. Everything a member
 * would write goes through the application's own functions; only log rows,
 * chat and the events of the long fight are sealed here and inserted by SQL,
 * since their rate limits would take hours. Other accounts and campaigns stay
 * untouched. Texts are invented, rules content is SRD ([LEGAL-1]).
 *
 * Two limits of a real campaign get in the way and are named in the report:
 * 2,000 ledger entries need more than the storage of a campaign, so the
 * script sets the counted usage of its own large campaign back, and a campaign
 * has six seats with the Dungeon Master's own, so five players bring the six
 * characters the plan asks for.
 *
 * Run: node scripts/perf/seed.mjs (see common.mjs for the environment, plus
 * PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY of the local stack).
 */
/* global structuredClone */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMembers, installRuntime, openApp, readRules } from './app.mjs';
import { BASE, DM, literal, loopback, mailOf, need, PLAYERS, readState, ROOT, seeded, sql, writeState } from './common.mjs';
import { fightEvents } from './fight.mjs';

const SUPABASE = loopback('PUBLIC_SUPABASE_URL', need('PUBLIC_SUPABASE_URL'));
const SERVICE_KEY = need('SUPABASE_SERVICE_ROLE_KEY');
const PASSWORD = need('PERF_PASSWORD');
const VAULT = need('PERF_VAULT');

const LARGE = { wiki: 200, quests: 100, logs: 3000, ledger: 2000, events: 1500, journal: 30, world: 40, chat: 150 };
const SMALL = { wiki: 10, quests: 5, logs: 0, ledger: 0, events: 60, journal: 3, world: 6, chat: 10 };
const LEVELS = [1, 5, 10, 10, 20, 20];

const log = (text) => console.log(`[perf] ${text}`);
const nativeFetch = globalThis.fetch.bind(globalThis);
const app = await openApp();
const runtime = installRuntime(app.version);
const random = seeded(20261223);
const pick = (list) => list[Math.floor(random() * list.length)];

const [identityLib, vaultLib, memory, keysLib, client, sharing, wiki, wikiEntry, quests, world, journal, parties, inventory, crypto, campaignCrypto, rulesContent, choices, validate, launchLib, encounterClient, encounterEvents, srdWizard] = await Promise.all(
  [
    'src/lib/crypto/identity.ts', 'src/lib/crypto/vaultActions.ts', 'src/lib/crypto/memoryStore.ts', 'src/lib/campaign/keys.ts', 'src/lib/characters/client.ts', 'src/lib/characters/sharing.ts', 'src/lib/wiki/store.ts', 'src/lib/wiki/entry.ts',
    'src/lib/quests/index.ts', 'src/lib/world/index.ts', 'src/lib/journal/store.ts', 'src/lib/campaign/parties.ts', 'src/lib/campaign/inventoryStore.ts', 'src/lib/crypto/campaignContent.ts', 'src/lib/crypto/campaignCrypto.ts',
    'src/lib/rules/srd521/content.ts', 'src/lib/rules/srd521/choices.ts', 'src/lib/rules/srd521/validate.ts', 'src/lib/encounters/launch.ts', 'src/lib/encounters/client.ts', 'src/lib/encounters/events.ts', 'src/lib/rules/srd521/advancement.ts',
  ].map(app.load),
);

// --- Accounts -------------------------------------------------------------

/** Creates the missing accounts with a registration code of their own, which is used up afterwards */
async function createAccounts(names) {
  const known = new Set(sql(`select email from auth.users where email in (${names.map((name) => literal(mailOf(name))).join(',')})`));
  const missing = names.filter((name) => !known.has(mailOf(name)));
  if (missing.length === 0) return;
  const [code] = sql(`insert into public.registration_invites (note, max_uses, expires_at) values ('perf seed', ${missing.length}, now() + interval '1 hour') returning code`);
  for (const name of missing) {
    const response = await nativeFetch(`${SUPABASE}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
      body: JSON.stringify({ email: mailOf(name), password: PASSWORD, email_confirm: true, user_metadata: { username: name, language: 'de', registration_code: code } }),
    });
    if (!response.ok) throw new Error(`Creating ${name} failed: ${response.status}`);
  }
  log(`${missing.length} accounts created`);
}

const { act, post, identities } = createMembers({ runtime, identityLib, vaultLib, memory, keysLib, password: PASSWORD, vault: VAULT });

// --- Characters -------------------------------------------------------------

const rules = readRules(rulesContent);
const premade = JSON.parse(readFileSync(join(ROOT, 'src/data/premade/characters.json'), 'utf8'));

/** Raises a premade build to a level and fills every open choice with allowed values */
function raise(base, level) {
  let best = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    let build = structuredClone(base);
    while (build.level < level) build = srdWizard.addClassLevel(build, build.class);
    for (let round = 0; round < 60; round++) {
      const resolved = choices.resolveBuild(build, rules);
      const taken = new Set([...resolved.picks].flatMap(([, values]) => values));
      const open = resolved.slots.find((slot) => slot.options && (resolved.picks.get(slot.id)?.length ?? 0) < slot.count && slot.options.length > 0);
      if (!open) break;
      const picks = [...(resolved.picks.get(open.id) ?? [])];
      const free = open.options.filter((value) => !picks.includes(value) && !(open.kind !== 'ability-increase' && taken.has(value)));
      const again = open.options.filter((value) => picks.filter((item) => item === value).length < choices.maxPicksOf(open, value));
      const pool = [...(free.length > 0 ? free : again)];
      while (picks.length < open.count && pool.length > 0) {
        const [value] = pool.splice(Math.floor(random() * pool.length), 1);
        picks.push(value);
      }
      if (picks.length === (resolved.picks.get(open.id)?.length ?? 0)) break;
      build = { ...build, choices: { ...build.choices, [open.id]: picks } };
    }
    build = choices.pruneChoices(build, rules);
    const issues = validate.validateCharacterBuild(build, rules).filter((issue) => issue.severity !== 'warning');
    if (!best || issues.length < best.issues.length) best = { build, issues };
    if (issues.length === 0) break;
  }
  if (best.issues.length > 0) log(`level ${level}: ${best.issues.length} open points (${[...new Set(best.issues.map((issue) => `${issue.code} ${issue.path}`))].slice(0, 5).join(', ')})`);
  return best;
}

async function createHero(owner, source, level, campaignId) {
  const identity = await act(owner);
  const { build, issues } = raise(source.build, level);
  const created = await client.createCharacter();
  const nameOf = (kind, ref) => rules.get(kind, ref)?.name.de ?? '';
  const card = { version: 1, name: `${source.name.de} ${level}`, portrait: null, classLabel: `${nameOf('class', build.class)} ${level}`, speciesLabel: nameOf('species', build.species), level, art: `species-${build.species.split(':').at(-1)}` };
  const story = { version: 1, fields: Object.fromEntries(['appearance', 'personality', 'ideals', 'bonds', 'flaws', 'backstory', 'secrets'].map((field) => [field, source.story[field]?.de ?? ''])) };
  const handles = {
    card: await client.saveSection(created.id, 'card', card, client.newSectionHandle(created.keyVersion), identity),
    sheet: await client.saveSection(created.id, 'sheet', { version: 1, build, notes: '' }, client.newSectionHandle(created.keyVersion), identity),
  };
  await client.saveSection(created.id, 'story', story, client.newSectionHandle(created.keyVersion), identity);
  if (issues.length === 0) await client.setCharacterStatus(created.id, 'complete');
  await client.assignSections(created.id, handles, await keysLib.ensureCampaignKeys(campaignId, identity));
  return { id: created.id, publicId: created.publicId, owner, name: card.name, level, class: build.class };
}

// --- Texts ------------------------------------------------------------------

const WORDS = 'alt Turm Fluss Wald Nebel Straße Markt Hafen Mühle Brücke Wächter Händlerin Schmied Lied Laterne Winter Ernte Karte Brief Siegel Pfad Hügel Tor Quelle Garten Asche Feuer Eiche Moor Glocke'.split(' ');
const sentence = () => {
  const words = Array.from({ length: 8 + Math.floor(random() * 10) }, () => pick(WORDS));
  return `${words.join(' ')}.`;
};
const paragraph = (count) => Array.from({ length: count }, sentence).join(' ');
const titleOf = (prefix, index) => `${prefix} ${pick(WORDS)} ${index + 1}`;

// --- Campaign ---------------------------------------------------------------

/** Removes what an interrupted run of this script left behind: only campaigns and characters of the measuring accounts */
function clearUnfinished(title) {
  const mine = (names) => `select id from auth.users where email in (${names.map((name) => literal(mailOf(name))).join(',')})`;
  sql(`delete from public.characters where owner_id in (${mine(PLAYERS)}) and campaign_id in (select id from public.campaigns where title = ${literal(title)} and owner_id in (${mine([DM])}));
       delete from public.campaigns where title = ${literal(title)} and owner_id in (${mine([DM])});`);
}

async function createCampaign(title, size, players, levels) {
  clearUnfinished(title);
  await act(DM);
  await post('/api/campaigns/create', {
    title,
    description: 'Testkampagne für Messungen (scripts/perf).',
    languages: ['de'],
    character_rules: { abilityMethods: ['standard-array', 'point-buy', 'manual'], maxStartingLevel: 20, homebrew: true, multiclass: false, advancement: 'milestone', playerAdvancement: 'none', freeTextItems: 'dm' },
  });
  const [row] = sql(`select id || '|' || public_id from public.campaigns where title = ${literal(title)} and owner_id = ${literal(identities.get(DM).userId)} order by created_at desc limit 1`);
  const [id, publicId] = row.split('|');
  await keysLib.ensureCampaignKeys(id, identities.get(DM));
  const { invite } = await post(`/api/campaigns/${id}/invites`, { role: 'player', expiresInDays: 1, maxUses: 10 });
  for (const name of players) {
    await act(name);
    await post('/api/invites/redeem', { code: invite.code });
  }
  // The Dungeon Master's browser hands the campaign key to everyone who joined
  await act(DM);
  await keysLib.ensureCampaignKeys(id, identities.get(DM));
  log(`campaign ${title} (${publicId}) with ${players.length} players`);

  const heroes = [];
  for (const [index, level] of levels.entries()) heroes.push(await createHero(players[index % players.length], premade[index % premade.length], level, id));
  log(`${heroes.length} characters: ${heroes.map((hero) => hero.level).join(', ')}`);

  const dm = await act(DM);
  const keys = await keysLib.ensureCampaignKeys(id, dm);
  for (const hero of heroes) {
    const record = await client.fetchCampaignCharacter(id, hero.publicId);
    const sheet = await sharing.openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
    if (!sheet.ok) throw new Error(`Sheet of ${hero.name}: ${sheet.reason}`);
    await sharing.approveCharacter(sharing.approvalTarget(record), sheet, dm);
  }
  const party = await parties.saveParty(id, { previous: null, locale: 'de', name: 'Die Laternenträger', description: paragraph(2) }, keys, dm);
  for (const hero of heroes) await parties.joinParty(id, party.id, hero.id);

  const nodes = [];
  for (let index = 0; index < size.world; index++) {
    const parentId = nodes.length > 0 && random() < 0.7 ? pick(nodes) : null;
    nodes.push(await world.saveWorldNode({ campaignId: id, title: titleOf('Ort', index), type: pick(['city', 'village', 'region', 'building', 'person', 'organization']), parentId, summary: paragraph(1), visibility: random() < 0.8 ? 'party' : 'gm' }, null, keys, dm));
  }

  const recipients = await wiki.fetchWikiRecipients(id, dm);
  const articles = [];
  for (let index = 0; index < size.wiki; index++) {
    const articleId = crypto.uuidV7();
    const link = articles.length > 0 ? [{ type: 'text', text: 'Siehe auch', marks: [{ type: 'wikiLink', attrs: { id: pick(articles) } }] }, { type: 'text', text: `. ${sentence()}` }] : [{ type: 'text', text: sentence() }];
    const content = [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: titleOf('Abschnitt', index) }] },
      ...Array.from({ length: 2 + Math.floor(random() * 4) }, () => ({ type: 'paragraph', content: [{ type: 'text', text: paragraph(3 + Math.floor(random() * 4)) }] })),
      { type: 'paragraph', content: link },
    ];
    const payload = { ...wikiEntry.newWikiPayload(crypto.uuidV7(), titleOf('Artikel', index)), type: pick(['person', 'city', 'organization', 'lore', 'history', 'item']), summary: sentence(), doc: { type: 'doc', content } };
    if (articles.length > 0 && random() < 0.6) payload.links = { relations: [], locatedIn: pick(articles) };
    if (payload.links.relations) delete payload.links.relations;
    await wiki.saveWikiEntry({ campaignId: id, payload, visibility: random() < 0.75 ? 'party' : 'gm', previous: null, id: articleId, reserved: new Set() }, recipients, keys, dm);
    articles.push(articleId);
  }
  log(`${articles.length} wiki articles`);

  for (let index = 0; index < size.quests; index++) {
    const status = pick(['draft', 'offered', 'active', 'active', 'completed', 'completed', 'failed']);
    const payload = {
      v: 1, title: titleOf('Auftrag', index), summary: sentence(), text: paragraph(6), status,
      origin: { worldId: pick(nodes), text: '' }, contractors: { parties: status === 'active' || status === 'completed' ? [party.id] : [], characters: [] }, involved: [],
      objectives: Array.from({ length: 3 }, () => ({ id: crypto.uuidV7(), text: sentence(), state: 'open' })), reward: { xp: 100, coins: { 'srd:gp': 50 }, items: [], text: '' }, deadline: null, category: random() < 0.4 ? 'main' : undefined,
    };
    if (payload.category === undefined) delete payload.category;
    await quests.saveQuest({ campaignId: id, id: crypto.uuidV7(), payload, visibility: 'party', notes: random() < 0.4 ? paragraph(2) : '', hiddenObjectives: [], previous: null }, recipients, keys, dm);
  }
  log(`${size.quests} quests`);

  for (let index = 0; index < size.journal; index++) {
    await journal.savePartyEntry(id, { v: 1, type: 'entry', title: titleOf('Tagebuch', index), text: paragraph(8), author: { kind: 'player' }, sessionId: null, inGameDate: '', assignedUserId: null, assignedCharacterId: null }, null, keys, dm);
  }

  // Ledger: one entry per character and distribution
  for (let written = 0; written < size.ledger; ) {
    const batch = heroes.slice(0, Math.min(heroes.length, size.ledger - written));
    if (written === 0 || written % 300 < batch.length) sql(`update public.storage_usage set text_bytes = 1000000 where subject_type = 'campaign' and subject_id = ${literal(id)}`);
    const held = written === 0 ? await inventory.fetchInventory(id, heroes.map((hero) => hero.id)) : createCampaign.held;
    createCampaign.held = held;
    const drafts = batch.map((hero) => ({ id: crypto.uuidV7(), characterId: hero.id, coins: { 'srd:gp': 1 + Math.floor(random() * 5) }, items: random() < 0.5 ? [{ ref: `srd:item:${pick(['torch', 'rope', 'potion-of-healing', 'dagger', 'arrows'])}`, quantity: 1 }] : [], reason: sentence().slice(0, 120) }));
    await inventory.recordInventoryChanges(id, keys, dm, held, drafts, crypto.uuidV7());
    written += batch.length;
  }
  if (size.ledger) log(`${size.ledger} ledger entries`);

  // Chat, sealed like the cockpit does it
  const campaignKey = keys.keys.campaign;
  const members = [dm.userId, ...players.map((name) => identities.get(name).userId)];
  const chat = [];
  for (let index = 0; index < size.chat; index++) {
    const { ciphertext, iv } = await campaignCrypto.encryptCampaignMessage(campaignKey.key, { v: 1, text: sentence() });
    // In turns, so nobody goes over the limit of 30 messages a minute
    chat.push(`(${[id, members[index % members.length], ciphertext, iv, 'chat', campaignKey.version].map(literal).join(',')}, now() - interval '${size.chat - index} minutes')`);
  }
  sql(`insert into public.campaign_messages (campaign_id, sender_id, encrypted_content, iv, message_type, key_version, created_at) values ${chat.join(',')}`);

  const fight = await createFight(id, keys, dm, heroes, size);
  const [logs] = sql(`select count(*) from public.campaign_logs where campaign_id = ${literal(id)}`);
  const missing = size.logs - Number(logs);
  if (missing > 0) {
    const kinds = [['inventory', 'inventory.used'], ['wiki', 'wiki.changed'], ['journal', 'journal.created'], ['quest', 'quest.accepted'], ['character', 'character.sheet_changed'], ['shop', 'shop.booked']];
    const rows = Array.from({ length: missing }, (_, index) => {
      const [category, event] = pick(kinds);
      return `(${[id, pick(members), category, pick(['info', 'info', 'info', 'warning']), event].map(literal).join(',')}, now() - interval '${Math.round(index * 30)} minutes')`;
    });
    sql(`insert into public.campaign_logs (campaign_id, actor_id, category, severity, event, created_at) values ${rows.join(',')}`);
  }
  sql(`update public.storage_usage set text_bytes = least(text_bytes, 3000000) where subject_type = 'campaign' and subject_id = ${literal(id)}`);
  return { id, publicId, title, heroes, party: party.id, fight, article: articles.at(-1) };
}

/** Starts the fight as the Dungeon Master's browser does, then adds the events of the rounds played */
async function createFight(id, keys, dm, heroes, size) {
  const large = size.events > 1000;
  const participants = [
    ...heroes.map((hero, index) => ({ key: `h${index}`, source: 'pc', ref: hero.id, count: 1, side: 'players' })),
    ...(large ? [['goblin-warrior', 8], ['wolf', 6], ['hobgoblin-warrior', 4], ['ogre', 1]] : [['goblin-warrior', 3]]).map(([ref, count]) => ({ key: ref, source: 'srd', ref, count, side: 'enemies', label: ref })),
  ];
  const launch = await launchLib.buildLaunch(participants, {
    names: new Map(heroes.map((hero) => [`pc:${hero.id}`, hero.name])), creatureStats: new Map(), partyMembers: new Map(), characters: new Set(heroes.map((hero) => hero.id)), surprised: new Set(), unknownName: 'Unbekannt', locale: 'de',
  });
  await encounterClient.launchEncounter(id, keys, [
    { scope: 'all', event: { t: 'start', title: large ? 'Überfall am Laternenpass' : 'Kleiner Überfall' } },
    ...encounterEvents.joinChunks(launch.combatants).map((combatants) => ({ scope: 'all', event: { t: 'join', combatants } })),
    ...encounterEvents.statsChunks(launch.stats).map((entries) => ({ scope: 'gm', event: { t: 'stats', entries } })),
    ...encounterEvents.initChunks(launch.initiatives).map((rolls) => ({ scope: 'all', event: { t: 'inits', rolls } })),
  ]);
  const [row] = sql(`select id || '|' || last_seq from public.campaign_encounters where campaign_id = ${literal(id)} and status = 'running'`);
  const [encounterId, last] = row.split('|');
  const owners = Object.fromEntries(heroes.map((hero) => [hero.id, identities.get(hero.owner).userId]));
  const events = fightEvents({ combatants: launch.combatants, owners, dm: dm.userId, first: Number(last) + 1, count: size.events - Number(last), random });
  const rows = [];
  for (const { seq, authorId, scope, event } of events) {
    const problem = encounterEvents.eventProblem(event, scope);
    if (problem) throw new Error(`Event ${seq} (${event.t}): ${problem}`);
    const key = scope === 'gm' ? keys.keys.dm : keys.keys.campaign;
    const { ciphertext, iv } = await campaignCrypto.encryptCampaignMessage(key.key, { v: encounterEvents.EVENT_VERSION, event });
    rows.push(`(${[encounterId, id, seq, authorId, scope, key.version, iv, ciphertext].map(literal).join(',')})`);
  }
  for (let index = 0; index < rows.length; index += 250) {
    sql(`insert into public.campaign_encounter_events (encounter_id, campaign_id, seq, author_id, scope, key_version, iv, ciphertext) values ${rows.slice(index, index + 250).join(',')}`);
  }
  sql(`update public.campaign_encounters set last_seq = ${size.events} where id = ${literal(encounterId)}`);
  log(`fight with ${launch.combatants.length} combatants and ${size.events} events`);
  return { id: encounterId, events: size.events, combatants: launch.combatants.length };
}

try {
  let state = {};
  try {
    state = readState();
  } catch {
    // First run
  }
  log(`server ${BASE}, version ${app.version}`);
  await createAccounts([DM, ...PLAYERS.slice(0, 5)]);
  if (!state.small) writeState((state = { ...state, small: await createCampaign('Messkampagne klein', SMALL, PLAYERS.slice(0, 2), [1, 1]) }));
  if (!state.large) writeState((state = { ...state, large: await createCampaign('Messkampagne groß', LARGE, PLAYERS.slice(0, 5), LEVELS) }));
  log('done');
} finally {
  await app.close();
}
