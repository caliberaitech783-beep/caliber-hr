import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createFlow, memoryStore, parseCallback, buttons, requestKey, STEPS} from './trip-batch-flow.mjs';
import {createTripBatchBot, parseApproverText, readApprovers, registerTripBatchWebhook} from './trip-batch-bot.mjs';

/* ---------- The rules (trip-batch-flow.mjs) ---------- */
// Telegram IDs: Site HR 1, Office HR 2, RHR 3, Directors 41 / 42 / 43. A person's chat with the bot has the same ID.
const sasti = () => ({site: 'Sasti', code: 'WCL-SASTI', approvers: {
  siteHr: [{name: 'Deepak Noriya', telegramId: 1}], officeHr: [{name: 'Sachin Tumdam', telegramId: 2}], rhr: [{name: 'Vinod Pinjarkar', telegramId: 3}],
  director: [{name: 'Manish Chadda', telegramId: 41}, {name: 'Mohit Chadda', telegramId: 42}, {name: 'Rahul Chadda', telegramId: 43}]}});
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e', KEY = requestKey(ID, 1);
const batch = {batchId: ID, revision: 1, name: 'CMLL/SASTI OC/27TH -NOV-26/S1/B01', site: 'Sasti OC', siteCode: 'WCL-SASTI', date: '2026-11-27', shift: 'Shift I',
  vlb: 78, elb: 16, lmv: 6, employees: 96, equipment: 41, trips: 1312, closedBy: 'Suresh Patil', closedAt: '27-11-2026 14:35'};

function setup({blocked = [], sites = [sasti()]} = {}) {
  const sent = [], edited = [], answers = [], store = memoryStore();
  let id = 10;
  const api = {
    sendMessage: async (chat, text, markup) => { if (blocked.includes(Number(chat))) throw new Error('Forbidden: bot was blocked'); sent.push({chat: Number(chat), text, markup, id: ++id}); return id; },
    editMessage: async (chat, message, text) => { edited.push({chat: Number(chat), message, text}); },
    answer: async (cb, text, alert) => { answers.push({text, alert}); }
  };
  const config = {sites}, flow = createFlow({config, api, store, now: () => '2026-11-27T09:11:00.000Z'});
  /** `from` taps a button of the newest request message (or of `message`), in their own chat. */
  const tap = (from, action = 'a', message = sent.findLast(m => m.markup)) => flow.callback({id: 'cb', from: {id: from},
    data: message.markup.inline_keyboard[0][action === 'a' ? 0 : 1].callback_data, message: {chat: {id: from}}});
  return {flow, store, sent, edited, answers, tap, config, to: chat => sent.filter(m => m.chat === chat)};
}

test('a closed batch is one personal request, to the Site HR only', async () => {
  const t = setup();
  assert.deepEqual(await t.flow.batchClosed(batch), {outcome: 'sent', detail: 'With Site HR of Sasti.'});
  assert.deepEqual(t.sent.map(m => m.chat), [1]);
  const text = t.sent[0].text;
  assert.match(text, /Batch: CMLL\/SASTI OC\/27TH -NOV-26\/S1\/B01/);
  assert.match(text, /Date: 27-11-2026 · Shift I/);
  assert.match(text, /Trip cards: 100 \(VLB 78 · ELB 16 · LMV 6\)/);
  assert.match(text, /Total trips: 1,312/);
  assert.match(text, /⏳ 1\. Site HR – Deepak Noriya · waiting/);
  assert.match(text, /○ 4\. Director – Manish Chadda \/ Mohit Chadda \/ Rahul Chadda/);
  assert.match(text, /Your approval is needed as Site HR\./);
  assert.deepEqual(t.sent[0].markup.inline_keyboard[0].map(b => b.text), ['✅ Approve Request', '❌ Decline Request']);
  // Pulse-II sending the same closing again changes nothing.
  await t.flow.batchClosed(batch);
  assert.equal(t.sent.length, 1);
});

