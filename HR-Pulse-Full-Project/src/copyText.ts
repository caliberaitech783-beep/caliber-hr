/** Copies text on a button press. The clipboard API is refused inside a frame or an app window that did not allow it
    (owner, 24 Dec 2026: "Copy did not work here" in the Caliber Pulse-II window), so a hidden box is selected and copied
    with execCommand first, at once while the press still counts, and the clipboard API only when that fails.
    Returns false when neither works. Call it straight from the click, before any other await. */
export async function copyText(text: string): Promise<boolean> {
  if (oldWay(text)) return true;
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* neither worked */ }
  return false;
}

function oldWay(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.appendChild(box);
  const was = document.activeElement as HTMLElement | null;
  try {
    box.focus(); box.select(); box.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch { return false; }
  finally { box.remove(); was?.focus?.(); }
}
