/* Trip card batch approval on Telegram: the rules, with no Telegram and no database in here (trip-batch-bot.mjs
   gives both). Tried first as a bot on one PC (29 Nov 2026), then moved here.

   A batch closed in Pulse-II is one request, whatever the number of trip cards. Steps, one after the other:
   Site HR is notified without decision buttons. Approval then runs Office HR → RHR → Director. Each actionable
   notification is personal (the person's own chat with the bot) and goes only to the people of the current step;
   only they can decide. A step can have several people (the three
   Directors): each gets it and any one decides.
   Approve: only the next step is told. The Director's approval ends it, and the closing notice goes to everyone of
   the four steps. Decline at any step stops it; the people who had approved are told.
   A batch reopened in Pulse-II withdraws its request; closing it again raises a new one.
   The approval holds nothing back in Pulse-II: attendance and reports work as before. */

export const STEPS = [
  {key: 'siteHr', title: 'Site HR'},
  {key: 'officeHr', title: 'Office HR'},
  {key: 'rhr', title: 'RHR'},
  {key: 'director', title: 'Director'}
];

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const count = value => Number.isInteger(value) && value >= 0 ? value : null;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const validDay = value => typeof value === 'string' && DAY.test(value) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const showDay = day => day.split('-').reverse().join('-');

/** 29-11-2026 14:41, India time. */
export function showTime(at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false})
    .formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

export const findSite = (config, code) => (config.sites || []).find(site => site.code === code);

/** One closing of one batch: Pulse-II's batch id and how many times it has been closed. Short enough for a button. */
export function requestKey(batchId, revision) {
  return `${String(batchId).replace(/-/g, '').toLowerCase()}-${revision}`;
}

/** What Pulse-II says about a batch. Anything else in the input is dropped. */
export function readBatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('A batch is required.');
  const batchId = text(input.batchId, 40), revision = Number(input.revision);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) fail('The batch has no usable id.');
  if (!Number.isInteger(revision) || revision < 1 || revision > 999) fail('The batch has no closing number.');
  if (!validDay(input.date)) fail('date must be YYYY-MM-DD.');
  if (!text(input.site)) fail('The batch has no site.');
  return {key: requestKey(batchId, revision), batchId: batchId.toLowerCase(), revision, batchName: text(input.name, 80), siteName: text(input.site, 80), date: input.date, shift: text(input.shift, 30)};
}
function batchDetails(input) {
  return {
    vlb: count(input.vlb), elb: count(input.elb), lmv: count(input.lmv),
    employees: count(input.employees), equipment: count(input.equipment), trips: count(input.trips),
    closedBy: text(input.closedBy), closedAt: text(input.closedAt, 40)
  };
}

/* A step has one person, or several (three Directors): any one of them decides it. */
export const approvers = (site, step) => [].concat(site.approvers?.[STEPS[step].key] || []).filter(p => p && (p.name || p.telegramId != null));
const names = (site, step) => approvers(site, step).map(p => p.name).filter(Boolean).join(' / ');
const who = (site, step, name = names(site, step)) => `${step + 1}. ${STEPS[step].title} – ${name || 'not set'}`;
/** The steps of a site that have nobody in the list; a site is switched on only when this is empty. */
export const missingSteps = site => STEPS.filter((_, i) => !approvers(site, i).length).map(step => step.title);

function chainLines(request, site) {
  const stopped = ['DECLINED', 'CANCELLED'].includes(request.status);
  return STEPS.map((_, i) => {
    const done = request.decisions.find(d => d.step === i), line = who(site, i, done?.name);
    if (done) return done.action === 'approve' ? `✅ ${line} · ${showTime(done.at)}` : `❌ ${line} · declined ${showTime(done.at)}`;
    if (stopped) return `○ ${line} · not sent`;
    return i === request.step ? `⏳ ${line} · waiting` : `○ ${line}`;
  });
}