test('each step is told only after the step before it approved, and the closing notice goes to everyone', async () => {
  const t = setup();
  await t.flow.batchClosed(batch);
  await t.tap(1);
  assert.deepEqual(t.sent.map(m => m.chat), [1, 2]);
  assert.match(t.edited.at(-1).text, /APPROVED BY SITE HR/);
  assert.doesNotMatch(t.edited.at(-1).text, /Your approval is needed/);
  await t.tap(2);
  assert.deepEqual(t.sent.map(m => m.chat), [1, 2, 3]);
  await t.tap(3);
  // All three Directors get it; any one decides.
  assert.deepEqual(t.sent.slice(3).map(m => m.chat), [41, 42, 43]);
  await t.tap(42);
  const done = await t.store.get(KEY);
  assert.equal(done.status, 'APPROVED');
  assert.deepEqual(done.decisions.map(d => d.name), ['Deepak Noriya', 'Sachin Tumdam', 'Vinod Pinjarkar', 'Mohit Chadda']);
  assert.deepEqual(t.sent.slice(6).map(m => m.chat).sort((a, b) => a - b), [1, 2, 3, 41, 42, 43]);
  assert.match(t.sent.at(-1).text, /✅ BATCH APPROVED\nFinal approval by Director Mohit Chadda/);
  assert.equal(t.sent.at(-1).markup, null);
  // The other Directors' buttons are gone, and a late tap changes nothing.
  assert.equal(t.edited.filter(e => /BATCH APPROVED/.test(e.text)).length, 3);
  await t.tap(41, 'd', t.sent[3]);
  assert.match(t.answers.at(-1).text, /Already approved by Mohit Chadda/);
  assert.equal((await t.store.get(KEY)).status, 'APPROVED');
});

test('only the person whose turn it is can decide, once', async () => {
  const t = setup();
  await t.flow.batchClosed(batch);
  await t.flow.callback({id: 'x', from: {id: 2}, data: t.sent[0].markup.inline_keyboard[0][0].callback_data, message: {chat: {id: 1}}});
  assert.match(t.answers.at(-1).text, /Only Site HR Deepak Noriya can approve or decline now\./);
  assert.equal((await t.store.get(KEY)).step, 0);
  // The right person, but the buttons were forwarded into another chat.
  await t.flow.callback({id: 'x', from: {id: 1}, data: t.sent[0].markup.inline_keyboard[0][0].callback_data, message: {chat: {id: 777}}});
  assert.match(t.answers.at(-1).text, /not sent to this chat/);
  await t.tap(1);
  await t.tap(1, 'a', t.sent[0]);
  assert.match(t.answers.at(-1).text, /already decided\. It is now with Office HR/);
  assert.equal((await t.store.get(KEY)).decisions.length, 1);
});

test('two taps at the same moment: only one counts', async () => {
  const t = setup();
  await t.flow.batchClosed(batch); await t.tap(1); await t.tap(2); await t.tap(3);
  const [first] = t.sent.slice(3);
  await Promise.all([t.tap(41, 'a', first), t.tap(42, 'd', first)]);
  const done = await t.store.get(KEY);
  assert.equal(done.decisions.length, 4);
  assert.equal(t.answers.filter(a => /Someone decided this just now/.test(a.text)).length, 1);
});

test('a decline stops the chain and tells the people who had approved', async () => {
  const t = setup();
  await t.flow.batchClosed(batch);
  await t.tap(1);
  await t.tap(2, 'd');
  const declined = await t.store.get(KEY);
  assert.equal(declined.status, 'DECLINED');
  assert.deepEqual(t.sent.map(m => m.chat), [1, 2, 1]);
  assert.match(t.sent.at(-1).text, /❌ BATCH DECLINED\nby Sachin Tumdam \(Office HR\)/);
  assert.match(t.sent.at(-1).text, /Not sent to RHR, Director\./);
  assert.match(t.edited.at(-1).text, /○ 3\. RHR – Vinod Pinjarkar · not sent/);
});

