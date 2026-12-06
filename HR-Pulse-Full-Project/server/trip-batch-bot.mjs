/* Trip card batch approval bot (rules: trip-batch-flow.mjs). This file gives the rules a database and Telegram.

   - Pulse-II tells HR Pulse when a batch is closed or reopened: POST /api/integrations/mis/trip-batch, signed with
     Pulse-II's own key (MIS_SYNC_KEY in X-MIS-Sync-Key, as for a site move). An event is taken once (its id).
   - The bot is its own Telegram bot: TELEGRAM_TRIP_BATCH_BOT_TOKEN and TELEGRAM_TRIP_BATCH_WEBHOOK_SECRET. While
     either is not set, nothing is sent and Pulse-II is answered "skipped", so no old batches pile up.
   - Who approves for which site is the setting TRIP_BATCH_APPROVERS (JSON, below). A site that is not in it, or has a
     step with nobody, is not switched on: its batches are answered "skipped".
       {"sites":[{"site":"Sasti","approvers":{"siteHr":{"name":"…","phone":"…"},"officeHr":{…},"rhr":{…},
                  "director":[{"name":"…","phone":"…"},…]}}]}
     The site is matched as Pulse-II writes it ("Sasti OC", "Jayant OC", "Dudhichua East OC"); Jayant is one site.
   - A bot cannot message a mobile number. Each approver opens the bot, presses Start and shares their own number with
     the button; Telegram confirms the number is theirs (hr_trip_batch_links). A request raised before a person linked
     reaches them when they do.
   - No pooled connection is held while Telegram is called: every read and write is a single query. */
import {timingSafeEqual} from 'node:crypto';
import {keyMatches} from './attendance.mjs';
import {hrSiteCode} from './mis-site-move.mjs';
import {STEPS, approvers, createFlow, missingSteps} from './trip-batch-flow.mjs';

export const TRIP_BATCH_SCHEMA = `CREATE TABLE IF NOT EXISTS hr_trip_batch_requests (
 key text PRIMARY KEY, batch_id text NOT NULL, site_code text NOT NULL, status text NOT NULL, version integer NOT NULL DEFAULT 1,
 data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hr_trip_batch_requests_status ON hr_trip_batch_requests (status);
CREATE TABLE IF NOT EXISTS hr_trip_batch_links (phone text PRIMARY KEY, telegram_id text NOT NULL, linked_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS hr_trip_batch_updates (id bigint PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS hr_trip_batch_events (event_id text PRIMARY KEY, payload jsonb NOT NULL, outcome text NOT NULL,
 detail text NOT NULL DEFAULT '', received_at timestamptz NOT NULL DEFAULT now())`;

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const digits = value => String(value ?? '').replace(/\D/g, '').slice(-10);
const SHARE = {keyboard: [[{text: '📱 Share my mobile number', request_contact: true}]], resize_keyboard: true, one_time_keyboard: true};
const WELCOME = 'Trip card batch approval – CALIBER.\n\nTap the button below to share your mobile number, so approval requests can reach you.';

/** The setting's text as a list. It is written as JSON, but Azure's Linux App Service can hand a setting to the program
    with its double quotes taken away (30 Nov 2026: every approver was told "not in the list" although the saved value
    was right). So it is read three ways: as JSON, as base64 of that JSON, and as the same text with or without quotes. */