/** The message as a person reads it, for whatever state the request is in. */
export function messageText(request, site) {
  const b = request.details, kinds = [['VLB', b.vlb], ['ELB', b.elb], ['LMV', b.lmv]].filter(([, n]) => n !== null);
  const cards = kinds.reduce((sum, [, n]) => sum + n, 0), types = kinds.map(([k, n]) => `${k} ${n}`).join(' · ');
  const lines = [request.status === 'PENDING' ? '📦 TRIP CARD BATCH – APPROVAL NEEDED' : '📦 TRIP CARD BATCH', `Batch: ${request.batchName || request.key}`, '',
    `Site: ${site.site}`, `Date: ${showDay(request.date)}${request.shift ? ' · ' + request.shift : ''}`];
  if (kinds.length) lines.push(`Trip cards: ${cards} (${types})`);
  const people = [b.employees !== null && `Employees: ${b.employees}`, b.equipment !== null && `Equipment: ${b.equipment}`].filter(Boolean).join(' · ');
  if (people) lines.push(people);
  if (b.trips !== null) lines.push(`Total trips: ${b.trips.toLocaleString('en-IN')}`);
  if (b.closedBy || b.closedAt) lines.push(`Closed by: ${[b.closedBy, b.closedAt].filter(Boolean).join(' · ')}`);
  if (request.revision > 1) lines.push(`Closed again after a reopening (closing no. ${request.revision}).`);
  lines.push('', 'Approval steps', ...chainLines(request, site));
  const last = request.decisions.at(-1);
  if (request.status === 'PENDING') lines.push('', `👤 Your approval is needed as ${STEPS[request.step].title}.`);
  if (request.status === 'APPROVED') lines.push('', '✅ BATCH APPROVED', `Final approval by Director ${last.name} · ${showTime(last.at)}`, 'The approval is recorded in HR Pulse.');
  if (request.status === 'DECLINED') {
    const left = STEPS.slice(last.step + 1).map(s => s.title);
    lines.push('', '❌ BATCH DECLINED', `by ${last.name} (${STEPS[last.step].title}) · ${showTime(last.at)}`);
    if (left.length) lines.push(`Not sent to ${left.join(', ')}.`);
  }
  if (request.status === 'CANCELLED') lines.push('', '↩️ BATCH REOPENED IN PULSE-II', `This request is withdrawn · ${showTime(request.cancelledAt)}`, 'A new request will come when the batch is closed again.');
  if (request.reopenedAt) lines.push('', '↩️ REOPENED IN PULSE-II AFTER THIS APPROVAL', showTime(request.reopenedAt), 'A new request will come when the batch is closed again.');
  return lines.join('\n');
}

export const buttons = request => request.step === 0 ? null : ({inline_keyboard: [[
  {text: '✅ Approve Request', callback_data: `tb:${request.key}:${request.step}:a`},
  {text: '❌ Decline Request', callback_data: `tb:${request.key}:${request.step}:d`}
]]});
export function parseCallback(data) {
  const m = String(data || '').match(/^tb:([0-9a-f]{32}-\d{1,3}):([0-3]):(a|d)$/);
  return m ? {key: m[1], step: Number(m[2]), action: m[3] === 'a' ? 'approve' : 'decline'} : null;
}

/** api: sendMessage(chatId,text,markup)→messageId, editMessage(chatId,messageId,text), answer(callbackId,text,alert)
    store: get(key), create(request)→false when it is already there, save(request)→the saved request (it refuses with
           status 409 when someone else saved in between), open()→every PENDING request
    A person's chat with the bot has the same ID as the person, so telegramId is also where their notifications go. */