test('the next step not linked yet: the request stays where it is and the approver is told', async () => {
  const site = sasti(); site.approvers.officeHr[0].telegramId = null;
  const t = setup({sites: [site]});
  await t.flow.batchClosed(batch);
  await t.tap(1);
  assert.match(t.answers.at(-1).text, /Office HR of Sasti is not linked on Telegram yet/);
  assert.equal((await t.store.get(KEY)).step, 0);
  site.approvers.officeHr[0].telegramId = 2;
  await t.tap(1, 'a', t.sent[0]);
  assert.equal((await t.store.get(KEY)).step, 1);
  // Linked but the bot was blocked: also stays.
  const blocked = setup({blocked: [2]});
  await blocked.flow.batchClosed(batch);
  await blocked.tap(1);
  assert.match(blocked.answers.at(-1).text, /Office HR of Sasti could not be reached/);
  const kept = await blocked.store.get(KEY);
  assert.deepEqual([kept.step, kept.decisions.length, kept.messages.length], [0, 0, 1]);
});

test('a batch closed before the Site HR linked reaches them when they link', async () => {
  const site = sasti(); site.approvers.siteHr[0].telegramId = null;
  const t = setup({sites: [site]});
  const answer = await t.flow.batchClosed(batch);
  assert.equal(answer.outcome, 'waiting');
  assert.equal(t.sent.length, 0);
  site.approvers.siteHr[0].telegramId = 1;
  assert.equal(await t.flow.linked(1), 1);
  assert.deepEqual(t.sent.map(m => m.chat), [1]);
  assert.equal(await t.flow.linked(1), 0);
  await t.tap(1);
  assert.equal((await t.store.get(KEY)).step, 1);
});

test('a site that is not switched on, or has a step with nobody, is skipped', async () => {
  const t = setup();
  assert.equal((await t.flow.batchClosed({...batch, siteCode: 'WCL-MAJRI', site: 'Majri OC'})).outcome, 'skipped');
  const site = sasti(); site.approvers.rhr = [];
  const none = setup({sites: [site]});
  assert.deepEqual(await none.flow.batchClosed(batch), {outcome: 'skipped', detail: 'Sasti has nobody set for RHR.'});
  assert.equal(none.sent.length, 0);
  await assert.rejects(t.flow.batchClosed({...batch, batchId: 'x'}), /no usable id/);
  await assert.rejects(t.flow.batchClosed({...batch, date: '27-11-2026'}), /YYYY-MM-DD/);
});

test('a reopened batch withdraws its request; closing it again raises a new one', async () => {
  const t = setup();
  await t.flow.batchClosed(batch);
  await t.tap(1);
  assert.deepEqual(await t.flow.batchReopened(batch), {outcome: 'sent', detail: 'The request was withdrawn.'});
  assert.equal((await t.store.get(KEY)).status, 'CANCELLED');
  assert.match(t.edited.at(-1).text, /BATCH REOPENED IN PULSE-II\nThis request is withdrawn/);
  assert.equal(t.sent.at(-1).chat, 1);   // the Site HR, who had approved, is told
  await t.tap(2, 'a', t.sent[1]);
  assert.match(t.answers.at(-1).text, /reopened in Pulse-II/);
  await t.flow.batchClosed({...batch, revision: 2});
  const again = await t.store.get(requestKey(ID, 2));
  assert.deepEqual([again.status, again.step], ['PENDING', 0]);
  assert.match(t.sent.at(-1).text, /Closed again after a reopening \(closing no\. 2\)/);
  // A reopening that never reached HR Pulse: the next closing withdraws the older request itself.
  await t.flow.batchClosed({...batch, revision: 3});
  assert.equal((await t.store.get(requestKey(ID, 2))).status, 'CANCELLED');
  // An approved batch that is reopened: everyone is told once.
  const done = setup();
  await done.flow.batchClosed(batch); await done.tap(1); await done.tap(2); await done.tap(3); await done.tap(41);
  const before = done.sent.length;
  await done.flow.batchReopened(batch); await done.flow.batchReopened(batch);
  assert.equal(done.sent.length, before + 6);
  assert.match(done.sent.at(-1).text, /REOPENED IN PULSE-II AFTER THIS APPROVAL/);
  assert.equal((await done.flow.batchReopened({...batch, revision: 9})).outcome, 'skipped');
});

