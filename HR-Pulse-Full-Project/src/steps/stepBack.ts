/* Step reports: Back on a step heading (owner, 3 Dec 2026: "give a back button on each such [step heading], wherein
 * if click back on Step 4, then it should guide us to Step 3"; the same rule as Pulse-II's src/step-heading-back.js).
 * Every step of a step report carries data-step-no. Back brings the step before to the top of the page, under the
 * top bar. Nothing closes: the step the user came from stays open below. */

export const STEP_SELECTOR = '[data-step-no]';
export const stepNumber = (node: Element | null | undefined) => Number(node?.getAttribute('data-step-no')) || 0;

/* A step that is in the page but not shown (a tab not chosen) is never the target. A page with no layout at all
 * (the tests) shows everything. */
const laidOut = (doc: Document) => doc.documentElement.getClientRects().length > 0;
const onScreen = (node: Element) => !laidOut(node.ownerDocument) || node.getClientRects().length > 0;

/** The step Back goes to: the nearest step drawn above this one with a smaller number. Step 4 → Step 3; a second
 * table of the same step goes past its twin; with several reports on one page, never into another report. */
export function stepAbove(section: Element | null | undefined): Element | null {
  const mine = stepNumber(section);
  if (!section || mine < 2) return null;
  const steps = [...section.ownerDocument.querySelectorAll(STEP_SELECTOR)];
  for (let at = steps.indexOf(section) - 1; at >= 0; at--) {
    const number = stepNumber(steps[at]);
    if (number && number < mine && onScreen(steps[at])) return steps[at];
  }
  return null;
}

/** Brings a step to the top of the page, just under the top bar (which stays on screen while the page moves). */
export function showStep(step: Element | null | undefined) {
  if (!(step instanceof HTMLElement) || typeof step.scrollIntoView !== 'function') return;
  const bar = step.ownerDocument.querySelector('.workspace-header');
  step.style.scrollMarginTop = Math.ceil((bar?.getBoundingClientRect().height || 0) + 8) + 'px';
  step.scrollIntoView({block: 'start'});
}

/** Back: shows the step before; gives it back, or null when there is none. */
export function showStepAbove(section: Element | null | undefined) {
  const target = stepAbove(section);
  if (target) showStep(target);
  return target;
}
