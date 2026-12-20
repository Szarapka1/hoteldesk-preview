// clock.js: the demo hotel's clock. The design shows one moment (14:28:50, early in the evening shift), so the demo
// app runs on a clock that starts at that time on today's real date and then moves at normal speed.
// Only the no-argument forms change (new Date() and Date.now()); new Date(anything) is untouched.
// Installed ONLY for the demo hotel (installDemoClock(), called before the demo record is built). A real hotel's app
// never installs it: its times are the real time, shown in the hotel's own time zone (js/time.js).
import { DEMO_MOMENT } from '../core/demo.js?v=19';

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
export function installDemoClock() { globalThis.Date = DemoDate; }
export const demoClockOn = () => globalThis.Date === DemoDate;

export const realNow = () => RealDate.now();
// The demo moment is when the demo was built: a kept demo carries on from there (from its own demo moment, so a demo
// kept past midnight stays on the day it was built for).
export function startedAt(realMs, demoMs = DEMO_START) { offset = demoMs - realMs; }