test('a button names its request and step, and fits Telegram', () => {
  const data = buttons({key: KEY, step: 3}).inline_keyboard[0].map(b => b.callback_data);
  assert.ok(data.every(d => Buffer.byteLength(d) <= 64));
  assert.deepEqual(parseCallback(data[1]), {key: KEY, step: 3, action: 'decline'});
  assert.equal(parseCallback('tb:nothing:0:a'), null);
  assert.equal(STEPS.length, 4);
});

/* ---------- Database and Telegram (trip-batch-bot.mjs) ---------- */
const SYNC = 'k'.repeat(40), SECRET = 'hook-secret';
const LIST = {sites: [
  {site: 'Sasti', approvers: {siteHr: {name: 'Deepak Noriya', phone: '9000000001'}, officeHr: {name: 'Sachin Tumdam', phone: '9000000002'}, rhr: {name: 'Vinod Pinjarkar', phone: '+91 90000 00003'},
    director: [{name: 'Manish Chadda', phone: '9000000041'}, {name: 'Mohit Chadda', phone: '9000000042'}]}},
  {site: 'Jayant OB East', approvers: {siteHr: {name: 'Amit Kumar Singh', phone: '9000000005'}}},
  {site: 'Nowhere', approvers: {}}
]};

function database() {
  const requests = new Map(), links = new Map(), updates = new Set(), events = new Map(), seen = [];
  const row = r => ({key: r.key, status: r.status, version: r.version, data: structuredClone(r.data)});
  const query = async (sql, p = []) => {
    seen.push(sql);
    if (sql.startsWith('CREATE TABLE')) return {rows: []};
    if (sql.startsWith('SELECT key,status,version,data FROM hr_trip_batch_requests WHERE key=')) return {rows: requests.has(p[0]) ? [row(requests.get(p[0]))] : []};
    if (sql.startsWith('SELECT key,status,version,data FROM hr_trip_batch_requests WHERE status=')) return {rows: [...requests.values()].filter(r => r.status === 'PENDING').map(row)};
    if (sql.startsWith('INSERT INTO hr_trip_batch_requests')) { if (requests.has(p[0])) return {rows: []}; requests.set(p[0], {key: p[0], status: p[3], version: 1, data: JSON.parse(p[4])}); return {rows: [{key: p[0]}]}; }
    if (sql.startsWith('UPDATE hr_trip_batch_requests')) { const r = requests.get(p[0]); if (!r || r.version !== p[1]) return {rows: []}; Object.assign(r, {status: p[2], data: JSON.parse(p[3]), version: r.version + 1}); return {rows: [row(r)]}; }
    if (sql.startsWith('SELECT phone,telegram_id FROM hr_trip_batch_links')) return {rows: [...links].map(([phone, telegram_id]) => ({phone, telegram_id}))};
    if (sql.startsWith('INSERT INTO hr_trip_batch_links')) { links.set(p[0], p[1]); return {rows: []}; }
    if (sql.startsWith('INSERT INTO hr_trip_batch_updates')) { if (updates.has(p[0])) return {rows: []}; updates.add(p[0]); return {rows: [{id: p[0]}]}; }
    if (sql.startsWith('SELECT outcome,detail FROM hr_trip_batch_events')) return {rows: events.has(p[0]) ? [events.get(p[0])] : []};
    if (sql.startsWith('INSERT INTO hr_trip_batch_events')) { events.set(p[0], {outcome: p[2], detail: p[3]}); return {rows: []}; }
    throw new Error('Unexpected query: ' + sql.slice(0, 80));
  };
  return {pool: {query}, requests, links, events, seen};
}
function bot(options = {}) {
  const db = database(), calls = [];
  let messageId = 100;
  const request = async (url, init) => {
    const method = String(url).split('/').pop(), body = JSON.parse(init.body);
    calls.push({method, ...body, url: String(url)});
    return {json: async () => ({ok: true, result: {message_id: ++messageId}})};
  };
  const service = createTripBatchBot(db.pool, {syncKey: SYNC, token: 'TOKEN', secret: SECRET, approverList: JSON.stringify(LIST), request, logger: {}, ...options});
  let update = 0;
  const hook = body => service.tripBatchWebhook(SECRET, {update_id: ++update, ...body});
  const share = (id, phone) => hook({message: {chat: {id, type: 'private'}, from: {id}, contact: {user_id: id, phone_number: phone}}});
  return {...db, calls, service, hook, share, sends: () => calls.filter(c => c.method === 'sendMessage')};
}
const closed = {eventId: ID + ':1:closed', kind: 'closed', ...batch, siteCode: undefined};