export function parseApproverText(value) {
  const s = String(value ?? '').trim();
  if (!s) return {};
  try { return JSON.parse(s); } catch { /* not plain JSON */ }
  if (/^[A-Za-z0-9+/=\s]+$/.test(s)) { try { return JSON.parse(Buffer.from(s, 'base64').toString('utf8')); } catch { /* not base64 either */ } }
  let i = 0;
  const bad = () => { throw new Error('unreadable'); };
  const space = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const word = stop => { let t = ''; while (i < s.length && !stop.includes(s[i])) t += s[i++]; return t.replace(/\\?["']/g, '').trim(); };
  const read = () => {
    space();
    if (s[i] === '{') {
      i++; const object = {};
      for (;;) {
        space(); if (s[i] === '}') { i++; return object; }
        const key = word(':,}'); if (s[i] !== ':') bad(); i++;
        object[key] = read(); space();
        if (s[i] === ',') i++; else if (s[i] === '}') { i++; return object; } else bad();
      }
    }
    if (s[i] === '[') {
      i++; const list = [];
      for (;;) {
        space(); if (s[i] === ']') { i++; return list; }
        list.push(read()); space();
        if (s[i] === ',') i++; else if (s[i] === ']') { i++; return list; } else bad();
      }
    }
    return word(',}]');
  };
  const result = read(); space();
  if (i < s.length || !result || typeof result !== 'object') bad();
  return result;
}

/** The approver list from the setting. A site whose name is not one of ours is left out. */
export function readApprovers(value) {
  let parsed;
  try { parsed = typeof value === 'string' ? parseApproverText(value) : value || {}; } catch { return {sites: [], error: 'TRIP_BATCH_APPROVERS could not be read.'}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {sites: [], error: 'TRIP_BATCH_APPROVERS could not be read.'};
  const person = p => p && typeof p === 'object' && String(p.name || '').trim() && digits(p.phone).length === 10 ? {name: String(p.name).trim().slice(0, 80), phone: digits(p.phone), telegramId: null} : null;
  const sites = [];
  for (const entry of Array.isArray(parsed.sites) ? parsed.sites : []) {
    const code = hrSiteCode(entry?.site);
    if (!code || sites.some(site => site.code === code)) continue;
    sites.push({site: String(entry.site).trim().slice(0, 60), code,
      approvers: Object.fromEntries(STEPS.map(step => [step.key, [].concat(entry.approvers?.[step.key] || []).map(person).filter(Boolean)]))});
  }
  return {sites};
}

export function createTripBatchBot(pool, {syncKey = process.env.MIS_SYNC_KEY, token = process.env.TELEGRAM_TRIP_BATCH_BOT_TOKEN,
  secret = process.env.TELEGRAM_TRIP_BATCH_WEBHOOK_SECRET, approverList = process.env.TRIP_BATCH_APPROVERS, request = fetch, logger = console} = {}) {
  let schema = null;
  const ensure = () => schema ??= pool.query(TRIP_BATCH_SCHEMA).catch(error => { schema = null; throw error; });
  const ready = () => Boolean(token && secret);
  const list = readApprovers(approverList);

  /* ---- Telegram ---- */
  async function telegram(method, body) {
    let answer;
    try {
      const response = await request(`https://api.telegram.org/bot${token}/${method}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)});
      answer = await response.json();
    } catch { throw new Error(`Telegram did not answer (${method}).`); }   // never the address: it holds the token
    if (!answer?.ok) throw Object.assign(new Error(`Telegram ${method}: ${answer?.description || 'refused'}`), {code: answer?.error_code});
    return answer.result;
  }
  const api = {
    sendMessage: async (chatId, text, markup) => (await telegram('sendMessage', {chat_id: chatId, text, ...(markup ? {reply_markup: markup} : {})})).message_id,
    editMessage: async (chatId, messageId, text) => { try { await telegram('editMessageText', {chat_id: chatId, message_id: messageId, text, reply_markup: {inline_keyboard: []}}); } catch { /* the old message stays as it was */ } },
    answer: async (id, text, alert) => { try { await telegram('answerCallbackQuery', {callback_query_id: id, text: String(text).slice(0, 190), show_alert: alert}); } catch { /* the tap is too old */ } }
  };

  /* ---- Database ---- */
  const fromRow = row => row ? {...row.data, key: row.key, status: row.status, version: Number(row.version)} : undefined;
  const store = {
    get: async key => fromRow((await pool.query('SELECT key,status,version,data FROM hr_trip_batch_requests WHERE key=$1', [key])).rows[0]),
    create: async item => (await pool.query('INSERT INTO hr_trip_batch_requests(key,batch_id,site_code,status,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT (key) DO NOTHING RETURNING key',
      [item.key, item.batchId, item.siteCode, item.status, JSON.stringify(item)])).rows.length > 0,
    save: async item => {
      const {version, ...data} = item;
      const row = (await pool.query('UPDATE hr_trip_batch_requests SET status=$3,data=$4,version=version+1,updated_at=now() WHERE key=$1 AND version=$2 RETURNING key,status,version,data',
        [item.key, version, item.status, JSON.stringify(data)])).rows[0];
      if (!row) fail('The request changed meanwhile.', 409);
      return fromRow(row);
    },
    open: async () => (await pool.query("SELECT key,status,version,data FROM hr_trip_batch_requests WHERE status='PENDING' ORDER BY created_at")).rows.map(fromRow)
  };
  /** The approver list with each person's Telegram account, as linked so far. */
  async function config() {
    const links = new Map((await pool.query('SELECT phone,telegram_id FROM hr_trip_batch_links')).rows.map(row => [row.phone, row.telegram_id]));
    return {sites: list.sites.map(site => ({...site, approvers: Object.fromEntries(Object.entries(site.approvers).map(([step, people]) => [step, people.map(p => ({...p, telegramId: links.get(p.phone) ?? null}))]))}))};
  }
  const everyApprover = current => current.sites.flatMap(site => STEPS.flatMap((step, i) => approvers(site, i).map(person => ({site, step, person}))));
  const rolesOf = (current, id) => everyApprover(current).filter(x => String(x.person.telegramId) === String(id)).map(x => `${x.step.title} – ${x.site.site}`);
  const flowFor = current => createFlow({config: current, api, store});

  /* ---- What a person sends to the bot ---- */
  async function contact(message) {
    const chat = message.chat.id, shared = message.contact;
    if (String(shared.user_id) !== String(message.from.id)) return api.sendMessage(chat, 'Please share your own number with the button, not another contact.', SHARE);
    const phone = digits(shared.phone_number);
    // No list at all is the set-up's fault, not this person's number: say so, so nobody is sent to check their number.
    if (!list.sites.length) return api.sendMessage(chat, 'The list of approvers is not set up yet. Your number was not checked. Please tell the HR Pulse administrator.', {remove_keyboard: true});
    if (!list.sites.some(site => STEPS.some((_, i) => approvers(site, i).some(p => p.phone === phone)))) return api.sendMessage(chat, `The mobile number of this Telegram account ends in ${phone.slice(-4)}. It is not in the list of approvers.`, {remove_keyboard: true});
    await pool.query('INSERT INTO hr_trip_batch_links(phone,telegram_id) VALUES($1,$2) ON CONFLICT (phone) DO UPDATE SET telegram_id=EXCLUDED.telegram_id,linked_at=now()', [phone, String(message.from.id)]);
    const current = await config();
    await api.sendMessage(chat, ['✅ Linked. Approval requests will come to you here.', '', 'You are:', ...rolesOf(current, message.from.id).map(r => '• ' + r)].join('\n'), {remove_keyboard: true});
    await flowFor(current).linked(message.from.id);
  }
  async function command(message, current) {
    const chat = message.chat.id, mine = rolesOf(current, message.from.id);
    if (/^\/start(@\w+)?(\s|$)/i.test(String(message.text || '').trim()) && mine.length) return api.sendMessage(chat, ['You are linked:', ...mine.map(r => '• ' + r), '', 'Approval requests will come to you here.'].join('\n'), {remove_keyboard: true});
    // Typing a number proves nothing; only the button does, because Telegram then confirms whose number it is.
    if (!mine.length) return api.sendMessage(chat, /^\//.test(String(message.text || '').trim()) ? WELCOME : 'Typing is not enough. Please tap the button below: "Share my mobile number".\n(If you do not see the button, tap the small keyboard icon beside the message box.)', SHARE);
  }

  return {
    /** Telegram calling with a message or a tap. Always answered 200 once the secret is right, so Telegram does not repeat it. */
    async tripBatchWebhook(given, update) {
      const a = Buffer.from(typeof given === 'string' ? given : ''), b = Buffer.from(secret || '');
      if (!ready() || a.length !== b.length || !timingSafeEqual(a, b)) fail('Unauthorized webhook', 403);
      if (!update || !Number.isSafeInteger(update.update_id)) return {ok: true};
      await ensure();
      if (!(await pool.query('INSERT INTO hr_trip_batch_updates(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id', [update.update_id])).rows.length) return {ok: true};
      try {
        const message = update.message;
        if (update.callback_query) await flowFor(await config()).callback(update.callback_query);
        else if (message?.chat?.type === 'private' && message.from) {
          if (message.contact) await contact(message);
          else if (message.text) await command(message, await config());
        }
      } catch (error) {
        logger.error?.('Trip batch bot could not handle an update:', error instanceof Error ? error.message : error);
        if (update.callback_query) await api.answer(update.callback_query.id, 'Could not do that. Please tap again.', true);
      }
      return {ok: true};
    },

    /** Pulse-II telling that a batch was closed or reopened. */
    async misTripBatch(key, body) {
      if (typeof syncKey !== 'string' || syncKey.length < 32) fail('The Pulse-II sync is not configured in HR', 503);
      if (!keyMatches(syncKey, key)) fail('Invalid Pulse-II sync key', 401);
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail('A batch event is required.');
      const eventId = String(body.eventId || ''), kind = body.kind;
      if (!/^[A-Za-z0-9:_-]{1,80}$/.test(eventId)) fail('The event has no usable id.');
      if (!['closed', 'reopened'].includes(kind)) fail('The event must be "closed" or "reopened".');
      if (!ready()) return {received: true, again: false, outcome: 'skipped', detail: 'The trip card batch approval bot is not set up in HR Pulse.'};
      if (list.error) return {received: true, again: false, outcome: 'skipped', detail: list.error};
      await ensure();
      const before = (await pool.query('SELECT outcome,detail FROM hr_trip_batch_events WHERE event_id=$1', [eventId])).rows[0];
      // "waiting" is asked again: the person may have linked since.
      if (before && before.outcome !== 'waiting') return {received: true, again: true, outcome: before.outcome, detail: before.detail};
      const flow = flowFor(await config()), input = {...body, siteCode: hrSiteCode(body.site)};
      const answer = kind === 'closed' ? await flow.batchClosed(input) : await flow.batchReopened(input);
      await pool.query('INSERT INTO hr_trip_batch_events(event_id,payload,outcome,detail) VALUES($1,$2,$3,$4) ON CONFLICT (event_id) DO UPDATE SET outcome=EXCLUDED.outcome,detail=EXCLUDED.detail',
        [eventId, JSON.stringify(body), answer.outcome, answer.detail]);
      return {received: true, again: Boolean(before), ...answer};
    },

    /** For /api/health style checks and the start-up log: which sites are switched on. No names or numbers. */
    /** For /api/health: is the bot set up and was the approver list read. Counts only: no name, number or setting text. */
    tripBatchHealth() {
      let form = 'empty';
      if (String(approverList ?? '').trim()) { try { JSON.parse(approverList); form = 'json'; } catch { form = list.error ? 'unreadable' : 'repaired'; } }
      return {bot: ready(), list: form, sites: list.sites.length, sitesComplete: list.sites.filter(site => !missingSteps(site).length).length,
        people: new Set(list.sites.flatMap(site => STEPS.flatMap((_, i) => approvers(site, i).map(p => p.phone)))).size};
    },

    tripBatchSetup() {
      return {configured: ready(), listError: list.error || '', sites: list.sites.map(site => ({site: site.site, missing: missingSteps(site)}))};
    }
  };
}

/** Registers the bot's webhook with Telegram at start-up. Skipped until the token and the secret are set. */
export async function registerTripBatchWebhook(fetchImpl = fetch, logger = console) {
  const token = process.env.TELEGRAM_TRIP_BATCH_BOT_TOKEN, secret = process.env.TELEGRAM_TRIP_BATCH_WEBHOOK_SECRET, base = process.env.API_PUBLIC_URL || 'https://hr-api-cmll-783.azurewebsites.net';
  if (!token || !secret) return {skipped: true};
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/setWebhook`, {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({url: `${base}/api/telegram/trip-batch-webhook`, secret_token: secret, allowed_updates: ['message', 'callback_query']}), signal: AbortSignal.timeout(10000)});
    const result = await response.json();
    logger.log?.(`Trip batch approval bot webhook: ${result.ok ? 'registered' : 'failed – ' + result.description}`);
    return result;
  } catch { logger.error?.('Trip batch approval bot webhook registration failed'); return {ok: false}; }
}