export function createFlow({config, api, store, now = () => new Date().toISOString()}) {
  const ids = (site, step) => [...new Set(approvers(site, step).filter(p => p.telegramId != null).map(p => String(p.telegramId)))];
  const everyone = site => [...new Set(STEPS.flatMap((_, i) => ids(site, i)))];
  const notLinked = (site, step) => `${STEPS[step].title} of ${site.site} is not linked on Telegram yet. They must open the bot, press Start and share their mobile number.`;

  async function sendTo(chats, body, markup) {
    const sent = [];
    for (const chatId of chats) {
      try { sent.push({chatId, messageId: await api.sendMessage(chatId, body, markup)}); } catch { /* this person has not started the bot, or blocked it */ }
    }
    return sent;
  }
  const editAll = (messages, body) => Promise.all((messages || []).map(m => api.editMessage(m.chatId, m.messageId, body)));
  const siteHrText = (request, site) => messageText(request, site)
    .replace('TRIP CARD BATCH – APPROVAL NEEDED', 'TRIP CARD BATCH – SITE HR NOTIFICATION')
    .replace(/\n\n👤 Your approval is needed as Office HR\.$/, '\n\nℹ️ Site HR notification only. Approval is now with Office HR.');
  async function notifySiteHr(request, site, onlyChat = null) {
    const have = new Set((request.siteHrMessages || []).map(m => String(m.chatId)));
    const chats = ids(site, 0).filter(id => !have.has(id) && (onlyChat == null || String(id) === String(onlyChat)));
    const sent = await sendTo(chats, siteHrText(request, site), null);
    return sent.length ? store.save({...request, siteHrMessages: [...(request.siteHrMessages || []), ...sent]}) : request;
  }
  /** The request with its two buttons, to the people of its current step who do not have it yet. */
  async function deliver(request, site) {
    const have = new Set((request.messages || []).map(m => String(m.chatId)));
    const sent = await sendTo(ids(site, request.step).filter(id => !have.has(id)), messageText(request, site), buttons(request));
    return sent.length ? store.save({...request, messages: [...(request.messages || []), ...sent]}) : request;
  }
  async function withdraw(request, site) {
    const next = await store.save({...request, status: 'CANCELLED', cancelledAt: now()}), body = messageText(next, site);
    await editAll([...(request.messages || []), ...(request.siteHrMessages || [])], body);
    await sendTo([...new Set(request.decisions.map(d => d.telegramId).filter(Boolean))], body, null);
    return next;
  }

  /** Pulse-II closed a batch: Site HR is informed; Office HR receives the first decision. */
  async function batchClosed(input) {
    const batch = readBatch(input), site = findSite(config, input.siteCode);
    if (!site) return {outcome: 'skipped', detail: `${batch.siteName} is not switched on for trip card batch approval.`};
    const missing = missingSteps(site);
    if (missing.length) return {outcome: 'skipped', detail: `${site.site} has nobody set for ${missing.join(', ')}.`};
    // An earlier closing of the same batch that is still waiting was overtaken by this one.
    for (const older of (await store.open()).filter(r => r.batchId === batch.batchId && r.revision < batch.revision)) await withdraw(older, site);
    let request = await store.get(batch.key);
    if (!request) {
      const {siteName, ...rest} = batch;
      const siteHr = names(site, 0) || 'Site HR', at = now();
      request = {...rest, siteCode: site.code, details: batchDetails(input), status: 'PENDING', step: 1,
        decisions: [{step: 0, name: siteHr, telegramId: null, action: 'approve', at, automatic: true}],
        messages: [], siteHrMessages: [], createdAt: at};
      await store.create(request);   // false when another server made it at the same moment: that one is read below
      request = await store.get(batch.key);
    }
    if (request.status !== 'PENDING') return {outcome: 'sent', detail: `Already ${request.status.toLowerCase()}.`};
    request = await notifySiteHr(request, site);
    if (request.step === 1 && !request.messages.length) request = await deliver(request, site);
    return request.messages.length ? {outcome: 'sent', detail: `With ${STEPS[request.step].title} of ${site.site}.`}
      : {outcome: 'waiting', detail: notLinked(site, request.step) + ' The request reaches them as soon as they do.'};
  }

  /** Pulse-II reopened a closed batch: its request is withdrawn; an approval already given is marked. */
  async function batchReopened(input) {
    const batch = readBatch(input), request = await store.get(batch.key);
    if (!request) return {outcome: 'skipped', detail: 'No approval request was raised for that closing.'};
    const site = findSite(config, request.siteCode) || {site: batch.siteName, code: request.siteCode, approvers: {}};
    if (request.status === 'PENDING') { await withdraw(request, site); return {outcome: 'sent', detail: 'The request was withdrawn.'}; }
    if (request.status === 'APPROVED' && !request.reopenedAt) {
      const next = await store.save({...request, reopenedAt: now()});
      await sendTo(everyone(site), messageText(next, site), null);
      return {outcome: 'sent', detail: 'The approvers were told that the approved batch was reopened.'};
    }
    return {outcome: 'sent', detail: `Already ${request.status.toLowerCase()}.`};
  }

  /** A person linked their Telegram: every request waiting at a step of theirs that they do not have yet reaches them. */
  async function linked(telegramId) {
    let sent = 0;
    for (const request of await store.open()) {
      const site = findSite(config, request.siteCode);
      if (!site) continue;
      if (ids(site, 0).includes(String(telegramId)) && !(request.siteHrMessages || []).some(m => String(m.chatId) === String(telegramId))) {
        try { if ((await notifySiteHr(request, site, telegramId)).siteHrMessages.length > (request.siteHrMessages || []).length) sent++; } catch { /* changed meanwhile */ }
      }
      const current = await store.get(request.key);
      if (!current || !ids(site, current.step).includes(String(telegramId)) || current.messages.some(m => String(m.chatId) === String(telegramId))) continue;
      try { if ((await deliver(current, site)).messages.length > current.messages.length) sent++; } catch { /* decided meanwhile */ }
    }
    return sent;
  }

  /** A tap on Approve Request / Decline Request. */
  async function callback(cb) {
    const tap = parseCallback(cb.data);
    if (!tap) return;
    const say = (message, alert = true) => api.answer(cb.id, message, alert);
    const request = await store.get(tap.key);
    if (!request) return say('This request was not found.');
    const site = findSite(config, request.siteCode);
    if (!site) return say('This site is no longer switched on for trip card batch approval.');
    if (request.status !== 'PENDING') {
      const last = request.decisions.at(-1);
      return say(request.status === 'CANCELLED' ? 'The batch was reopened in Pulse-II. This request is withdrawn.' : `Already ${request.status.toLowerCase()} by ${last.name}.`);
    }
    if (tap.step !== request.step) return say(`This step is already decided. It is now with ${STEPS[request.step].title}.`);
    const allowed = approvers(site, request.step).filter(p => p.telegramId != null), title = STEPS[request.step].title;
    const person = allowed.find(p => String(p.telegramId) === String(cb.from?.id));
    if (!person) return say(`Only ${title} ${names(site, request.step)} can approve or decline now.`.replace('  ', ' '));
    if (!request.messages.some(m => String(m.chatId) === String(cb.message?.chat?.id))) return say('This request was not sent to this chat.');

    const decision = {step: request.step, name: person.name || title, telegramId: String(cb.from.id), action: tap.action, at: now()};
    const decided = {...request, decisions: [...request.decisions, decision]};
    // The decision is saved before anyone is told, so two taps at the same moment cannot both count.
    const claim = async next => { try { return await store.save(next); } catch (error) { if (error.status !== 409) throw error; return null; } };
    const taken = 'Someone decided this just now. Nothing was changed by your tap.';
    if (tap.action === 'decline') {
      const next = await claim({...decided, status: 'DECLINED'});
      if (!next) return say(taken);
      const body = messageText(next, site);
      await editAll(request.messages, body);
      // The people who had approved are told that it stopped here.
      await sendTo([...new Set(request.decisions.map(d => d.telegramId).filter(Boolean))], body, null);
      return say('Declined.', false);
    }
    if (request.step === STEPS.length - 1) {
      // Director: approved. Everyone of the four steps is told so they can check.
      const next = await claim({...decided, status: 'APPROVED'});
      if (!next) return say(taken);
      const body = messageText(next, site);
      await editAll(request.messages, body);
      await sendTo(everyone(site), body, null);
      return say('Approved. Batch approved.', false);
    }
    // Only the next step is told; this step's own message stays, without buttons.
    if (!ids(site, request.step + 1).length) return say(notLinked(site, request.step + 1) + ' Tap Approve again after that.');
    const moved = await claim({...decided, step: request.step + 1, messages: []});
    if (!moved) return say(taken);
    const sent = await sendTo(ids(site, moved.step), messageText(moved, site), buttons(moved));
    if (!sent.length) {
      // Nobody of the next step could be reached: the request stays with this step, as it was.
      await claim({...moved, step: request.step, decisions: request.decisions, messages: request.messages});
      return say(`${STEPS[moved.step].title} of ${site.site} could not be reached. They must open the bot in Telegram and press Start once. Tap Approve again after that.`);
    }
    await claim({...moved, messages: sent});
    await editAll(request.messages, messageText(moved, site).replace('APPROVAL NEEDED', `APPROVED BY ${title.toUpperCase()}`).replace(/\n\n👤 .*$/s, ''));
    return say(`Approved. Sent to ${STEPS[moved.step].title}.`, false);
  }

  return {batchClosed, batchReopened, linked, callback};
}

/** Keeps everything in memory, with the same refusals as the database store. */
export function memoryStore(requests = {}) {
  const copy = request => request ? structuredClone(request) : undefined;
  return {
    requests,
    get: async key => copy(requests[key]),
    create: async request => { if (requests[request.key]) return false; requests[request.key] = {...structuredClone(request), version: 1}; return true; },
    save: async request => {
      if (requests[request.key]?.version !== request.version) throw Object.assign(new Error('The request changed meanwhile.'), {status: 409});
      requests[request.key] = {...structuredClone(request), version: request.version + 1};
      return copy(requests[request.key]);
    },
    open: async () => Object.values(requests).filter(r => r.status === 'PENDING').map(copy)
  };
}