test('the approver list: sites as Pulse-II writes them, ten-digit numbers, Jayant is one site', () => {
  const list = readApprovers(JSON.stringify(LIST));
  assert.deepEqual(list.sites.map(s => [s.site, s.code]), [['Sasti', 'WCL-SASTI'], ['Jayant OB East', 'NCL-JAYANT']]);
  assert.equal(list.sites[0].approvers.rhr[0].phone, '9000000003');
  assert.equal(list.sites[0].approvers.director.length, 2);
  assert.deepEqual(list.sites[1].approvers.officeHr, []);
  assert.match(readApprovers('{not json').error, /could not be read/);
  assert.deepEqual(readApprovers(undefined).sites, []);
});

test('Pulse-II must sign with its key, and nothing is sent before the bot is set up', async () => {
  const t = bot();
  await assert.rejects(t.service.misTripBatch('wrong', closed), {status: 401});
  await assert.rejects(createTripBatchBot(t.pool, {syncKey: '', token: 'T', secret: 'S'}).misTripBatch(SYNC, closed), {status: 503});
  await assert.rejects(t.service.misTripBatch(SYNC, {...closed, kind: 'other'}), /"closed" or "reopened"/);
  const off = bot({token: ''});
  assert.equal((await off.service.misTripBatch(SYNC, closed)).outcome, 'skipped');
  assert.equal(off.calls.length, 0);
  assert.equal(off.seen.length, 0);
  assert.deepEqual(t.service.tripBatchSetup().sites, [{site: 'Sasti', missing: []}, {site: 'Jayant OB East', missing: ['Office HR', 'RHR', 'Director']}]);
});

