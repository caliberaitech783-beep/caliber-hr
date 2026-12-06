import {useEffect, useRef, useState, type ReactNode} from 'react';
import {ArrowLeft} from 'lucide-react';
import {STEP_SELECTOR, showStep, showStepAbove, stepAbove, stepNumber} from './stepBack';
import './steps.css';

/* Step reports (owner, 3 Dec 2026: step-wise reports in HR Pulse as in Pulse-II, "HR first"). A report opens one
 * step under the other: Step 1 is the first list; pressing a line opens the next step below it. Every step heading
 * reads "Step N · what it shows", and from Step 2 on carries "Back to Step N−1". */

/** Back on a step heading: goes up to the step before and closes nothing. It names the step it really goes to. */
export function StepBack({step}: {step: number}) {
  const usual = step - 1;
  const [before, setBefore] = useState(usual);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const found = stepNumber(stepAbove(button.current?.closest(STEP_SELECTOR)));
    if (found && found !== before) setBefore(found);
  });
  if (!(usual >= 1)) return null;
  return <button ref={button} type="button" className="step-back" title={`Go up to Step ${before}`}
    onClick={event => showStepAbove(event.currentTarget.closest(STEP_SELECTOR))}>
    <ArrowLeft aria-hidden="true"/><span>Back to Step {before}</span>
  </button>;
}

type StepProps = {
  step: number;
  /** What the step shows, after "Step N · ". Smart Print prints it as the list's title. */
  title: string;
  /** One or two lines under the title: the counts, and what a press on a line opens. */
  note?: ReactNode;
  /** A fixed name for Smart Print's saved columns and reports, so they do not change with the site or date in the title. */
  list?: string;
  children: ReactNode;
};

/** One step of a step report. A step opened by a press (Step 2 on) comes to the top of the page when it opens; give
 * it a `key` that changes with the line pressed, so it opens afresh for another line. */
export function StepSection({step, title, note, list, children}: StepProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step > 1) showStep(box.current); }, [step]);
  return <div ref={box} className="step-section" data-step-no={step} data-smart-print-list={list}>
    <div className="step-heading">
      <div className="step-title"><h3>Step {step} · {title}</h3>{note && <p>{note}</p>}</div>
      <StepBack step={step}/>
    </div>
    {children}
  </div>;
}
