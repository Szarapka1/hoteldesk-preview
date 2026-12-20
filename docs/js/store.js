// store.js: the DEMO record, kept in this browser only (localStorage). A real hotel's record lives in its own
// database rows (js/data.js chooses between the two).
// The demo is rebuilt on every visit until the manager changes something; then it is kept (up to 12 hours) and
// its clock carries on from the demo moment (js/clock.js, installed here: only the demo runs on the demo clock).
import { realNow, startedAt, DEMO_START, installDemoClock } from './clock.js?v=24';
import { makeDemoHotel } from '../core/demo.js?v=24';

const KEY = 'turndown-demo-v5'; // v5 (pack 23): the demo has a staff group and assigns first to tap On it (v4: before)
const MAX_AGE_H = 12;
let S = null;
const subs = new Set();

export function load() {
  installDemoClock();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) S = JSON.parse(raw);
  } catch { S = null; }
  if (!S || S.version !== 5 || !S.touched || !S.realBuiltAt || !S.demoStart || realNow() - S.realBuiltAt > MAX_AGE_H * 3600e3) S = fresh();
  else startedAt(S.realBuiltAt, S.demoStart);
  return S;
}
function fresh() {
  const real = realNow();
  startedAt(real);
  const s = makeDemoHotel(new Date());
  s.version = 5;
  s.realBuiltAt = real;
  s.demoStart = DEMO_START;
  s.builtAt = new Date().toISOString();
  s.touched = false;
  s.handovers = [];
  return persist(s);
}
function persist(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked: keep in memory */ }
  return s;
}
export const get = () => S;
// quiet: a save by the scheduled checks, not by the manager (the demo still starts fresh next visit).
export function save({ quiet = false } = {}) {
  if (!quiet) S.touched = true;
  persist(S);
  for (const fn of subs) fn(S);
}
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function reset() {
  installDemoClock();
  S = fresh();
  for (const fn of subs) fn(S);
  return S;
}