test('linking is by sharing your own number; a waiting batch then goes through all four steps', async () => {
  const t = bot();
  // Closed before anyone linked: kept, and Pulse-II is told it is waiting.
  const first = await t.service.misTripBatch(SYNC, closed);
  assert.deepEqual([first.outcome, first.again], ['waiting', false]);
  assert.equal(t.sends().length, 0);
  // A stranger, another person's contact, and typing the number do not link.
  await t.share(900, '9111111111');
  assert.match(t.sends().at(-1).text, /ends in 1111\. It is not in the list of approvers/);
  await t.hook({message: {chat: {id: 1, type: 'private'}, from: {id: 1}, contact: {user_id: 2, phone_number: '9000000001'}}});
  assert.match(t.sends().at(-1).text, /share your own number/);
  await t.hook({message: {chat: {id: 1, type: 'private'}, from: {id: 1}, text: '9000000001'}});
  assert.match(t.sends().at(-1).text, /Typing is not enough/);
  assert.equal(t.links.size, 0);
  await t.hook({message: {chat: {id: 1, type: 'private'}, from: {id: 1}, text: '/start'}});
  assert.ok(t.sends().at(-1).reply_markup.keyboard[0][0].request_contact);
  // The Site HR links: told who they are, and the waiting request arrives with its buttons.
  await t.share(1, '+919000000001');
  const mine = t.sends().filter(c => String(c.chat_id) === '1').slice(-2);
  assert.match(mine[0].text, /✅ Linked[\s\S]*• Site HR – Sasti/);
  assert.match(mine[1].text, /APPROVAL NEEDED/);
  await t.share(2, '9000000002'); await t.share(3, '9000000003'); await t.share(41, '9000000041'); await t.share(42, '9000000042');
  const tap = (from, message) => t.hook({callback_query: {id: 'cb' + from, from: {id: from}, data: message.reply_markup.inline_keyboard[0][0].callback_data, message: {chat: {id: from}}}});
  const requestTo = id => t.sends().findLast(c => c.chat_id === String(id) && c.reply_markup?.inline_keyboard);
  await tap(1, mine[1]);
  await tap(2, requestTo(2));
  await tap(3, requestTo(3));
  await tap(42, requestTo(42));
  const saved = t.requests.get(KEY);
  assert.equal(saved.status, 'APPROVED');
  assert.deepEqual(saved.data.decisions.map(d => d.name), ['Deepak Noriya', 'Sachin Tumdam', 'Vinod Pinjarkar', 'Mohit Chadda']);
  assert.ok(t.calls.some(c => c.method === 'editMessageText' && c.reply_markup.inline_keyboard.length === 0));
  // Pulse-II repeating the event gets the first answer once it was delivered; Telegram repeating an update is ignored.
  const again = await t.service.misTripBatch(SYNC, closed);
  assert.equal(again.again, true);
  const before = t.calls.length;
  assert.deepEqual(await t.service.tripBatchWebhook(SECRET, {update_id: 1, message: {chat: {id: 900, type: 'private'}, from: {id: 900}, text: '/start'}}), {ok: true});
  assert.equal(t.calls.length, before);
  // Nothing sent to Telegram carries the token anywhere but the address, and a group chat is ignored.
  assert.ok(t.calls.every(c => !JSON.stringify({...c, url: ''}).includes('TOKEN')));
  await t.hook({message: {chat: {id: -5, type: 'group'}, from: {id: 1}, text: '/start'}});
  assert.equal(t.calls.length, before);
});

test('the webhook needs Telegram\'s secret, and a failed tap is answered instead of repeated', async () => {
  const t = bot();
  await assert.rejects(t.service.tripBatchWebhook('nope', {update_id: 1}), {status: 403});
  await assert.rejects(t.service.tripBatchWebhook(undefined, {update_id: 1}), {status: 403});
  await assert.rejects(bot({secret: ''}).service.tripBatchWebhook('', {update_id: 1}), {status: 403});
  const broken = bot();
  const query = broken.pool.query;
  broken.pool.query = async (sql, p) => { if (sql.startsWith('SELECT phone')) throw new Error('database away'); return query(sql, p); };
  assert.deepEqual(await broken.hook({callback_query: {id: 'cb', from: {id: 1}, data: `tb:${KEY}:0:a`, message: {chat: {id: 1}}}}), {ok: true});
  assert.match(broken.calls.at(-1).text, /Please tap again/);
});

test('the webhook is registered at start-up only when the bot is set up; the routes and the deploy checks are wired', async () => {
  const keep = {...process.env};
  try {
    delete process.env.TELEGRAM_TRIP_BATCH_BOT_TOKEN; delete process.env.TELEGRAM_TRIP_BATCH_WEBHOOK_SECRET;
    assert.deepEqual(await registerTripBatchWebhook(async () => { throw new Error('must not call'); }, {}), {skipped: true});
    process.env.TELEGRAM_TRIP_BATCH_BOT_TOKEN = 'T'; process.env.TELEGRAM_TRIP_BATCH_WEBHOOK_SECRET = 'S'; process.env.API_PUBLIC_URL = 'https://hr.example';
    let sent;
    await registerTripBatchWebhook(async (url, init) => { sent = {url, body: JSON.parse(init.body)}; return {json: async () => ({ok: true})}; }, {});
    assert.equal(sent.url, 'https://api.telegram.org/botT/setWebhook');
    assert.deepEqual(sent.body, {url: 'https://hr.example/api/telegram/trip-batch-webhook', secret_token: 'S', allowed_updates: ['message', 'callback_query']});
  } finally { for (const key of Object.keys(process.env)) if (!(key in keep)) delete process.env[key]; Object.assign(process.env, keep); }
  const read = name => readFile(new URL(name, import.meta.url), 'utf8');
  const app = await read('./app.mjs');
  assert.match(app, /path==='\/api\/telegram\/trip-batch-webhook'&&req\.method==='POST'/);
  assert.match(app, /path==='\/api\/integrations\/mis\/trip-batch'/);
  assert.match(await read('./service.mjs'), /\.\.\.createTripBatchBot\(pool\)/);
  assert.match(await read('./index.mjs'), /void registerTripBatchWebhook\(\);/);
  assert.match(await read('../../.github/workflows/main_hr-api-cmll-783.yml'), /trip-batch-bot\.test\.mjs/);
});

