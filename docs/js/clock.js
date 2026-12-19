// clock.js: the demo hotel's clock. The design shows one moment (Tuesday 21 January 2025, 14:28:50, early in the
// evening shift), so the demo app runs on a clock that starts there and then moves at normal speed.
// Only the no-argument forms change (new Date() and Date.now()); new Date(anything) is untouched.
// Imported first by the demo app only. A real hotel's app would not load it.
import { DEMO_MOMENT } from '../core/demo.js';

const RealDate = globalThis.__RealDate || Date;
globalThis.__RealDate = RealDate;
export const DEMO_START = new RealDate(...DEMO_MOMENT).getTime();
let offset = DEMO_START - RealDate.now();

class DemoDate extends RealDate {
  constructor(...a) {
    if (a.length === 0) super(RealDate.now() + offset);
    else super(...a);
  }
  static now() { return RealDate.now() + offset; }
}
globalThis.Date = DemoDate;

export const realNow = () => RealDate.now();
// The demo moment is when the demo was built: a kept demo carries on from there.
export function startedAt(realMs) { offset = DEMO_START - realMs; }
