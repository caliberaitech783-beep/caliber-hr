import {createHash} from 'node:crypto';
import {withAllHrMenus} from './hr-staff-access.mjs';

/* Pulse checks every HR login (owner, 3 Dec 2026: "Pulse authentication is temporarily unavailable" on Employee Master
   while Pulse itself was up again a moment later). So one missed answer no longer stops an action:
   - Pulse is asked again once, a second later, when it does not answer or answers with anything but yes or a refusal;
   - a login Pulse accepted is trusted for FRESH_MS without asking again (requests at the same moment share one ask);
   - when Pulse cannot be reached, a login it accepted within GRACE_MS is still let in.
   Only 401 and 403 are a refusal (29 Dec 2026): 429 "too many requests", 408 and the like used to sign the person out.
   A login Pulse refuses is never remembered: it is refused at once and forgotten. Only a hash of the grant is kept. */
export const FRESH_MS = 60_000;
export const GRACE_MS = 10 * 60_000;
const RETRY_MS = 1000;
const MAX_REMEMBERED = 5000;
const REFUSED = new Set([401, 403]);
const unavailable = () => Object.assign(new Error('Pulse authentication is temporarily unavailable'),{status:503});

export function createAuthenticator({fetch: ask = globalThis.fetch, now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms))} = {}) {
  const remembered = new Map(), asking = new Map();

  async function askPulse(grant) {
    for (let attempt = 0; ; attempt++) {
      let response = null;
      try {
        response = await ask('https://pulse.cmll.in/api/integrations/hr/validate', {
          method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({grant}),
          redirect:'error', signal:AbortSignal.timeout(10000),
        });
      } catch { response = null; }
      if (response && (response.ok || REFUSED.has(response.status))) return response;
      if (attempt >= 1) throw unavailable();
      await wait(RETRY_MS);
    }
  }

  function remember(key, profile) {
    remembered.delete(key);
    remembered.set(key, {at:now(), profile});
    while (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value);
  }

  async function check(grant, key) {
    const known = remembered.get(key);
    let response;
    try { response = await askPulse(grant); }
    catch (error) {
      if (known && now() - known.at < GRACE_MS) return known.profile;
      throw error;
    }
    if (!response.ok) { remembered.delete(key); return null; }
    const result = await response.json();
    const profile = result.profile;
    if (profile?.permissions?.application !== 'HR') { remembered.delete(key); return null; }
    const identity = profile.login || profile.username || profile.email || profile.userId || profile.id;
    if (!identity || typeof identity!=='string'&&typeof identity!=='number') throw Object.assign(new Error('Pulse did not return a stable user identity'),{status:403});
    const accepted = withAllHrMenus({ ...profile, actor:String(identity).toLowerCase() });
    remember(key, accepted);
    return accepted;
  }

  return async function authenticate(grant) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(grant || '')) return null;
    const key = createHash('sha256').update(grant).digest('hex');
    const known = remembered.get(key);
    let profile;
    if (known && now() - known.at < FRESH_MS) profile = known.profile;
    else {
      let pending = asking.get(key);
      if (!pending) { pending = check(grant, key).finally(() => asking.delete(key)); asking.set(key, pending); }
      profile = await pending;
    }
    // Each request gets its own copy, so nothing a request does to it reaches the next one.
    return profile ? structuredClone(profile) : null;
  };
}

export const authenticate = createAuthenticator();
