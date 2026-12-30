/* One computer and one mobile for each login (Director, 30 Dec 2026; "cover the direct MIS and HR sign-ins too").
   Pulse ends a login's other computers when it signs in on a new one, and tells devices apart by an ID the browser
   keeps. HR Pulse's own sign-in form sends that ID, so a sign-in typed here follows the same rule.
   The ID is the browser's, not the address's: Pulse keeps it in a cookie of cmll.in (caliber_device), which
   hrpulse.cmll.in and Pulse-II's /hr/ can read. With no such cookie HR Pulse makes an ID, keeps it in this browser
   and, on a cmll.in address, in that cookie. Never the user's name or anything about the person. */
const COOKIE = 'caliber_device';
const SAVED = 'hrPulseDeviceId';
const VALID = /^[A-Za-z0-9._:-]{8,80}$/;

type Place = {hostname: string};
type Jar = {cookie: string};
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const fromCookie = (jar: Jar) => {
  for (const part of jar.cookie.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) {
      try { return decodeURIComponent(part.slice(at + 1).trim()); } catch { return ''; }
    }
  }
  return '';
};

const make = () => {
  const random = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 16)
    : (Date.now().toString(16) + Math.random().toString(16).slice(2)).slice(0, 16);
  return 'HR-' + random.toUpperCase();
};

/** The device ID of this browser, or '' when the browser lets nothing be kept (the sign-in then follows no device rule). */
export function deviceId(jar: Jar = document, store: Store = localStorage, place: Place = window.location): string {
  try {
    const shared = fromCookie(jar);
    if (VALID.test(shared)) return shared;
    let id = store.getItem(SAVED) || '';
    if (!VALID.test(id)) { id = make(); store.setItem(SAVED, id); }
    if (/(^|\.)cmll\.in$/.test(place.hostname)) jar.cookie = `${COOKIE}=${encodeURIComponent(id)}; Domain=.cmll.in; Path=/; Max-Age=31536000; Secure; SameSite=Lax`;
    return id;
  } catch {
    return '';
  }
}

/** What the sign-in form adds to its request: the device and the browser's own words (computer or mobile). */
export function signInDevice(): {deviceId?: string; userAgent?: string} {
  const id = deviceId();
  return id ? {deviceId: id, userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent.slice(0, 500)} : {};
}