// 30 Nov 2026: the list saved in Azure was right, yet every approver was told "not in the list". The setting can reach
// the program with its double quotes taken away, so it is read with or without them; and a list that cannot be read
// is said as such, so nobody is sent to check their own number.
test('the approver list is read with its quotes, without them, escaped, or as base64', () => {
  const Q = String.fromCharCode(34), B = String.fromCharCode(92), text = JSON.stringify(LIST), want = readApprovers(text);
  assert.equal(want.sites.length, 2);
  for (const form of [text.split(Q).join(''), text.split(Q).join(B + Q), text.split(Q).join(String.fromCharCode(39)), Buffer.from(text).toString('base64'), JSON.stringify(LIST, null, 2)])
    assert.deepEqual(readApprovers(form), want);
  assert.deepEqual(parseApproverText('{sites:[{site:Sasti,approvers:{director:[{name:Manish Chadda,phone:9000000041}]}}]}'),
    {sites: [{site: 'Sasti', approvers: {director: [{name: 'Manish Chadda', phone: '9000000041'}]}}]});
  for (const broken of ['9865656856hdbfhskf', text.slice(0, 200), text.split(Q).join('').slice(0, 150), '{sites:[', 'null'])
    assert.match(readApprovers(broken).error, /could not be read/, broken.slice(0, 20));
  assert.deepEqual(parseApproverText(''), {});
});

test('health says whether the list was read, in counts only; a list that cannot be read is not blamed on the person', async () => {
  const Q = String.fromCharCode(34), text = JSON.stringify(LIST);
  assert.deepEqual(bot().service.tripBatchHealth(), {bot: true, list: 'json', sites: 2, sitesComplete: 1, people: 6});
  assert.deepEqual(bot({approverList: text.split(Q).join('')}).service.tripBatchHealth(), {bot: true, list: 'repaired', sites: 2, sitesComplete: 1, people: 6});
  assert.deepEqual(bot({approverList: '9865656856hdbfhskf', token: ''}).service.tripBatchHealth(), {bot: false, list: 'unreadable', sites: 0, sitesComplete: 0, people: 0});
  assert.equal(bot({approverList: ''}).service.tripBatchHealth().list, 'empty');
  assert.ok(!JSON.stringify(bot().service.tripBatchHealth()).match(/Noriya|9000000001|TOKEN/));
  const none = bot({approverList: '9865656856hdbfhskf'});
  await none.share(1, '9000000001');
  assert.ok(none.sends().at(-1).text.includes('list of approvers is not set up yet. Your number was not checked'));
  assert.equal(none.links.size, 0);
  const quoteless = bot({approverList: text.split(Q).join('')});
  await quoteless.share(1, '9000000001');
  assert.match(quoteless.sends().find(m => /Linked/.test(m.text)).text, /Site HR – Sasti/);
  assert.ok((await readFile(new URL('./app.mjs', import.meta.url), 'utf8')).includes('...(service?.tripBatchHealth?{tripBatch:service.tripBatchHealth()}:{})'));
});
