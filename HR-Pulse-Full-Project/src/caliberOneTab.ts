// Caliber One (pulse.cmll.in/one) keeps Pulse, Pulse-II MIS, HR Pulse and Diesel loaded as tabs of
// one window. A tab that is not the open one is only hidden by the window, and a browser tells a
// hidden frame that the page is still visible, so every background refresh of all four websites
// kept running for every person all day (found 29 Dec 2026: the servers were answering four
// websites' polling for each open window).
//
// Caliber One now tells each tab whether it is the open one. While it is not, this page reports
// itself hidden (document.visibilityState, document.hidden, a visibilitychange event), exactly as
// when the person switches to another browser tab, so everything that already pauses for a hidden
// page pauses, and catches up the moment the tab is opened again.
export const ONE_ORIGIN = 'https://pulse.cmll.in';
export const ONE_TAB_MESSAGE = 'caliber-one:tab';
export const ONE_TAB_QUESTION = 'caliber-one:tab?';

export function followCaliberOneTab({ win = globalThis.window as any, doc = globalThis.document as any, oneOrigin = ONE_ORIGIN }: { win?: any; doc?: any; oneOrigin?: string } = {}) {
  if (!win || !doc || win.parent === win || !win.parent) return null;
  let open = true;
  // The browser's own answer, found on whichever prototype holds it (Document, above HTMLDocument).
  let realState: (() => string) | null = null;
  for (let proto = Object.getPrototypeOf(doc); proto && !realState; proto = Object.getPrototypeOf(proto)) realState = Object.getOwnPropertyDescriptor(proto, 'visibilityState')?.get || null;
  const pageState = () => (realState ? realState.call(doc) : 'visible');
  try {
    Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => (open ? pageState() : 'hidden') });
    Object.defineProperty(doc, 'hidden', { configurable: true, get: () => !open || pageState() === 'hidden' });
  } catch { return null; }
  const onMessage = (event: any) => {
    if (event.source !== win.parent || event.origin !== oneOrigin || event.data?.type !== ONE_TAB_MESSAGE) return;
    const next = event.data.open !== false;
    if (next === open) return;
    open = next;
    doc.dispatchEvent(new win.Event('visibilitychange'));
  };
  win.addEventListener('message', onMessage);
  // A page that loads after the tab was switched asks where it stands.
  try { win.parent.postMessage({ type: ONE_TAB_QUESTION }, oneOrigin); } catch { /* not inside Caliber One */ }
  return { isOpen: () => open, stop: () => win.removeEventListener('message', onMessage) };
}
