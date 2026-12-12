// Prints and downloads in the Audit Trail (owner, 7 Dec 2026: "Yes, record them"; shared/print-download-log.mjs).
// The screen's side: one place that sees every file handed to the browser and every print, whichever screen made it.
//
// - A download is seen where the file leaves the page: a link with a `download` name that is clicked, by the code
//   (every screen saves a file this way, through downloadBlob or a link of its own) or by the person (an attachment).
//   A screen that knows more says so first with expectDownload (the report's title, how many records); the hand-over of
//   the file of that name then carries it. So a line is written only when a file was really handed over.
// - A print is told by the code that prints (notePrint); a print of the page itself (Ctrl+P, a form's own Print button)
//   is seen from the browser's `beforeprint`.
// It never throws and never holds a file or a print up.

const EXPECT_MS = 10 * 60 * 1000, SAME_PRINT_MS = 2000;
let send = null, page = () => '';
const expected = [];
let lastScreenPrint = 0;

/** main.jsx gives the sender (a POST with the signed-in session) and the name of the page on screen. */
export function setOutputLog({sender, pageName} = {}) {
  send = typeof sender === 'function' ? sender : null;
  page = typeof pageName === 'function' ? pageName : () => '';
}
const post = (body) => { try { send?.(body); } catch { /* the note never stops the file or the print */ } };

/** A report sent to a printer or to the browser's print window. */
export function notePrint({title = '', what = ''} = {}) {
  if (title) post({kind: 'print', title: String(title), what: String(what || '')});
}

/** What the screen knows of a file it is about to hand over. The first word on a file stays. */
export function expectDownload({file = '', title = '', what = ''} = {}, now = Date.now()) {
  if (!file) return;
  for (let index = expected.length - 1; index >= 0; index--) if (now - expected[index].at > EXPECT_MS) expected.splice(index, 1);
  const known = expected.find((entry) => entry.file === file);
  if (known) { known.title ||= String(title || ''); known.what ||= String(what || ''); known.at = now; }
  else expected.push({file: String(file), title: String(title || ''), what: String(what || ''), at: now});
}

/** A file handed to the browser. */
export function noteDownload({file = ''} = {}, now = Date.now()) {
  if (!file) return;
  const index = expected.findIndex((entry) => entry.file === file && now - entry.at <= EXPECT_MS);
  const known = index >= 0 ? expected.splice(index, 1)[0] : null;
  post({kind: 'download', file: String(file), title: known?.title || '', what: known?.what || ''});
}

/** Starts watching the page. Safe to call again. */
export function watchOutputs(win = globalThis.window) {
  const anchor = win?.HTMLAnchorElement?.prototype;
  if (!anchor || anchor.__outputLog) return;
  const click = anchor.click;
  Object.defineProperty(anchor, '__outputLog', {value: true});
  // A link the code clicks. A link the person clicks is a trusted click and is seen below instead, never twice.
  anchor.click = function (...args) {
    try { if (this.hasAttribute?.('download')) noteDownload({file: this.getAttribute('download') || this.download}); } catch { /* never stops the file */ }
    return click.apply(this, args);
  };
  win.document?.addEventListener?.('click', (event) => {
    try {
      if (!event.isTrusted) return;
      const link = event.target?.closest?.('a[download]');
      if (link) noteDownload({file: link.getAttribute('download') || link.download});
    } catch { /* never stops the click */ }
  }, true);
  // The page itself printed. A report's own print runs in a frame of its own and tells notePrint; the browser raises
  // this only on the window that is printed.
  win.addEventListener?.('beforeprint', () => {
    try {
      const now = Date.now();
      if (now - lastScreenPrint < SAME_PRINT_MS) return;
      lastScreenPrint = now;
      post({kind: 'print', screen: true, title: String(page() || 'Pulse-II screen')});
    } catch { /* never stops the print */ }
  });
}
